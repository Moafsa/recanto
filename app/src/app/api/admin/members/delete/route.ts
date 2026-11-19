import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { eraseHolder, previewErase } from "@/lib/erase";

// Só ADMIN. GET mostra o que acontecerá; POST executa, exigindo digitar o código do título.
async function holderOf(titleId: string) {
  const t = await db.title.findUnique({ where: { id: titleId }, select: { holderId: true, code: true, number: true } });
  return t ? { holderId: t.holderId, code: t.code ?? String(t.number).padStart(3, "0") } : null;
}

export async function GET(req: Request) {
  if (!(await requireUser(["ADMIN"]))) return NextResponse.json({ error: "Só administradores podem excluir titulares" }, { status: 403 });
  const id = new URL(req.url).searchParams.get("titleId");
  const h = id ? await holderOf(id) : null;
  const p = h ? await previewErase(h.holderId) : null;
  return p ? NextResponse.json({ ...p, code: h!.code }) : NextResponse.json({ error: "not found" }, { status: 404 });
}

export async function POST(req: Request) {
  const me = await requireUser(["ADMIN"]);
  if (!me) return NextResponse.json({ error: "Só administradores podem excluir titulares" }, { status: 403 });
  const b = z.object({ titleId: z.string(), confirm: z.string() }).safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Dados inválidos" }, { status: 400 });
  const h = await holderOf(b.data.titleId);
  if (!h) return NextResponse.json({ error: "Título não encontrado" }, { status: 404 });
  if (b.data.confirm.trim().toUpperCase() !== h.code.toUpperCase()) return NextResponse.json({ error: "O código digitado não confere com o do título." }, { status: 400 });
  const r = await eraseHolder(h.holderId, me.id);
  return r.ok ? NextResponse.json({ ok: true, mode: r.mode }) : NextResponse.json({ error: r.error }, { status: 409 });
}
