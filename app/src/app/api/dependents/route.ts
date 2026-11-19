import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { depInputError, onlyDigits } from "@/lib/rules";
import { depPhone } from "@/lib/actions";

// Sócio (ou admin) gerencia dependentes do próprio título.
const dep = z.object({
  titleId: z.string(),
  name: z.string().min(2),
  relation: z.enum(["SPOUSE", "CHILD", "FATHER", "MOTHER", "IN_LAW"]),
  birthDate: z.string(),
  cpf: z.string(),
  phone: z.string().optional(),
});

async function canEdit(userId: string, role: string, titleId: string) {
  const t = await db.title.findUnique({ where: { id: titleId } });
  return !!t && (role !== "MEMBER" || t.holderId === userId);
}

export async function POST(req: Request) {
  const u = await requireUser();
  if (!u) return NextResponse.json({ error: "Faça login" }, { status: 401 });
  const b = dep.safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Preencha nome, parentesco, data de nascimento e CPF" }, { status: 400 });
  const bad = depInputError(b.data);
  if (bad) return NextResponse.json({ error: bad }, { status: 400 });
  if (!(await canEdit(u.id, u.role, b.data.titleId))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const cpf = onlyDigits(b.data.cpf);
  const title = await db.title.findUnique({ where: { id: b.data.titleId }, include: { holder: true, dependents: true } });
  if (title?.holder.cpf === cpf || title?.dependents.some((d) => d.cpf === cpf))
    return NextResponse.json({ error: "Este CPF já está neste título" }, { status: 409 });
  const ph = await depPhone(b.data.phone);
  if (!ph.ok) return NextResponse.json({ error: ph.msg }, { status: 400 });
  const created = await db.dependent.create({
    data: { titleId: b.data.titleId, name: b.data.name.trim(), relation: b.data.relation, cpf, birthDate: new Date(b.data.birthDate), phone: ph.phone },
  });
  return NextResponse.json({ ok: true, id: created.id });
}

export async function DELETE(req: Request) {
  const u = await requireUser();
  if (!u) return NextResponse.json({ error: "Faça login" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  const d = id ? await db.dependent.findUnique({ where: { id } }) : null;
  if (!d || !(await canEdit(u.id, u.role, d.titleId))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  await db.dependent.delete({ where: { id: d.id } });
  return NextResponse.json({ ok: true });
}

// Define ou remove o WhatsApp de um dependente (com ele a Pérola o reconhece quando ele escrever).
export async function PATCH(req: Request) {
  const u = await requireUser();
  if (!u) return NextResponse.json({ error: "Faça login" }, { status: 401 });
  const b = z.object({ id: z.string(), phone: z.string() }).safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Dados inválidos" }, { status: 400 });
  const d = await db.dependent.findUnique({ where: { id: b.data.id } });
  if (!d || !(await canEdit(u.id, u.role, d.titleId))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const ph = await depPhone(b.data.phone, d.id);
  if (!ph.ok) return NextResponse.json({ error: ph.msg }, { status: 400 });
  await db.dependent.update({ where: { id: d.id }, data: { phone: ph.phone } });
  return NextResponse.json({ ok: true });
}
