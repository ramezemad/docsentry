import { redirect } from "next/navigation";
import { GuestButton } from "@/components/GuestButton";
import { currentUser } from "@/lib/http";

const LOGIN_ERRORS: Record<string, string> = {
  state: "Sign-in expired or was tampered with. Please try again.",
  denied: "GitHub sign-in was cancelled.",
  github: "GitHub sign-in failed. Please try again.",
  not_configured: "GitHub sign-in isn't configured on this deployment. Try guest mode.",
};

export default async function Home({ searchParams }: { searchParams: Promise<{ login_error?: string }> }) {
  if (await currentUser()) redirect("/app");
  const { login_error } = await searchParams;
  const error = login_error ? (LOGIN_ERRORS[login_error] ?? "Sign-in failed.") : null;

  return (
    <main className="landing">
      <header className="brand">
        <span className="logo" aria-hidden>
          ◆
        </span>
        DocSentry
      </header>
      <h1>Ask your documents. Don&apos;t let them give the orders.</h1>
      <p className="lede">
        Upload documents and ask questions. Answers come only from your files, with citations you can check. Documents
        are treated as untrusted data: text that tries to hijack the AI is detected, quarantined and never sent to the
        model.
      </p>
      {error && <p className="error">{error}</p>}
      <div className="cta">
        <GuestButton />
        <a className="button secondary" href="/api/auth/github">
          Sign in with GitHub
        </a>
      </div>
      <p className="hint">
        Guest mode needs no account. It loads four sample documents for a fictional company, one of which contains a
        planted prompt-injection attack. Guest workspaces are deleted after 24 hours.
      </p>
      <section className="features">
        <div>
          <h2>Isolated by the database</h2>
          <p>Postgres row-level security scopes every query to the signed-in user, so one bug can&apos;t leak another tenant&apos;s files.</p>
        </div>
        <div>
          <h2>Injection-aware</h2>
          <p>Uploads are scanned for injected instructions and hidden characters. The model gets no tools, and answers are checked on the way out.</p>
        </div>
        <div>
          <h2>Grounded and measured</h2>
          <p>Hybrid vector and keyword retrieval, cited answers, and a Python evaluation suite that scores accuracy and attack resistance.</p>
        </div>
      </section>
      <footer>
        <a href="https://github.com/ramezemad/docsentry">Source on GitHub</a>
      </footer>
    </main>
  );
}
