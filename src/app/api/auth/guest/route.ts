import { NextResponse } from "next/server";
import { createSession } from "@/lib/auth/session";
import { LIMITS, scaledLimit } from "@/lib/config";
import { withSystem, withUser } from "@/lib/db";
import { clientIp, jsonError, rateLimited, sameOrigin, sessionCookie } from "@/lib/http";
import { consume, hashIp } from "@/lib/security/rateLimit";
import { cleanupExpired, copySampleDocuments, createGuestUser } from "@/lib/workspace";

/** Creates a 24-hour guest workspace preloaded with the sample documents. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "Cross-origin request rejected.");
  const ttl = LIMITS.guestSessionHours * 3600;

  const result = await withSystem(async (tx) => {
    const limit = await consume(tx, `guest-ip:${hashIp(clientIp(req))}`, scaledLimit(LIMITS.guestsPerIpPerHour), 3600);
    if (!limit.allowed) return { limited: limit.retryAfterSeconds } as const;
    await cleanupExpired(tx);
    const userId = await createGuestUser(tx);
    const token = await createSession(tx, userId, ttl);
    return { userId, token } as const;
  });
  if ("limited" in result) return rateLimited(result.limited!, "guest workspaces");

  await withUser(result.userId, (tx) => copySampleDocuments(tx));
  const res = NextResponse.json({ ok: true });
  res.cookies.set(sessionCookie(result.token, ttl));
  return res;
}
