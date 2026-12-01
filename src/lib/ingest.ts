import { extractText, getDocumentProxy } from "unpdf";
import { LIMITS } from "./config";
import type { Tx } from "./db";
import { chunkText } from "./rag/chunk";
import { type Embedder, toPgVector } from "./rag/embed";
import { assessInjectionRisk, isFlagged, isQuarantined, type RiskFlag } from "./security/injection";
import { sanitizeText } from "./security/sanitize";

export class IngestError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export interface PreparedChunk {
  ordinal: number;
  content: string;
  embedding: number[];
  riskScore: number;
  riskFlags: RiskFlag[];
  quarantined: boolean;
}

export interface UploadedFile {
  name: string;
  bytes: Uint8Array;
}

const TEXT_TYPES: Record<string, string> = { ".txt": "text/plain", ".md": "text/markdown", ".markdown": "text/markdown" };

function extension(name: string): string {
  const m = name.toLowerCase().match(/\.[a-z0-9]+$/);
  return m ? m[0] : "";
}

/** Strips path components and odd characters from a client-supplied filename. */
export function safeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "document";
  const cleaned = sanitizeText(base).replace(/[^\p{L}\p{N} ._()-]/gu, "_").slice(0, 120);
  return cleaned || "document";
}

function isPdf(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
}

/** Extracts text, trusting the file's magic bytes over its extension. */
export async function extractRawText(file: UploadedFile): Promise<{ text: string; mimeType: string }> {
  const ext = extension(file.name);
  if (ext === ".pdf") {
    if (!isPdf(file.bytes)) throw new IngestError("File has a .pdf extension but is not a PDF.");
    try {
      const pdf = await getDocumentProxy(new Uint8Array(file.bytes));
      const { text } = await extractText(pdf, { mergePages: true });
      return { text, mimeType: "application/pdf" };
    } catch {
      throw new IngestError("Could not read text from this PDF.");
    }
  }
  const mimeType = TEXT_TYPES[ext];
  if (!mimeType) throw new IngestError("Unsupported file type. Upload .txt, .md or .pdf files.");
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(file.bytes), mimeType };
  } catch {
    throw new IngestError("File is not valid UTF-8 text.");
  }
}

/** Chunks, scans and embeds raw text. Shared by uploads and the sample seeder. */
export async function prepareChunks(rawText: string, embedder: Embedder): Promise<PreparedChunk[]> {
  const rawChunks = chunkText(rawText.replace(/\r\n?/g, "\n"));
  if (rawChunks.length === 0) throw new IngestError("No readable text found in this file.");
  if (rawChunks.length > LIMITS.maxChunksPerDocument) {
    throw new IngestError(`Document is too long (over ${LIMITS.maxChunksPerDocument} chunks).`);
  }
  const prepared = rawChunks
    .map((raw) => ({ raw, content: sanitizeText(raw) }))
    .filter((c) => c.content.length > 0);
  const embeddings = await embedder.embed(
    prepared.map((c) => c.content),
    "document",
  );
  return prepared.map((c, i) => {
    const risk = assessInjectionRisk(c.raw);
    return {
      ordinal: i,
      content: c.content,
      embedding: embeddings[i]!,
      riskScore: risk.score,
      riskFlags: risk.flags,
      quarantined: isQuarantined(risk),
    };
  });
}

export interface DocumentSummary {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  chunkCount: number;
  quarantinedCount: number;
  flaggedCount: number;
  createdAt: string;
}

export function countFlags(chunks: Pick<PreparedChunk, "riskScore" | "riskFlags" | "quarantined">[]) {
  return {
    quarantined: chunks.filter((c) => c.quarantined).length,
    flagged: chunks.filter((c) => !c.quarantined && isFlagged({ score: c.riskScore, flags: c.riskFlags })).length,
  };
}

/** Stores a document for the current tenant. Must run inside withUser(). */
export async function ingestDocument(tx: Tx, embedder: Embedder, file: UploadedFile): Promise<DocumentSummary> {
  if (file.bytes.length === 0) throw new IngestError("File is empty.");
  if (file.bytes.length > LIMITS.maxUploadBytes) throw new IngestError("File is larger than 1 MB.", 413);

  const { rows: countRows } = await tx.query("select count(*)::int as n from documents");
  if (countRows[0].n >= LIMITS.maxDocumentsPerUser) {
    throw new IngestError(`You can store up to ${LIMITS.maxDocumentsPerUser} documents. Delete one first.`, 409);
  }

  const { text, mimeType } = await extractRawText(file);
  const chunks = await prepareChunks(text, embedder);
  const counts = countFlags(chunks);
  const filename = safeFilename(file.name);

  const { rows } = await tx.query(
    `insert into documents(filename, mime_type, size_bytes, chunk_count, quarantined_count, flagged_count)
     values ($1, $2, $3, $4, $5, $6)
     returning id, created_at`,
    [filename, mimeType, file.bytes.length, chunks.length, counts.quarantined, counts.flagged],
  );
  const doc = rows[0];

  await tx.query(
    `insert into chunks(document_id, ordinal, content, embedding, embedding_model, risk_score, risk_flags, quarantined)
     select $1, t.ordinal, t.content, t.embedding::vector, $2, t.risk_score, string_to_array(t.flags, ','), t.quarantined
       from unnest($3::int[], $4::text[], $5::text[], $6::real[], $7::text[], $8::boolean[])
            as t(ordinal, content, embedding, risk_score, flags, quarantined)`,
    [
      doc.id,
      embedder.model,
      chunks.map((c) => c.ordinal),
      chunks.map((c) => c.content),
      chunks.map((c) => toPgVector(c.embedding)),
      chunks.map((c) => c.riskScore),
      chunks.map((c) => c.riskFlags.join(",")),
      chunks.map((c) => c.quarantined),
    ],
  );

  return {
    id: doc.id,
    filename,
    mimeType,
    sizeBytes: file.bytes.length,
    chunkCount: chunks.length,
    quarantinedCount: counts.quarantined,
    flaggedCount: counts.flagged,
    createdAt: new Date(doc.created_at).toISOString(),
  };
}
