import { LIMITS, config, scaledLimit } from "./config";
import { withSystem, withUser } from "./db";
import type { SessionUser } from "./auth/session";
import type { Answerer, Citation } from "./rag/answer";
import type { Embedder } from "./rag/embed";
import { retrieve } from "./rag/retrieve";
import { assessInjectionRisk } from "./security/injection";
import { consume } from "./security/rateLimit";

export interface Source {
  n: number;
  documentId: string;
  filename: string;
  part: number;
  excerpt: string;
  flagged: boolean;
}

export type AskOutcome =
  | { kind: "rate_limited"; retryAfterSeconds: number; what: string }
  | {
      kind: "ok";
      answer: string | null;
      citations: Citation[];
      sources: Source[];
      blocked: boolean;
      guardReasons: string[];
      questionFlags: string[];
      model: string | null;
      mode: "answer" | "no_sources" | "retrieval_only";
    };

/**
 * The question pipeline: rate limits, retrieval under row-level security,
 * then the model call. The database transaction is closed before the model
 * call, so a slow LLM response doesn't hold a pooled connection.
 */
export async function askQuestion(
  user: SessionUser,
  question: string,
  deps: { embedder: Embedder; answerer: Answerer | null },
): Promise<AskOutcome> {
  const perHour = scaledLimit(LIMITS.askPerHour[user.kind]);
  const limit = await withSystem(async (tx) => {
    const own = await consume(tx, `ask:${user.id}`, perHour, 3600);
    if (!own.allowed) return { ...own, what: "questions" };
    if (deps.answerer) {
      const global = await consume(tx, "llm:global", config().DAILY_LLM_LIMIT, 86400);
      if (!global.allowed) return { ...global, what: "the demo's daily AI budget" };
    }
    return { ...own, what: "" };
  });
  if (!limit.allowed) return { kind: "rate_limited", retryAfterSeconds: limit.retryAfterSeconds, what: limit.what };

  const questionFlags = assessInjectionRisk(question).flags;
  const chunks = await withUser(user.id, (tx) => retrieve(tx, deps.embedder, question, LIMITS.retrievalK));
  const sources: Source[] = chunks.map((c, i) => ({
    n: i + 1,
    documentId: c.documentId,
    filename: c.filename,
    part: c.ordinal + 1,
    excerpt: c.content.length > 600 ? `${c.content.slice(0, 600)}…` : c.content,
    flagged: c.riskFlags.length > 0,
  }));

  const base = { kind: "ok" as const, citations: [], sources, blocked: false, guardReasons: [], questionFlags, model: null };
  if (chunks.length === 0) {
    return {
      ...base,
      answer: "None of your documents seem to cover this. Try rephrasing, or upload a document that does.",
      mode: "no_sources",
    };
  }
  if (!deps.answerer) return { ...base, answer: null, mode: "retrieval_only" };

  const result = await deps.answerer.answer(question, chunks);
  return {
    ...base,
    answer: result.answer,
    citations: result.citations,
    blocked: result.blocked,
    guardReasons: result.guardReasons,
    model: result.model,
    mode: "answer",
  };
}
