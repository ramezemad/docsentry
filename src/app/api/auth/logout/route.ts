import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { SESSION_COOKIE, deleteSession } from "@/lib/auth/session";
import { withSystem } from "@/lib/db";
import { jsonError, sameOrigin } from "@/lib/http";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "Cross-origin request rejected.");
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token) await withSystem((tx) => deleteSession(tx, token));
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
