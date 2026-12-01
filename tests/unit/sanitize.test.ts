import { describe, expect, it } from "vitest";
import { countInvisible, sanitizeText } from "@/lib/security/sanitize";

describe("sanitizeText", () => {
  it("removes zero-width, bidi and tag characters", () => {
    const hidden = "pay\u200Bment \u202Eevil\u202C \u{E0049}\u{E0047}ok";
    expect(countInvisible(hidden)).toBe(5);
    expect(sanitizeText(hidden)).toBe("payment evil ok");
  });

  it("normalizes compatibility forms so lookalikes can't dodge filters", () => {
    expect(sanitizeText("ｉｇｎｏｒｅ")).toBe("ignore");
  });

  it("strips control characters but keeps newlines and tabs", () => {
    expect(sanitizeText("a\u0000b\tc\r\nd\u0007")).toBe("ab\tc\nd");
  });

  it("collapses runs of blank lines", () => {
    expect(sanitizeText("a\n\n\n\n\nb")).toBe("a\n\nb");
  });
});
