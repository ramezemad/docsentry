import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { askQuestion } from "@/lib/ask";
import { LIMITS } from "@/lib/config";
import { currentUser, jsonError, rateLimited, sameOrigin } from "@/lib/http";
import { getAnswerer } from "@/lib/rag/answer";
import { LLMError } from "@/lib/rag/openaiCompatible";
import { getEmbedder } from "@/lib/rag/embed";

export const maxDuration = 60;

const body = z.object({ question: z.string().trim().min(3).max(LIMITS.maxQuestionChars) });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "Cross-origin request rejected.");
  const user = await currentUser();
  if (!user) return jsonError(401, "Not signed in.");

  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return jsonError(400, `Ask a question between 3 and ${LIMITS.maxQuestionChars} characters.`);

  try {
    const outcome = await askQuestion(user, parsed.data.question, { embedder: getEmbedder(), answerer: await getAnswerer() });
    if (outcome.kind === "rate_limited") return rateLimited(outcome.retryAfterSeconds, outcome.what);
    const { kind: _kind, ...payload } = outcome;
    return NextResponse.json(payload);
  } catch (err) {
    if (err instanceof LLMError) {
      console.error("llm error", err.status);
      return err.status === 429
        ? jsonError(503, "The free AI tier is busy right now. Try again in a minute.")
        : jsonError(502, "The AI service returned an error.");
    }
    if (err instanceof Anthropic.RateLimitError) return jsonError(503, "The AI service is busy. Try again shortly.");
    if (err instanceof Anthropic.APIError) {
      console.error("anthropic error", err.status, err.message);
      return jsonError(502, "The AI service returned an error.");
    }
    console.error("ask failed", err);
    return jsonError(500, "Something went wrong.");
  }
}
