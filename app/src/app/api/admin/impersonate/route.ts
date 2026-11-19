import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, startImpersonation } from "@/lib/session";
import { audit } from "@/lib/notices";

// Só ADMIN. Abre o painel de um SÓCIO (nunca de outro admin/equipe) por até 4 h; tudo fica no registro de auditoria.
export async function POST(req: Request) {
  const me = await requireUser(["ADMIN"]);
  if (!me) return NextResponse.json({ error: "Só administradores podem usar este recurso" }, { status: 403 });
  const b = z.object({ userId: z.string() }).safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const target = await db.user.findUnique({ where: { id: b.data.userId } });
  if (!target || target.role !== "MEMBER") return NextResponse.json({ error: "Só é possível ver como sócio (não como equipe ou administrador)" }, { status: 400 });
  await startImpersonation(me.id, target.id);
  await audit({ actorId: me.id, channel: "ADMIN", action: "VER_COMO_SOCIO", detail: `${me.name || me.email} abriu o painel de ${target.name || target.email || target.phone}` });
  return NextResponse.json({ ok: true });
}
