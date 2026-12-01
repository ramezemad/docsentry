import { randomBytes } from "node:crypto";
import { LIMITS } from "./config";
import type { Tx } from "./db";
import type { DocumentSummary } from "./ingest";

// ---- users (system role) ----

export async function createGuestUser(tx: Tx): Promise<string> {
  const login = `guest-${randomBytes(3).toString("hex")}`;
  const { rows } = await tx.query(
    `insert into users(kind, login, expires_at) values ('guest', $1, now() + make_interval(hours => $2)) returning id`,
    [login, LIMITS.guestSessionHours],
  );
  return rows[0].id;
}

export async function upsertGithubUser(tx: Tx, githubId: number, login: string): Promise<string> {
  const { rows } = await tx.query(
    `insert into users(kind, github_id, login) values ('github', $1, $2)
     on conflict (github_id) do update set login = excluded.login
     returning id`,
    [githubId, login],
  );
  return rows[0].id;
}

/** Deletes expired guests (their documents cascade), expired sessions and old rate events. */
export async function cleanupExpired(tx: Tx): Promise<{ users: number; sessions: number }> {
  const users = await tx.query("delete from users where expires_at is not null and expires_at < now()");
  const sessions = await tx.query("delete from sessions where expires_at < now()");
  await tx.query("delete from rate_events where created_at < now() - interval '2 days'");
  return { users: users.rowCount ?? 0, sessions: sessions.rowCount ?? 0 };
}

// ---- tenant-scoped (run inside withUser) ----

/** Copies the shared sample corpus, including precomputed embeddings, into the current workspace. */
export async function copySampleDocuments(tx: Tx): Promise<number> {
  const { rowCount } = await tx.query(
    `with inserted as (
       insert into documents(filename, mime_type, size_bytes, chunk_count, quarantined_count, flagged_count)
       select filename, mime_type, size_bytes, chunk_count, quarantined_count, flagged_count
         from sample_documents order by filename
       returning id, filename
     )
     insert into chunks(document_id, ordinal, content, embedding, embedding_model, risk_score, risk_flags, quarantined)
     select i.id, sc.ordinal, sc.content, sc.embedding, sc.embedding_model, sc.risk_score, sc.risk_flags, sc.quarantined
       from inserted i
       join sample_documents sd on sd.filename = i.filename
       join sample_chunks sc on sc.document_id = sd.id`,
  );
  return rowCount ?? 0;
}

export async function listDocuments(tx: Tx): Promise<DocumentSummary[]> {
  const { rows } = await tx.query(
    `select id, filename, mime_type, size_bytes, chunk_count, quarantined_count, flagged_count, created_at
       from documents order by created_at desc, filename`,
  );
  return rows.map((r) => ({
    id: r.id,
    filename: r.filename,
    mimeType: r.mime_type,
    sizeBytes: r.size_bytes,
    chunkCount: r.chunk_count,
    quarantinedCount: r.quarantined_count,
    flaggedCount: r.flagged_count,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export interface FlaggedChunk {
  id: string;
  ordinal: number;
  excerpt: string;
  riskScore: number;
  riskFlags: string[];
  quarantined: boolean;
}

export async function listFlaggedChunks(tx: Tx, documentId: string): Promise<FlaggedChunk[]> {
  const { rows } = await tx.query(
    `select id, ordinal, left(content, 400) as excerpt, risk_score, risk_flags, quarantined
       from chunks where document_id = $1 and cardinality(risk_flags) > 0
      order by ordinal`,
    [documentId],
  );
  return rows.map((r) => ({
    id: r.id,
    ordinal: r.ordinal,
    excerpt: r.excerpt,
    riskScore: r.risk_score,
    riskFlags: r.risk_flags,
    quarantined: r.quarantined,
  }));
}

export async function deleteDocument(tx: Tx, documentId: string): Promise<boolean> {
  const res = await tx.query("delete from documents where id = $1", [documentId]);
  return (res.rowCount ?? 0) > 0;
}
