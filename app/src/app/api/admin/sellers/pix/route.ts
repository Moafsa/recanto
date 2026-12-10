import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/session";
import { PIX_TYPES } from "@/lib/sellers";
import { resolveManualPix, sendManualPix } from "@/lib/manual-pix";

// PIX avulso (cada envio é um PIX real). Só ADMIN. O valor chega em centavos e a confirmação é feita na tela antes de chamar.
const schema = z.union([
  z.object({ action: z.literal("send"), amountCents: z.number().int().min(100), pixKey: z.string().min(3).max(100), pixKeyType: z.enum(PIX_TYPES), note: z.string().max(100).optional() }),
  z.object({ action: z.literal("resolve"), id: z.string(), sent: z.boolean() }),
]);

export async function POST(req: Request) {
  const me = await requireUser(["ADMIN"]);
  if (!me) return NextResponse.json({ error: "Só administrador" }, { status: 403 });
  const b = schema.safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Pedido inválido" }, { status: 400 });
  if (b.data.action === "resolve") return NextResponse.json({ ok: await resolveManualPix(b.data.id, b.data.sent) });
  const r = await sendManualPix(b.data, { userId: me.id, name: me.name || "Administrador" });
  return NextResponse.json({ ok: r.ok, message: r.message }, { status: r.ok ? 200 : 400 });
}
