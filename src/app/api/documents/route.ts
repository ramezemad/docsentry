import { NextResponse } from "next/server";
import { LIMITS, scaledLimit } from "@/lib/config";
import { withSystem, withUser } from "@/lib/db";
import { currentUser, jsonError, rateLimited, sameOrigin } from "@/lib/http";
import { IngestError, ingestDocument } from "@/lib/ingest";
import { getEmbedder } from "@/lib/rag/embed";
import { consume } from "@/lib/security/rateLimit";
import { listDocuments } from "@/lib/workspace";

export const maxDuration = 60;

export async function GET() {
  const user = await currentUser();
  if (!user) return jsonError(401, "Not signed in.");
  const documents = await withUser(user.id, (tx) => listDocuments(tx));
  return NextResponse.json({ documents });
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "Cross-origin request rejected.");
  const user = await currentUser();
  if (!user) return jsonError(401, "Not signed in.");

  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > LIMITS.maxUploadBytes + 10_000) return jsonError(413, "File is larger than 1 MB.");

  const limit = await withSystem((tx) => consume(tx, `upload:${user.id}`, scaledLimit(LIMITS.uploadsPerDay[user.kind]), 86400));
  if (!limit.allowed) return rateLimited(limit.retryAfterSeconds, "uploads");

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return jsonError(400, "Attach a file in the 'file' field.");

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const document = await withUser(user.id, (tx) => ingestDocument(tx, getEmbedder(), { name: file.name, bytes }));
    return NextResponse.json({ document }, { status: 201 });
  } catch (err) {
    if (err instanceof IngestError) return jsonError(err.status, err.message);
    console.error("ingest failed", err);
    return jsonError(500, "Could not process this file.");
  }
}
