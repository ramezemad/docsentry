import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const OAUTH_COOKIE = "ds_oauth";

export interface OAuthStart {
  url: string;
  state: string;
  verifier: string;
}

/** Builds the GitHub authorize URL with a random state and a PKCE (S256) challenge. */
export function startGithubOAuth(clientId: string, redirectUri: string): OAuthStart {
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  // Empty scope: read-only access to public profile info. DocSentry never
  // asks for repo or email access.
  url.searchParams.set("scope", "");
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("allow_signup", "true");
  return { url: url.toString(), state, verifier };
}

export function statesMatch(expected: string, received: string | null): boolean {
  if (!received) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface GithubProfile {
  id: number;
  login: string;
}

/**
 * Exchanges the code for an access token, reads the user's id and login,
 * and discards the token. DocSentry stores no GitHub credentials.
 */
export async function fetchGithubProfile(params: {
  clientId: string;
  clientSecret: string;
  code: string;
  verifier: string;
  redirectUri: string;
}): Promise<GithubProfile> {
  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({
      client_id: params.clientId,
      client_secret: params.clientSecret,
      code: params.code,
      code_verifier: params.verifier,
      redirect_uri: params.redirectUri,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const tokenJson = (await tokenRes.json()) as { access_token?: string; error?: string };
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(`GitHub token exchange failed: ${tokenJson.error ?? tokenRes.status}`);
  }
  const userRes = await fetch("https://api.github.com/user", {
    headers: {
      authorization: `Bearer ${tokenJson.access_token}`,
      accept: "application/vnd.github+json",
      "user-agent": "docsentry",
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!userRes.ok) throw new Error(`GitHub user lookup failed: ${userRes.status}`);
  const user = (await userRes.json()) as { id?: unknown; login?: unknown };
  if (typeof user.id !== "number" || typeof user.login !== "string") {
    throw new Error("Unexpected GitHub user payload");
  }
  return { id: user.id, login: user.login };
}
