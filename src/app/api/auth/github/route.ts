import { NextResponse } from "next/server";
import { OAUTH_COOKIE, startGithubOAuth } from "@/lib/auth/github";
import { config } from "@/lib/config";
import { isSecureCookie, jsonError } from "@/lib/http";

export async function GET() {
  const { GITHUB_CLIENT_ID, APP_URL } = config();
  if (!GITHUB_CLIENT_ID) return jsonError(503, "GitHub login is not configured on this deployment.");
  const redirectUri = `${APP_URL}/api/auth/github/callback`;
  const { url, state, verifier } = startGithubOAuth(GITHUB_CLIENT_ID, redirectUri);
  const res = NextResponse.redirect(url);
  res.cookies.set({
    name: OAUTH_COOKIE,
    value: `${state}.${verifier}`,
    httpOnly: true,
    secure: isSecureCookie(),
    sameSite: "lax",
    path: "/api/auth/github",
    maxAge: 600,
  });
  return res;
}
