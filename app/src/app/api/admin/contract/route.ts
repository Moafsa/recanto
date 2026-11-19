import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { activeTemplate } from "@/lib/contract";
import { audit } from "@/lib/notices";

export async function GET() {
  if (!(await requireUser(["ADMIN"]))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const t = await activeTemplate();
  return NextResponse.json({ version: t.version, title: t.title, body: t.body, provisional: t.provisional, accepted: await db.contractAcceptance.count({ where: { version: t.version } }) });
}

// Publica uma NOVA versão (as anteriores e os aceites já feitos ficam preservados).
export async function POST(req: Request) {
  const me = await requireUser(["ADMIN"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = z.object({ title: z.string().trim().min(3).max(120), body: z.string().trim().min(200).max(60000) }).safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "O contrato precisa ter pelo menos 200 caracteres" }, { status: 400 });
  const cur = await activeTemplate();
  if (cur.body === b.data.body && cur.title === b.data.title) return NextResponse.json({ ok: true, version: cur.version, unchanged: true });
  const t = await db.contractTemplate.create({ data: { version: cur.version + 1, title: b.data.title, body: b.data.body, provisional: false, createdById: me.id } });
  await audit({ actorId: me.id, channel: "ADMIN", action: "CONTRATO_PUBLICADO", detail: `Versão ${t.version}` });
  return NextResponse.json({ ok: true, version: t.version });
}
