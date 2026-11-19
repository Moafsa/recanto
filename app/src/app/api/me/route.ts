import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { cpfValid, onlyDigits, birthValid } from "@/lib/rules";
import { audit } from "@/lib/notices";

// O próprio sócio atualiza seus dados cadastrais e o endereço. O telefone vem do login e não muda aqui.
const t = (max: number) => z.string().trim().max(max).optional();
const schema = z.object({
  name: z.string().trim().min(3).max(120).optional(), email: z.string().trim().email().optional().or(z.literal("")),
  cpf: z.string().optional(), birthDate: z.string().optional(),
  cep: t(9), street: t(120), streetNumber: t(12), complement: t(60), district: t(80), city: t(80), state: z.string().trim().length(2).optional().or(z.literal("")),
});

export async function PATCH(req: Request) {
  const me = await requireUser();
  if (!me) return NextResponse.json({ error: "Faça login" }, { status: 401 });
  const b = schema.safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Confira os campos (nome completo, e-mail e UF com 2 letras)" }, { status: 400 });
  const d = b.data;
  const cur = await db.user.findUnique({ where: { id: me.id } });
  const data: Record<string, unknown> = {};
  if (d.name !== undefined) data.name = d.name;
  if (d.email !== undefined) {
    const e = d.email.toLowerCase();
    if (e) { const other = await db.user.findUnique({ where: { email: e } }); if (other && other.id !== me.id) return NextResponse.json({ error: "Este e-mail já está em outro cadastro" }, { status: 409 }); }
    data.email = e || null;
  }
  if (d.cpf !== undefined) {
    const c = onlyDigits(d.cpf);
    if (c !== (cur?.cpf ?? "")) {
      if (cur?.cpf && cur.role === "MEMBER" && (await db.title.count({ where: { holderId: me.id, status: { not: "CANCELLED" } } }))) return NextResponse.json({ error: "O CPF do titular não pode ser alterado depois da contratação. Fale com o parque." }, { status: 400 });
      if (!cpfValid(c)) return NextResponse.json({ error: "CPF inválido" }, { status: 400 });
      const dup = await db.user.findFirst({ where: { cpf: c, id: { not: me.id } } });
      if (dup) return NextResponse.json({ error: "Este CPF já está em outro cadastro. Fale com o parque." }, { status: 409 });
      data.cpf = c;
    }
  }
  if (d.birthDate !== undefined) {
    if (d.birthDate && !birthValid(d.birthDate)) return NextResponse.json({ error: "Data de nascimento inválida" }, { status: 400 });
    data.birthDate = d.birthDate ? new Date(d.birthDate) : null;
  }
  if (d.cep !== undefined) data.cep = onlyDigits(d.cep) ? onlyDigits(d.cep).replace(/^(\d{5})(\d{3})$/, "$1-$2") : null;
  for (const k of ["street", "streetNumber", "complement", "district", "city"] as const) if (d[k] !== undefined) data[k] = d[k] || null;
  if (d.state !== undefined) data.state = d.state ? d.state.toUpperCase() : null;
  if (!Object.keys(data).length) return NextResponse.json({ ok: true });
  await db.user.update({ where: { id: me.id }, data });
  await audit({ actorId: me.id, channel: "PAINEL", action: "DADOS_ATUALIZADOS", detail: Object.keys(data).join(", ") });
  return NextResponse.json({ ok: true });
}
