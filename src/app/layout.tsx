import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DocSentry: document Q&A that resists prompt injection",
  description:
    "Ask questions about your documents and get cited answers. Built with per-user isolation, prompt-injection defenses and an evaluation suite.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
