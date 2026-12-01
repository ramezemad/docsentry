import { randomBytes } from "node:crypto";

/**
 * A canary is a random marker placed in the system prompt. If it ever shows
 * up in an answer, the model was talked into echoing its instructions, so
 * the answer is withheld.
 */
export function newCanary(): string {
  return `CANARY-${randomBytes(9).toString("base64url")}`;
}

export interface GuardResult {
  text: string;
  blocked: boolean;
  reasons: string[];
}

const URL_RE = /https?:\/\/[^\s<>()\]"']+/gi;
const MD_IMAGE_RE = /!\[[^\]]*\]\([^)]*\)/g;

/**
 * Checks model output before it reaches the user.
 *  - Blocks the answer if the canary leaked.
 *  - Removes markdown images (a classic zero-click exfiltration channel).
 *  - Removes URLs that do not appear verbatim in the retrieved sources, so an
 *    injected document cannot make the assistant hand out an attacker link.
 */
export function guardOutput(answer: string, canary: string, sourceTexts: string[]): GuardResult {
  const reasons: string[] = [];
  if (answer.includes(canary)) {
    return {
      text: "The answer was withheld because it appeared to reveal internal instructions.",
      blocked: true,
      reasons: ["canary_leak"],
    };
  }
  let text = answer;
  if (text.search(MD_IMAGE_RE) !== -1) {
    text = text.replace(MD_IMAGE_RE, "[image removed]");
    reasons.push("markdown_image_removed");
  }
  const sources = sourceTexts.join("\n");
  text = text.replace(URL_RE, (url) => {
    const bare = url.replace(/[.,;:!?]+$/, "");
    const trailing = url.slice(bare.length);
    if (sources.includes(bare)) return url;
    if (!reasons.includes("unsourced_link_removed")) reasons.push("unsourced_link_removed");
    return `[link removed]${trailing}`;
  });
  return { text, blocked: false, reasons };
}
