import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { PIX_TYPES, newSellerCode, setPayoutSettings } from "@/lib/sellers";
import { cpfValid } from "@/lib/rules";
import { normalizePhone } from "@/lib/phone";

// Cria/edita vendedor e ajusta o repasse automático. Só ADMIN (mexe com dinheiro).
const rule = z.object({ mode: z.enum(["PERCENT", "FIXED"]), value: z.number().int().min(0).max(100_000_00) });
const schema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2).max(80),
  phone: z.string().trim().max(20).optional().or(z.literal("")),
  email: z.string().trim().email().optional().or(z.literal("")),
  pixKey: z.string().trim().max(120).optional().or(z.literal("")),
  pixKeyType: z.enum(PIX_TYPES).optional().or(z.literal("")),
  active: z.boolean().default(true),
  canReceive: z.boolean().default(false),
  title: rule, daily: rule,
  notes: z.string().trim().max(300).optional().or(z.literal("")),
});

export async function POST(req: Request) {
  const me = await requireUser(["ADMIN"]);
  if (!me) return NextResponse.json({ error: "Só administrador" }, { status: 403 });
  const raw = await req.json().catch(() => ({}));
  if (raw?.settings) {
    const h = Number(raw.settings.hour);
    if (!Number.isInteger(h) || h < 0 || h > 23) return NextResponse.json({ error: "Hora inválida" }, { status: 400 });
    await setPayoutSettings(!!raw.settings.enabled, h);
    return NextResponse.json({ ok: true });
  }
  const b = schema.safeParse(raw);
  if (!b.success) return NextResponse.json({ error: "Confira nome, comissões e chave PIX" }, { status: 400 });
  const d = b.data;
  if (d.title.mode === "PERCENT" && d.title.value > 10000 || d.daily.mode === "PERCENT" && d.daily.value > 10000) return NextResponse.json({ error: "Percentual acima de 100%" }, { status: 400 });
  if (!!d.pixKey !== !!d.pixKeyType) return NextResponse.json({ error: "Informe a chave PIX e o tipo dela" }, { status: 400 });
  if (d.pixKeyType === "CPF" && !cpfValid(d.pixKey!)) return NextResponse.json({ error: "CPF da chave PIX inválido" }, { status: 400 });
  const pixKey = d.pixKey ? (d.pixKeyType === "CPF" || d.pixKeyType === "CNPJ" || d.pixKeyType === "PHONE" ? d.pixKey.replace(/\D/g, "") : d.pixKey) : null;
  const data = {
    name: d.name, phone: (d.phone ? normalizePhone(d.phone) : null) || d.phone?.replace(/\D/g, "") || null, email: d.email || null, pixKey, pixKeyType: d.pixKeyType || null,
    active: d.active, canReceive: d.canReceive, titleMode: d.title.mode, titleValue: d.title.value, dailyMode: d.daily.mode, dailyValue: d.daily.value, notes: d.notes || null,
  };
  if (d.id && (await db.seller.findFirst({ where: { id: d.id, isPlatform: true } }))) return NextResponse.json({ error: "A conta da plataforma é ajustada no quadro próprio" }, { status: 400 });
  if (d.id) {
    const keyChanged = await db.seller.findUnique({ where: { id: d.id }, select: { pixKey: true, canReceive: true } });
    await db.seller.update({ where: { id: d.id }, data });
    await db.auditLog.create({ data: { actorId: me.id, channel: "ADMIN", action: "SELLER_UPDATE", detail: `${d.name}${keyChanged?.pixKey !== pixKey ? " (chave PIX alterada)" : ""}${keyChanged?.canReceive !== d.canReceive ? ` (baixa de pagamento ${d.canReceive ? "LIBERADA" : "bloqueada"})` : ""}` } }).catch(() => {});
    return NextResponse.json({ ok: true });
  }
  let code = newSellerCode(d.name);
  while (await db.seller.findUnique({ where: { code } })) code = newSellerCode(d.name);
  const s = await db.seller.create({ data: { ...data, code } });
  return NextResponse.json({ ok: true, id: s.id, code });
}
