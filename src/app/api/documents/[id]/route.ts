import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/db";
import { currentUser, jsonError, sameOrigin } from "@/lib/http";
import { deleteDocument } from "@/lib/workspace";

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return jsonError(403, "Cross-origin request rejected.");
  const user = await currentUser();
  if (!user) return jsonError(401, "Not signed in.");
  const id = z.string().uuid().safeParse((await ctx.params).id);
  if (!id.success) return jsonError(404, "Document not found.");
  // RLS makes another user's document invisible, so this returns 404 rather than 403
  // and doesn't reveal whether the id exists.
  const deleted = await withUser(user.id, (tx) => deleteDocument(tx, id.data));
  return deleted ? NextResponse.json({ ok: true }) : jsonError(404, "Document not found.");
}
