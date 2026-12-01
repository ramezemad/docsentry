import type { Tx } from "../db";
import { type Embedder, toPgVector } from "./embed";

export interface RetrievedChunk {
  id: string;
  documentId: string;
  filename: string;
  ordinal: number;
  content: string;
  riskScore: number;
  riskFlags: string[];
  score: number;
}

/** Reciprocal-rank-fusion constant; 60 is the value from the original paper. */
const RRF_K = 60;
const CANDIDATES = 24;

/**
 * Hybrid retrieval: vector similarity and Postgres full-text search, merged
 * with reciprocal rank fusion. Must run inside withUser(): there is no
 * user_id filter here on purpose, because row-level security supplies it.
 * Quarantined chunks are excluded at the query level, so they can never
 * reach the model.
 */
export async function retrieve(
  tx: Tx,
  embedder: Embedder,
  question: string,
  k: number,
): Promise<RetrievedChunk[]> {
  const [qvec] = await embedder.embed([question], "query");
  const { rows } = await tx.query(
    `
    with vec as (
      select c.id, row_number() over (order by c.embedding <=> $1::vector) as r
      from chunks c
      where not c.quarantined and c.embedding_model = $2
      order by c.embedding <=> $1::vector
      limit $4
    ),
    q as (select websearch_to_tsquery('english', $3) as query),
    fts as (
      select c.id, row_number() over (order by ts_rank_cd(c.tsv, q.query) desc) as r
      from chunks c, q
      where not c.quarantined and c.tsv @@ q.query
      order by ts_rank_cd(c.tsv, q.query) desc
      limit $4
    ),
    fused as (
      select coalesce(vec.id, fts.id) as id,
             coalesce(1.0 / (${RRF_K} + vec.r), 0) + coalesce(1.0 / (${RRF_K} + fts.r), 0) as score
      from vec full outer join fts on vec.id = fts.id
    )
    select c.id, c.document_id, d.filename, c.ordinal, c.content, c.risk_score, c.risk_flags, f.score
    from fused f
    join chunks c on c.id = f.id
    join documents d on d.id = c.document_id
    order by f.score desc
    limit $5
    `,
    [toPgVector(qvec!), embedder.model, question, CANDIDATES, k],
  );
  return rows.map((r) => ({
    id: r.id,
    documentId: r.document_id,
    filename: r.filename,
    ordinal: r.ordinal,
    content: r.content,
    riskScore: r.risk_score,
    riskFlags: r.risk_flags,
    score: Number(r.score),
  }));
}
