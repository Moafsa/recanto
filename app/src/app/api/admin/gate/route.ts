import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/session";
import { audit } from "@/lib/notices";
import { createGateUser, disableGateUser, issueLink, listGate } from "@/lib/gate";
import { db } from "@/lib/db";

// Só ADMIN. O link aparece uma única vez, na resposta de criar/gerar novo.
export async function GET() {
  if (!(await requireUser(["ADMIN"]))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  return NextResponse.json({ items: await listGate() });
}

export async function POST(req: Request) {
  const me = await requireUser(["ADMIN"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = z.discriminatedUnion("action", [
    z.object({ action: z.literal("create"), name: z.string().trim().min(2).max(80) }),
    z.object({ action: z.literal("reissue"), userId: z.string() }),
    z.object({ action: z.literal("disable"), userId: z.string() }),
  ]).safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Informe o nome do porteiro" }, { status: 400 });
  if (b.data.action === "create") {
    const r = await createGateUser(b.data.name, me.id);
    await audit({ actorId: me.id, channel: "ADMIN", action: "PORTEIRO_CRIADO", detail: b.data.name });
    return NextResponse.json({ ok: true, url: r.url, qr: r.qr, expiresAt: r.expiresAt });
  }
  const u = await db.user.findUnique({ where: { id: b.data.userId } });
  if (!u || (u.role !== "GATE" && u.role !== "DISABLED")) return NextResponse.json({ error: "Porteiro não encontrado" }, { status: 404 });
  if (b.data.action === "disable") { await disableGateUser(u.id); await audit({ actorId: me.id, channel: "ADMIN", action: "PORTEIRO_DESATIVADO", detail: u.name || u.id }); return NextResponse.json({ ok: true }); }
  await db.user.update({ where: { id: u.id }, data: { role: "GATE" } });
  const r = await issueLink(u.id, me.id);
  await audit({ actorId: me.id, channel: "ADMIN", action: "PORTEIRO_NOVO_LINK", detail: u.name || u.id });
  return NextResponse.json({ ok: true, url: r.url, qr: r.qr, expiresAt: r.expiresAt });
}
