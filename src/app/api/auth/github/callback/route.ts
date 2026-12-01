import { NextResponse, type NextRequest } from "next/server";
import { OAUTH_COOKIE, fetchGithubProfile, statesMatch } from "@/lib/auth/github";
import { createSession } from "@/lib/auth/session";
import { LIMITS, config } from "@/lib/config";
import { withSystem } from "@/lib/db";
import { sessionCookie } from "@/lib/http";
import { upsertGithubUser } from "@/lib/workspace";

export async function GET(req: NextRequest) {
  const { GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, APP_URL } = config();
  const fail = (reason: string) => {
    const res = NextResponse.redirect(`${APP_URL}/?login_error=${encodeURIComponent(reason)}`);
    res.cookies.delete({ name: OAUTH_COOKIE, path: "/api/auth/github" });
    return res;
  };
  if (!GITHUB_CLIENT_ID || !GITHUB_CLIENT_SECRET) return fail("not_configured");

  const [state, verifier] = (req.cookies.get(OAUTH_COOKIE)?.value ?? "").split(".");
  const code = req.nextUrl.searchParams.get("code");
  if (!state || !verifier || !statesMatch(state, req.nextUrl.searchParams.get("state"))) return fail("state");
  if (!code) return fail("denied");

  let profile;
  try {
    profile = await fetchGithubProfile({
      clientId: GITHUB_CLIENT_ID,
      clientSecret: GITHUB_CLIENT_SECRET,
      code,
      verifier,
      redirectUri: `${APP_URL}/api/auth/github/callback`,
    });
  } catch (err) {
    console.error("github oauth failed", err instanceof Error ? err.message : err);
    return fail("github");
  }

  const ttl = LIMITS.githubSessionDays * 86400;
  const token = await withSystem(async (tx) => {
    const userId = await upsertGithubUser(tx, profile.id, profile.login);
    return createSession(tx, userId, ttl);
  });
  const res = NextResponse.redirect(`${APP_URL}/app`);
  res.cookies.delete({ name: OAUTH_COOKIE, path: "/api/auth/github" });
  res.cookies.set(sessionCookie(token, ttl));
  return res;
}
