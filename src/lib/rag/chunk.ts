export interface ChunkOptions {
  targetChars: number;
  maxChars: number;
  overlapChars: number;
}

const DEFAULTS: ChunkOptions = { targetChars: 900, maxChars: 1400, overlapChars: 150 };

function splitSentences(paragraph: string, maxChars: number): string[] {
  if (paragraph.length <= maxChars) return [paragraph];
  const sentences = paragraph.match(/[^.!?\n]+[.!?]*\s*/g) ?? [paragraph];
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if (cur && cur.length + s.length > maxChars) {
      out.push(cur.trim());
      cur = "";
    }
    // A single "sentence" longer than maxChars (e.g. a minified blob) is hard-split.
    if (s.length > maxChars) {
      for (let i = 0; i < s.length; i += maxChars) out.push(s.slice(i, i + maxChars).trim());
      continue;
    }
    cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function tail(text: string, chars: number): string {
  if (text.length <= chars) return text;
  const slice = text.slice(-chars);
  const boundary = slice.search(/[.!?]\s|\n/);
  return boundary >= 0 ? slice.slice(boundary + 1).trim() : slice.trim();
}

/**
 * Splits sanitized text into overlapping chunks on paragraph and sentence
 * boundaries. Each chunk is prefixed with its nearest markdown heading so it
 * still makes sense when retrieved on its own.
 */
export function chunkText(text: string, opts: Partial<ChunkOptions> = {}): string[] {
  const o = { ...DEFAULTS, ...opts };
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let heading = "";
  let overlap = ""; // tail of the previous chunk, carried into the next one
  let body = ""; // new content not yet emitted

  const flush = () => {
    if (!body.trim()) return;
    // Carry the overlap only when it still fits under maxChars.
    const withOverlap = overlap && overlap.length + body.length + 2 <= o.maxChars;
    const text = withOverlap ? `${overlap}\n\n${body}` : body;
    const prefix = heading && !text.startsWith(heading) ? `${heading}\n\n` : "";
    chunks.push(prefix + text.trim());
    overlap = tail(body.trim(), o.overlapChars);
    body = "";
  };

  for (const para of paragraphs) {
    const isHeading = /^#{1,6}\s/.test(para) && para.length < 200 && !para.includes("\n");
    if (isHeading) {
      flush();
      heading = para;
      overlap = ""; // don't carry text across sections
      continue;
    }
    for (const piece of splitSentences(para, o.maxChars)) {
      if (body && overlap.length + body.length + piece.length + 2 > o.targetChars) flush();
      body = body ? `${body}\n\n${piece}` : piece;
    }
  }
  flush();
  return chunks;
}
