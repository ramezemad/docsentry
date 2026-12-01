import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { closePool, withSystem } from "../src/lib/db";
import { countFlags, extractRawText, prepareChunks } from "../src/lib/ingest";
import { getEmbedder, toPgVector } from "../src/lib/rag/embed";

/**
 * Embeds sample-docs/ once into sample_documents/sample_chunks. Each guest
 * workspace copies these rows, so creating a guest costs no API calls.
 * Re-run after changing sample docs or switching embedding provider.
 */
async function main() {
  const embedder = getEmbedder();
  const dir = path.resolve("sample-docs");
  const files = (await readdir(dir)).filter((f) => /\.(md|txt)$/.test(f)).sort();
  await withSystem(async (tx) => {
    await tx.query("delete from sample_documents");
    for (const name of files) {
      const bytes = await readFile(path.join(dir, name));
      const { text, mimeType } = await extractRawText({ name, bytes });
      const chunks = await prepareChunks(text, embedder);
      const counts = countFlags(chunks);
      const { rows } = await tx.query(
        `insert into sample_documents(filename, mime_type, size_bytes, chunk_count, quarantined_count, flagged_count)
         values ($1, $2, $3, $4, $5, $6) returning id`,
        [name, mimeType, bytes.length, chunks.length, counts.quarantined, counts.flagged],
      );
      for (const c of chunks) {
        await tx.query(
          `insert into sample_chunks(document_id, ordinal, content, embedding, embedding_model, risk_score, risk_flags, quarantined)
           values ($1, $2, $3, $4::vector, $5, $6, $7, $8)`,
          [rows[0].id, c.ordinal, c.content, toPgVector(c.embedding), embedder.model, c.riskScore, c.riskFlags, c.quarantined],
        );
      }
      console.log(`${name}: ${chunks.length} chunks, ${counts.quarantined} quarantined, ${counts.flagged} flagged`);
    }
  });
  console.log(`seeded ${files.length} sample documents with ${embedder.model}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
