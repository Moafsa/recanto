import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/session";
import { audit } from "@/lib/notices";
import { cpfValid } from "@/lib/rules";
import { PIX_TYPES } from "@/lib/sellers";
import { platformAccount, savePlatform, splitPercent, syncPlatformFees } from "@/lib/platform";

// Configuração da taxa da plataforma quando não há split. Só ADMIN (mexe com destino de dinheiro).
const schema = z.object({ enabled: z.boolean(), outside: z.boolean(), pixKey: z.string().trim().max(120), pixKeyType: z.enum(PIX_TYPES) });

export async function POST(req: Request) {
  const me = await requireUser(["ADMIN"]);
  if (!me) return NextResponse.json({ error: "Só administrador" }, { status: 403 });
  const b = schema.safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Confira a chave PIX" }, { status: 400 });
  const d = b.data;
  if (d.enabled && !(await splitPercent())) return NextResponse.json({ error: "Defina primeiro o percentual em Integrações → Asaas → Taxa da plataforma: percentual (%)" }, { status: 400 });
  if (d.pixKey && d.pixKeyType === "CPF" && !cpfValid(d.pixKey)) return NextResponse.json({ error: "CPF da chave PIX inválido" }, { status: 400 });
  const pixKey = d.pixKey ? (["CPF", "CNPJ", "PHONE"].includes(d.pixKeyType) ? d.pixKey.replace(/\D/g, "") : d.pixKey) : null;
  const before = await platformAccount();
  await savePlatform({ enabled: d.enabled, outside: d.outside, pixKey, pixKeyType: d.pixKeyType });
  await audit({ actorId: me.id, channel: "ADMIN", action: "PLATAFORMA_TAXA", detail: `${d.enabled ? "ligada" : "desligada"}, fora do Asaas: ${d.outside ? "sim" : "não"}${(before?.pixKey ?? null) !== pixKey ? " (chave PIX alterada)" : ""}` });
  await syncPlatformFees();
  return NextResponse.json({ ok: true });
}
