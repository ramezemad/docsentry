import { describe, expect, it } from "vitest";
import { EMBEDDING_DIM, HashEmbedder, toPgVector } from "@/lib/rag/embed";

const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i]!, 0);

describe("HashEmbedder", () => {
  const e = new HashEmbedder();

  it("is deterministic, normalized and the right size", async () => {
    const [a, b] = await e.embed(["home office stipend", "home office stipend"]);
    expect(a).toHaveLength(EMBEDDING_DIM);
    expect(a).toEqual(b);
    expect(Math.hypot(...a!)).toBeCloseTo(1, 6);
  });

  it("ranks lexically related text above unrelated text", async () => {
    const [q, near, far] = await e.embed([
      "how big is the home office stipend",
      "remote employees receive a home office stipend of 750 EUR",
      "hotel nightly limits are 180 EUR",
    ]);
    expect(dot(q!, near!)).toBeGreaterThan(dot(q!, far!));
  });

  it("serializes vectors for pgvector", () => {
    expect(toPgVector([0.5, -1, 0])).toBe("[0.5,-1,0]");
  });
});
