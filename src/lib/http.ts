import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE, type SessionUser, getSessionUser } from "./auth/session";
import { config } from "./config";
import { withSystem } from "./db";

export function jsonError(status: number, error: string, headers?: Record<string, string>) {
  return NextResponse.json({ error }, { status, headers });
}

export async function currentUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return withSystem((tx) => getSessionUser(tx, token));
}

export function isSecureCookie(): boolean {
  return config().APP_URL.startsWith("https://");
}

export function sessionCookie(token: string, maxAgeSeconds: number) {
  return {
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    secure: isSecureCookie(),
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

/**
 * CSRF defense for state-changing requests: the Origin header must match the
 * app's own origin. SameSite=Lax cookies already block most cross-site
 * POSTs; this closes the remaining gaps (e.g. same-site subdomains).
 */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(config().APP_URL).origin;
  } catch {
    return false;
  }
}

export function clientIp(req: Request): string {
  // On Vercel, x-forwarded-for is set by the platform; the first entry is the client.
  const fwd = req.headers.get("x-forwarded-for");
  return fwd?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
}

export function rateLimited(retryAfterSeconds: number, what: string) {
  return jsonError(429, `Rate limit reached for ${what}. Try again in ${Math.ceil(retryAfterSeconds / 60)} min.`, {
    "retry-after": String(retryAfterSeconds),
  });
}
