import { NextResponse } from "next/server";
import { currentUser, jsonError } from "@/lib/http";

export async function GET() {
  const user = await currentUser();
  if (!user) return jsonError(401, "Not signed in.");
  return NextResponse.json({ login: user.login, kind: user.kind });
}
