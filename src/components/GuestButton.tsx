"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function GuestButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/auth/guest", { method: "POST" });
    if (res.ok) {
      router.push("/app");
      return;
    }
    const body = await res.json().catch(() => ({}));
    setError(body.error ?? "Could not start a guest session.");
    setBusy(false);
  }

  return (
    <>
      <button className="button" onClick={start} disabled={busy}>
        {busy ? "Preparing workspace…" : "Try it as a guest"}
      </button>
      {error && <p className="error">{error}</p>}
    </>
  );
}
