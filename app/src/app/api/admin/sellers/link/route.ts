import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { phoneVariants } from "@/lib/phone";

// Vincula (ou troca/remove) o vendedor de um cliente achado pelo telefone ou e-mail. Vale para o lead e para o usuário.
const schema = z.object({ q: z.string().trim().min(4).max(120), sellerId: z.string().nullable() });

export async function POST(req: Request) {
  const me = await requireUser(["ADMIN", "STAFF"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = schema.safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Informe o telefone ou e-mail do cliente" }, { status: 400 });
  const { q, sellerId } = b.data;
  if (sellerId && !(await db.seller.findFirst({ where: { id: sellerId, isPlatform: false } }))) return NextResponse.json({ error: "Vendedor não encontrado" }, { status: 404 });
  const digits = q.replace(/\D/g, "");
  const isMail = q.includes("@");
  const phones = !isMail && digits.length >= 8 ? phoneVariants(digits) : [];
  if (!isMail && !phones.length) return NextResponse.json({ error: "Telefone ou e-mail inválido" }, { status: 400 });
  const users = await db.user.findMany({ where: isMail ? { email: q.toLowerCase() } : { phone: { in: phones } }, select: { id: true, name: true } });
  const leads = await db.lead.findMany({ where: isMail ? { email: q } : { phone: { in: phones } }, select: { id: true, name: true } });
  if (!users.length && !leads.length) return NextResponse.json({ error: "Nenhum cliente com esse contato (cadastre o lead primeiro)" }, { status: 404 });
  await db.user.updateMany({ where: { id: { in: users.map((u) => u.id) } }, data: { sellerId } });
  await db.lead.updateMany({ where: { id: { in: leads.map((l) => l.id) } }, data: { sellerId } });
  return NextResponse.json({ ok: true, name: users[0]?.name || leads[0]?.name || q, users: users.length, leads: leads.length });
}
