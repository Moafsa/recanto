import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/session";
import { reassignPass } from "@/lib/reassign";

export async function POST(req: Request) {
  const me = await requireUser(["ADMIN"]);
  if (!me) return NextResponse.json({ error: "Só administrador" }, { status: 403 });
  const b = z.object({ id: z.string(), sellerId: z.string().nullable() }).safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Dados inválidos" }, { status: 400 });
  const r = await reassignPass(b.data.id, b.data.sellerId, { userId: me.id, name: me.name || "Administrador" });
  return NextResponse.json(r.ok ? r : { error: r.message }, { status: r.ok ? 200 : 400 });
}
