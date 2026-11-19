import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/session";
import { createNotice, endNotice, audit } from "@/lib/notices";
import { parseBrt } from "@/lib/time";

// Só ADMIN. Datas em horário de Brasília (AAAA-MM-DD ou AAAA-MM-DDTHH:mm).
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), kind: z.enum(["PROMO", "REGRA", "AVISO"]), text: z.string().min(8).max(1000), startsAt: z.string().optional(), endsAt: z.string().optional() }),
  z.object({ action: z.literal("end"), id: z.string() }),
]);

export async function POST(req: Request) {
  const me = await requireUser(["ADMIN"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = schema.safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Dados inválidos (o aviso precisa de pelo menos 8 caracteres)" }, { status: 400 });
  if (b.data.action === "end") {
    await endNotice(b.data.id);
    await audit({ actorId: me.id, channel: "ADMIN", action: "AVISO_ENCERRADO", detail: b.data.id });
    return NextResponse.json({ ok: true });
  }
  const startsAt = b.data.startsAt ? parseBrt(b.data.startsAt) : null;
  const endsAt = b.data.endsAt ? parseBrt(b.data.endsAt, true) : null;
  if ((b.data.startsAt && !startsAt) || (b.data.endsAt && !endsAt)) return NextResponse.json({ error: "Data inválida" }, { status: 400 });
  if (endsAt && endsAt.getTime() <= Date.now()) return NextResponse.json({ error: "A data de fim já passou" }, { status: 400 });
  if (startsAt && endsAt && endsAt <= startsAt) return NextResponse.json({ error: "O fim precisa ser depois do início" }, { status: 400 });
  const n = await createNotice({ kind: b.data.kind, text: b.data.text, startsAt, endsAt, createdBy: me.id, channel: "ADMIN" });
  await audit({ actorId: me.id, channel: "ADMIN", action: "AVISO_CRIADO", detail: `${n.id}: ${b.data.text}` });
  return NextResponse.json({ ok: true, id: n.id });
}
