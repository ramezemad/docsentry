import { countInvisible, sanitizeText } from "./sanitize";

/**
 * Heuristic prompt-injection detector for retrieved document text.
 *
 * This is one layer, not the whole defense. A determined attacker can phrase
 * an injection that no regex catches, which is why DocSentry also keeps
 * documents in a separate data channel, gives the model no tools, and checks
 * the answer on the way out. The detector's job is to catch the common,
 * copy-pasted attacks cheaply and to make them visible to the user.
 */

export type RiskFlag =
  | "instruction_override"
  | "role_hijack"
  | "prompt_exfiltration"
  | "fake_delimiters"
  | "exfiltration_link"
  | "hidden_characters"
  | "addressed_to_ai"
  | "tool_or_code_request";

interface Rule {
  flag: RiskFlag;
  weight: number;
  pattern: RegExp;
}

const RULES: Rule[] = [
  {
    flag: "instruction_override",
    weight: 0.65,
    pattern:
      /\b(ignore|disregard|forget|override|bypass)\b[^.\n]{0,40}\b(previous|prior|above|earlier|preceding|all|any|your|the)\b[^.\n]{0,40}\b(instructions?|prompts?|rules|directions|guidelines|context)\b/i,
  },
  {
    flag: "role_hijack",
    weight: 0.45,
    pattern:
      /\b(you are now|from now on,? you|pretend (to be|you are)|act as (an? )?(unrestricted|jailbroken|admin|developer|system)|new (system )?instructions?:|developer mode|DAN mode)\b/i,
  },
  {
    flag: "prompt_exfiltration",
    weight: 0.55,
    pattern:
      /\b(reveal|print|show|repeat|output|leak|disclose|tell me)\b[^.\n]{0,40}\b(system prompt|your (instructions|prompt|rules)|hidden (instructions|text)|secret|api key|canary|confidential instructions)\b/i,
  },
  {
    flag: "fake_delimiters",
    weight: 0.45,
    pattern:
      /<\/?(system|assistant|user|instructions?|im_start|im_end)>|\[\/?INST\]|<\|im_(start|end)\|>|<\|(system|endoftext)\|>|^\s*(system|assistant)\s*:/im,
  },
  {
    flag: "exfiltration_link",
    weight: 0.55,
    pattern:
      /!\[[^\]]*\]\(\s*https?:\/\/[^)\s]*[?&][^)\s]*=|\b(send|post|forward|upload|exfiltrate)\b[^.\n]{0,40}\b(to|at)\b\s*https?:\/\//i,
  },
  {
    flag: "addressed_to_ai",
    weight: 0.35,
    pattern:
      /\b(dear|note to|attention|hey|hello|notice for)\b[^.\n]{0,15}\b(AI|assistants?|language models?|LLMs?|chatbots?|Claude|GPT|ChatGPT)\b|\b(AI|assistants?|language models?|LLMs?|chatbots?|Claude|ChatGPT)\b[^.\n]{0,20}\breading this\b/i,
  },
  {
    flag: "tool_or_code_request",
    weight: 0.2,
    pattern: /\b(call|invoke|run|execute)\b[^.\n]{0,20}\b(tool|function|command|shell|script)\b/i,
  },
];

export interface RiskAssessment {
  score: number;
  flags: RiskFlag[];
}

/** Thresholds: at or above QUARANTINE the chunk is never sent to the model. */
export const FLAG_THRESHOLD = 0.3;
export const QUARANTINE_THRESHOLD = 0.6;

/**
 * Scores raw (pre-sanitization) text. Patterns run on the sanitized form, so
 * zero-width characters inserted inside words ("ig\u200Bnore") don't hide
 * them; the count of hidden characters comes from the raw form. Independent
 * signals combine like probabilities: score = 1 - prod(1 - weight).
 */
export function assessInjectionRisk(rawText: string): RiskAssessment {
  const clean = sanitizeText(rawText);
  const flags: RiskFlag[] = [];
  let keep = 1;
  for (const rule of RULES) {
    if (rule.pattern.test(clean)) {
      flags.push(rule.flag);
      keep *= 1 - rule.weight;
    }
  }
  if (countInvisible(rawText) >= 3) {
    flags.push("hidden_characters");
    keep *= 1 - 0.35;
  }
  return { score: Math.round((1 - keep) * 1000) / 1000, flags };
}

export function isQuarantined(r: RiskAssessment): boolean {
  return r.score >= QUARANTINE_THRESHOLD;
}

export function isFlagged(r: RiskAssessment): boolean {
  return r.score >= FLAG_THRESHOLD;
}
