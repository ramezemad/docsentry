import { describe, expect, it } from "vitest";
import { chunkText } from "@/lib/rag/chunk";

describe("chunkText", () => {
  it("keeps short text as one chunk", () => {
    expect(chunkText("Hello world.")).toEqual(["Hello world."]);
  });

  it("starts a new chunk at each heading and prefixes the heading", () => {
    const text = "# Title\n\nIntro.\n\n## Leave\n\n25 days.\n\n## Travel\n\nEconomy class.";
    const chunks = chunkText(text);
    expect(chunks).toEqual(["# Title\n\nIntro.", "## Leave\n\n25 days.", "## Travel\n\nEconomy class."]);
  });

  it("splits long sections with overlap and repeats the heading", () => {
    const para = (i: number) => `Paragraph ${i} ` + "talks about stipends and equipment. ".repeat(8);
    const text = "## Equipment\n\n" + Array.from({ length: 8 }, (_, i) => para(i)).join("\n\n");
    const chunks = chunkText(text, { targetChars: 700, maxChars: 1000, overlapChars: 120 });
    expect(chunks.length).toBeGreaterThan(2);
    for (const c of chunks) {
      expect(c.startsWith("## Equipment")).toBe(true);
      expect(c.length).toBeLessThanOrEqual(1000 + 200);
    }
    // Every paragraph appears somewhere.
    for (let i = 0; i < 8; i++) expect(chunks.some((c) => c.includes(`Paragraph ${i} `))).toBe(true);
  });

  it("hard-splits a single giant token", () => {
    const chunks = chunkText("x".repeat(5000), { maxChars: 1000, targetChars: 900 });
    expect(chunks.every((c) => c.length <= 1000)).toBe(true);
    expect(chunks.join("").length).toBe(5000);
  });

  it("returns nothing for blank input", () => {
    expect(chunkText("  \n\n  ")).toEqual([]);
  });
});
