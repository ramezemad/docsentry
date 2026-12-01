import { NextResponse } from "next/server";
import { withSystem } from "@/lib/db";

export async function GET() {
  try {
    await withSystem((tx) => tx.query("select 1"));
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
