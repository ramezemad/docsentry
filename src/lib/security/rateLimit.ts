import { createHmac } from "node:crypto";
import type { Tx } from "../db";
import { config } from "../config";

export interface RateResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Sliding-window limiter stored in Postgres, so it works across serverless
 * instances without Redis. A transaction-scoped advisory lock on the bucket
 * serializes concurrent requests, so two parallel calls can't both take the
 * last slot.
 */
export async function consume(tx: Tx, bucket: string, limit: number, windowSeconds: number): Promise<RateResult> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [bucket]);
  const { rows } = await tx.query(
    `select count(*)::int as used, min(created_at) as oldest
       from rate_events
      where bucket = $1 and created_at > now() - make_interval(secs => $2)`,
    [bucket, windowSeconds],
  );
  const used: number = rows[0].used;
  if (used >= limit) {
    const oldest = new Date(rows[0].oldest).getTime();
    const retry = Math.max(1, Math.ceil((oldest + windowSeconds * 1000 - Date.now()) / 1000));
    return { allowed: false, remaining: 0, retryAfterSeconds: retry };
  }
  await tx.query("insert into rate_events(bucket) values ($1)", [bucket]);
  return { allowed: true, remaining: limit - used - 1, retryAfterSeconds: 0 };
}

/** Keyed hash of a client IP, so rate-limit rows never contain raw addresses. */
export function hashIp(ip: string): string {
  return createHmac("sha256", config().APP_SECRET).update(ip).digest("base64url").slice(0, 22);
}

export async function pruneRateEvents(tx: Tx): Promise<number> {
  const res = await tx.query("delete from rate_events where created_at < now() - interval '2 days'");
  return res.rowCount ?? 0;
}
