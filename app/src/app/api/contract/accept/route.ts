import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getImpersonator, requireUser } from "@/lib/session";
import { activeTemplate, missingForContract, renderContract, sha256 } from "@/lib/contract";
import { audit } from "@/lib/notices";

// Aceite eletrônico do titular. Grava cópia integral do texto, hash SHA-256, data/hora, IP, navegador e a identificação do signatário.
export async function POST(req: Request) {
  const me = await requireUser();
  if (!me) return NextResponse.json({ error: "Faça login" }, { status: 401 });
  // Um administrador "vendo como sócio" NÃO pode aceitar em nome do titular.
  if (await getImpersonator()) return NextResponse.json({ error: "O aceite só pode ser feito pelo próprio titular, não por um administrador." }, { status: 403 });
  const b = z.object({ titleId: z.string(), version: z.number().int(), agree: z.literal(true), scrolledToEnd: z.boolean().optional(), method: z.enum(["POPUP", "PAGINA"]).optional() }).safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Marque que leu e concorda com o contrato" }, { status: 400 });
  const title = await db.title.findUnique({ where: { id: b.data.titleId }, include: { dependents: true, holder: true } });
  if (!title || title.holderId !== me.id || title.status === "CANCELLED") return NextResponse.json({ error: "Título não encontrado" }, { status: 404 });
  const tpl = await activeTemplate();
  if (tpl.version !== b.data.version) return NextResponse.json({ error: "O contrato foi atualizado. Recarregue a página e leia a nova versão." }, { status: 409 });
  const miss = missingForContract(title.holder);
  if (miss.length) return NextResponse.json({ error: `Complete antes de aceitar: ${miss.join(", ")}.` }, { status: 400 });
  if (await db.contractAcceptance.findFirst({ where: { titleId: title.id, version: tpl.version } })) return NextResponse.json({ ok: true, already: true });
  const at = new Date();
  const text = renderContract(tpl.body, title.holder, title, at, tpl.version);
  const ip = ((req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "").replace(/^::ffff:/i, "") || null;
  const h = title.holder;
  await db.contractAcceptance.create({
    data: {
      titleId: title.id, userId: me.id, version: tpl.version, bodySnapshot: text, bodyHash: sha256(text), acceptedAt: at, ip, userAgent: (req.headers.get("user-agent") || "").slice(0, 300),
      signerName: h.name, signerCpf: h.cpf, signerContact: [h.email, h.phone ? `WhatsApp ${h.phone}` : null].filter(Boolean).join(" / ") || null,
      scrolledToEnd: !!b.data.scrolledToEnd, method: b.data.method ?? "PAGINA",
    },
  });
  await audit({ actorId: me.id, channel: "PAINEL", action: "CONTRATO_ACEITO", detail: `Título ${title.code ?? title.number}, versão ${tpl.version}` });
  return NextResponse.json({ ok: true });
}
