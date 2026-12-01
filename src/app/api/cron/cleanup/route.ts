import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { config } from "@/lib/config";
import { withSystem } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { cleanupExpired } from "@/lib/workspace";

/** Called daily by Vercel Cron, which sends "Authorization: Bearer $CRON_SECRET". */
export async function GET(req: Request) {
  const secret = config().CRON_SECRET;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (!secret || got.length !== want.length || !timingSafeEqual(got, want)) return jsonError(401, "Unauthorized.");
  const result = await withSystem((tx) => cleanupExpired(tx));
  return NextResponse.json(result);
}
