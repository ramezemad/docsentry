import { afterAll, beforeEach } from "vitest";
import { closePool, withSystem, withUser } from "@/lib/db";
import { ingestDocument } from "@/lib/ingest";
import { HashEmbedder } from "@/lib/rag/embed";
import { upsertGithubUser } from "@/lib/workspace";

export const embedder = new HashEmbedder();

export function resetDbBetweenTests() {
  beforeEach(async () => {
    await withSystem((tx) => tx.query("truncate users, rate_events, sample_documents cascade"));
  });
  afterAll(async () => {
    await closePool();
  });
}

let nextGithubId = 1000;
export async function makeUser(login: string): Promise<string> {
  return withSystem((tx) => upsertGithubUser(tx, nextGithubId++, login));
}

export async function upload(userId: string, name: string, text: string) {
  return withUser(userId, (tx) => ingestDocument(tx, embedder, { name, bytes: new TextEncoder().encode(text) }));
}
