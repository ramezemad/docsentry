import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/db";
import { currentUser, jsonError } from "@/lib/http";
import { listFlaggedChunks } from "@/lib/workspace";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return jsonError(401, "Not signed in.");
  const id = z.string().uuid().safeParse((await ctx.params).id);
  if (!id.success) return jsonError(404, "Document not found.");
  const chunks = await withUser(user.id, (tx) => listFlaggedChunks(tx, id.data));
  return NextResponse.json({ chunks });
}
