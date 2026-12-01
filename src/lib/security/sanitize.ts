/**
 * Characters that render as nothing (or reorder text) and are a common way
 * to hide instructions from a human reviewer while the model still reads
 * them: zero-width characters, bidi overrides, and Unicode tag characters.
 */
const INVISIBLE =
  /[​-‏⁠-⁤﻿‪-‮⁦-⁩\u{E0000}-\u{E007F}]/gu;

/** C0/C1 control characters, keeping tab and newline. */
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;

export function countInvisible(text: string): number {
  return text.match(INVISIBLE)?.length ?? 0;
}

/** Normalizes untrusted document text before it is stored or shown to the model. */
export function sanitizeText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/\r\n?/g, "\n")
    .replace(INVISIBLE, "")
    .replace(CONTROL, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
