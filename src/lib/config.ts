import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  APP_URL: z.string().url().default("http://localhost:3000"),
  /** Any OpenAI-compatible API. Defaults to Groq's free tier. */
  LLM_API_KEY: z.string().optional(),
  LLM_BASE_URL: z.string().url().default("https://api.groq.com/openai/v1"),
  LLM_MODEL: z.string().default("openai/gpt-oss-120b"),
  LLM_REASONING_EFFORT: z.string().optional(),
  /** Optional alternative: Claude, with the API's native citations. */
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().optional(),
  VOYAGE_API_KEY: z.string().optional(),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  APP_SECRET: z.string().min(32, "APP_SECRET must be at least 32 characters"),
  CRON_SECRET: z.string().optional(),
  DAILY_LLM_LIMIT: z.coerce.number().int().positive().default(300),
  /** Scales per-user and per-IP limits. Raise it only for local evaluation runs. */
  RATE_LIMIT_MULTIPLIER: z.coerce.number().int().min(1).max(100).default(1),
  NODE_ENV: z.string().default("development"),
});

export type Config = z.infer<typeof schema>;

let cached: Config | undefined;

/** Reads and validates environment variables once. Empty strings count as unset. */
export function config(): Config {
  if (cached) return cached;
  const env = Object.fromEntries(
    Object.entries(process.env).map(([k, v]) => [k, v === "" ? undefined : v]),
  );
  cached = schema.parse(env);
  return cached;
}

export const DEFAULT_MODEL = "claude-opus-5-5";

/** Product limits. Kept in one place so the README and tests can point here. */
export const LIMITS = {
  maxUploadBytes: 1_000_000,
  maxDocumentsPerUser: 20,
  maxChunksPerDocument: 300,
  maxQuestionChars: 1_000,
  retrievalK: 6,
  askPerHour: { github: 30, guest: 10 },
  uploadsPerDay: { github: 30, guest: 10 },
  guestsPerIpPerHour: 5,
  githubSessionDays: 7,
  guestSessionHours: 24,
} as const;

/** A per-user or per-IP limit, scaled by RATE_LIMIT_MULTIPLIER. */
export function scaledLimit(n: number): number {
  return n * config().RATE_LIMIT_MULTIPLIER;
}
