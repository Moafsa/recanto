import { NextResponse } from "next/server";
import { requireUser } from "@/lib/session";
import { familyOf, lookupToken, searchTitles } from "@/lib/portaria";

// ?c=<credencial do QR> → família do título  |  ?q=<nome, CPF, telefone ou nº> → títulos  |  ?titleId= → família
export async function GET(req: Request) {
  if (!(await requireUser(["ADMIN", "STAFF", "GATE"]))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const u = new URL(req.url);
  const c = u.searchParams.get("c"), q = u.searchParams.get("q"), titleId = u.searchParams.get("titleId");
  if (c) { const r = await lookupToken(c); return r ? NextResponse.json(r) : NextResponse.json({ error: "Carteirinha inválida ou de uma pessoa que não está mais no título" }, { status: 404 }); }
  if (titleId) return NextResponse.json({ scannedId: null, family: await familyOf(titleId) });
  return NextResponse.json({ results: await searchTitles(q || "") });
}
