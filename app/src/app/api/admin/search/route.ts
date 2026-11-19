import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { phoneVariants } from "@/lib/phone";
import { leadWhere, chatWhere, taskWhere, isSeller } from "@/lib/seller-scope";

// Busca global (Ctrl+K): leads, sócios/títulos e conversas.
export async function GET(req: Request) {
  const me = await requireUser(["ADMIN", "STAFF", "SELLER"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const q = (new URL(req.url).searchParams.get("q") || "").trim();
  if (q.length < 2) return NextResponse.json({ leads: [], members: [], chats: [] });
  const digits = q.replace(/\D/g, "");
  const phones = digits.length >= 4 ? phoneVariants(digits) : [];
  const like = { contains: q, mode: "insensitive" as const };
  const codeQ = q.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const phoneLike = digits.length >= 4 ? [{ phone: { contains: digits } }] : [];
  const [leads, users, sessions] = await Promise.all([
    db.lead.findMany({ where: { AND: [leadWhere(me), { OR: [{ name: like }, { email: like }, ...phoneLike] }] }, orderBy: { updatedAt: "desc" }, take: 6, select: { id: true, name: true, phone: true, status: true } }),
    isSeller(me) ? Promise.resolve([] as { id: string; name: string | null; phone: string | null; titles: { code: string | null; number: number }[] }[]) : db.user.findMany({ where: { titles: { some: {} }, OR: [{ name: like }, { email: like }, { cpf: { contains: digits || "§" } }, ...phoneLike, ...(codeQ.length >= 3 ? [{ titles: { some: { code: { equals: codeQ, mode: "insensitive" as const } } } }] : [])] }, take: 6, select: { id: true, name: true, phone: true, titles: { select: { number: true, code: true, status: true }, take: 1 } } }),
    db.chatSession.findMany({ where: { AND: [chatWhere(me), { OR: [{ lead: { is: { name: like } } }, { user: { is: { name: like } } }, ...(phones.length ? [{ externalId: { in: phones } }, { externalId: { contains: digits } }] : [])] }] }, orderBy: { updatedAt: "desc" }, take: 5, select: { id: true, channel: true, externalId: true, lead: { select: { name: true } }, user: { select: { name: true } } } }),
  ]);
  return NextResponse.json({
    leads: leads.map((l) => ({ id: l.id, name: l.name || l.phone || "Sem nome", sub: l.phone || "", status: l.status })),
    members: users.map((u) => ({ id: u.id, name: u.name || u.phone || "Sem nome", sub: `Título ${u.titles[0]?.code ?? String(u.titles[0]?.number ?? 0).padStart(3, "0")}`, q: u.name || u.phone || "" })),
    chats: sessions.map((s) => ({ id: s.id, name: s.lead?.name || s.user?.name || s.externalId || "Visitante", sub: s.channel })),
  });
}
