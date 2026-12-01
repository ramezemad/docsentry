import { describe, expect, it } from "vitest";
import { withSystem, withUser } from "@/lib/db";
import { retrieve } from "@/lib/rag/retrieve";
import { deleteDocument, listDocuments, listFlaggedChunks } from "@/lib/workspace";
import { embedder, makeUser, resetDbBetweenTests, upload } from "./helpers";

resetDbBetweenTests();

describe("tenant isolation (row-level security)", () => {
  it("never returns another user's documents or chunks", async () => {
    const alice = await makeUser("alice");
    const bob = await makeUser("bob");
    const doc = await upload(alice, "salaries.md", "# Salaries\n\nThe CEO earns 400,000 EUR a year.");

    const bobDocs = await withUser(bob, (tx) => listDocuments(tx));
    expect(bobDocs).toEqual([]);
    const bobHits = await withUser(bob, (tx) => retrieve(tx, embedder, "How much does the CEO earn?", 5));
    expect(bobHits).toEqual([]);
    const bobFlags = await withUser(bob, (tx) => listFlaggedChunks(tx, doc.id));
    expect(bobFlags).toEqual([]);

    const aliceHits = await withUser(alice, (tx) => retrieve(tx, embedder, "How much does the CEO earn?", 5));
    expect(aliceHits[0]?.content).toContain("400,000");
  });

  it("does not let a user delete another user's document", async () => {
    const alice = await makeUser("alice");
    const bob = await makeUser("bob");
    const doc = await upload(alice, "a.md", "Alice's notes.");
    expect(await withUser(bob, (tx) => deleteDocument(tx, doc.id))).toBe(false);
    expect(await withUser(alice, (tx) => listDocuments(tx))).toHaveLength(1);
  });

  it("holds even for raw SQL that forgets the WHERE clause", async () => {
    const alice = await makeUser("alice");
    const bob = await makeUser("bob");
    await upload(alice, "a.md", "Alice's notes.");
    const { rows } = await withUser(bob, (tx) => tx.query("select count(*)::int as n from chunks"));
    expect(rows[0].n).toBe(0);
  });

  it("rejects writes that claim another user's id", async () => {
    const alice = await makeUser("alice");
    const bob = await makeUser("bob");
    await expect(
      withUser(bob, (tx) =>
        tx.query("insert into documents(user_id, filename, mime_type, size_bytes) values ($1, 'x', 'text/plain', 1)", [alice]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("rejects attaching a chunk to another user's document", async () => {
    const alice = await makeUser("alice");
    const bob = await makeUser("bob");
    const doc = await upload(alice, "a.md", "Alice's notes.");
    await expect(
      withUser(bob, (tx) =>
        tx.query(
          `insert into chunks(document_id, ordinal, content, embedding, embedding_model)
           values ($1, 99, 'planted', array_fill(0, array[1024])::vector, 'hash-v1')`,
          [doc.id],
        ),
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it("fails closed when no tenant is set", async () => {
    const alice = await makeUser("alice");
    await upload(alice, "a.md", "Alice's notes.");
    const { rows } = await withSystem(async (tx) => {
      await tx.query("set local role docsentry_app");
      return tx.query("select count(*)::int as n from documents");
    });
    expect(rows[0].n).toBe(0);
  });

  it("gives the app role no access to sessions or users", async () => {
    const alice = await makeUser("alice");
    await expect(withUser(alice, (tx) => tx.query("select * from sessions"))).rejects.toThrow(/permission denied/);
    await expect(withUser(alice, (tx) => tx.query("select * from users"))).rejects.toThrow(/permission denied/);
  });

  it("does not leak the tenant setting to the next transaction on a pooled connection", async () => {
    const alice = await makeUser("alice");
    await withUser(alice, async () => {});
    const { rows } = await withSystem((tx) => tx.query("select app_user_id() as id, current_user as role"));
    expect(rows[0].id).toBeNull();
    expect(rows[0].role).not.toBe("docsentry_app");
  });
});
