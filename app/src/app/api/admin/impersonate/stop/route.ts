import { NextResponse } from "next/server";
import { stopImpersonation } from "@/lib/session";

export async function POST() {
  const ok = await stopImpersonation();
  return NextResponse.json({ ok });
}
