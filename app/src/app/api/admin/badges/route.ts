import { NextResponse } from "next/server";
import { requireUser } from "@/lib/session";
import { badgeCounts } from "@/lib/crm";

export async function GET() {
  if (!(await requireUser(["ADMIN", "STAFF"]))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  return NextResponse.json(await badgeCounts());
}
