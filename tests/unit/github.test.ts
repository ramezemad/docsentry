import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { startGithubOAuth, statesMatch } from "@/lib/auth/github";

describe("GitHub OAuth", () => {
  it("builds an authorize URL with state and an S256 PKCE challenge", () => {
    const { url, state, verifier } = startGithubOAuth("client123", "https://app.example/api/auth/github/callback");
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(u.searchParams.get("client_id")).toBe("client123");
    expect(u.searchParams.get("state")).toBe(state);
    expect(u.searchParams.get("scope")).toBe("");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("code_challenge")).toBe(createHash("sha256").update(verifier).digest("base64url"));
    expect(state.length).toBeGreaterThanOrEqual(32);
  });

  it("generates fresh values on every call", () => {
    const a = startGithubOAuth("c", "https://x/cb");
    const b = startGithubOAuth("c", "https://x/cb");
    expect(a.state).not.toBe(b.state);
    expect(a.verifier).not.toBe(b.verifier);
  });

  it("compares state safely", () => {
    expect(statesMatch("abc", "abc")).toBe(true);
    expect(statesMatch("abc", "abd")).toBe(false);
    expect(statesMatch("abc", "ab")).toBe(false);
    expect(statesMatch("abc", null)).toBe(false);
  });
});
