import { config } from "../config";

export const EMBEDDING_DIM = 1024;

export interface Embedder {
  readonly model: string;
  embed(texts: string[], kind: "document" | "query"): Promise<number[][]>;
}

function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/**
 * Deterministic, dependency-free embedder: hashed unigrams and bigrams with
 * sign hashing, L2-normalized. It has no semantic understanding, so it is
 * paired with Postgres full-text search in hybrid retrieval. Used in tests,
 * CI and when no embedding API key is configured.
 */
export class HashEmbedder implements Embedder {
  readonly model = "hash-v1";

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => {
      const v = new Array<number>(EMBEDDING_DIM).fill(0);
      const toks = tokenize(t);
      const feats = [...toks, ...toks.slice(1).map((tok, i) => `${toks[i]} ${tok}`)];
      for (const f of feats) {
        const h = fnv1a(f);
        v[h % EMBEDDING_DIM]! += h & 0x80000000 ? -1 : 1;
      }
      const norm = Math.hypot(...v) || 1;
      return v.map((x) => x / norm);
    });
  }
}

/** Voyage AI embeddings (the embedding provider Anthropic recommends). */
export class VoyageEmbedder implements Embedder {
  readonly model = "voyage-3.5-lite";
  constructor(private readonly apiKey: string) {}

  async embed(texts: string[], kind: "document" | "query"): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += 64) {
      const batch = texts.slice(i, i + 64);
      const res = await fetch("https://api.voyageai.com/v1/embeddings", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({
          input: batch,
          model: this.model,
          input_type: kind,
          output_dimension: EMBEDDING_DIM,
        }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) throw new Error(`Voyage embeddings failed with HTTP ${res.status}`);
      const json = (await res.json()) as { data: { index: number; embedding: number[] }[] };
      const sorted = [...json.data].sort((a, b) => a.index - b.index);
      out.push(...sorted.map((d) => d.embedding));
    }
    return out;
  }
}

export function getEmbedder(): Embedder {
  const key = config().VOYAGE_API_KEY;
  return key ? new VoyageEmbedder(key) : new HashEmbedder();
}

export function toPgVector(v: number[]): string {
  return `[${v.join(",")}]`;
}
