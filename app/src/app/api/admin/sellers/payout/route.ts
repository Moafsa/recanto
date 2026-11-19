import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/session";
import { payoutAll, payoutSeller, resolvePayout } from "@/lib/sellers";

// Repasse manual (botão "Pagar agora") e resolução de repasse sem resposta. Só ADMIN; cada clique é um PIX real.
const schema = z.union([
  z.object({ action: z.literal("pay"), sellerId: z.string().optional() }),
  z.object({ action: z.literal("resolve"), payoutId: z.string(), sent: z.boolean() }),
]);

export async function POST(req: Request) {
  if (!(await requireUser(["ADMIN"]))) return NextResponse.json({ error: "Só administrador" }, { status: 403 });
  const b = schema.safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Pedido inválido" }, { status: 400 });
  if (b.data.action === "resolve") return NextResponse.json({ ok: await resolvePayout(b.data.payoutId, b.data.sent) });
  if (b.data.sellerId) { const r = await payoutSeller(b.data.sellerId); return NextResponse.json({ ok: r.ok, messages: [r.message] }); }
  return NextResponse.json({ ok: true, messages: await payoutAll() });
}
