import { NextResponse } from "next/server";
import { requireUser } from "@/lib/session";
import { badgeCounts } from "@/lib/crm";

export async function GET() {
  const me = await requireUser(["ADMIN", "STAFF", "SELLER"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  return NextResponse.json(await badgeCounts(me));
}
