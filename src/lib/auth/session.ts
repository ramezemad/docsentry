import { createHash, randomBytes } from "node:crypto";
import type { Tx } from "../db";

export const SESSION_COOKIE = "ds_session";

export interface SessionUser {
  id: string;
  kind: "github" | "guest";
  login: string;
}

export function hashToken(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}

/** Creates a session and returns the raw token. Only its hash is stored. */
export async function createSession(tx: Tx, userId: string, ttlSeconds: number): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await tx.query(
    "insert into sessions(token_hash, user_id, expires_at) values ($1, $2, now() + make_interval(secs => $3))",
    [hashToken(token), userId, ttlSeconds],
  );
  return token;
}

export async function getSessionUser(tx: Tx, token: string | undefined): Promise<SessionUser | null> {
  if (!token || token.length > 100) return null;
  const { rows } = await tx.query(
    `select u.id, u.kind, u.login
       from sessions s join users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now()
        and (u.expires_at is null or u.expires_at > now())`,
    [hashToken(token)],
  );
  return rows[0] ?? null;
}

export async function deleteSession(tx: Tx, token: string): Promise<void> {
  await tx.query("delete from sessions where token_hash = $1", [hashToken(token)]);
}
