import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { parseToken, registerEntry, familyOf } from "@/lib/portaria";

// Registra a entrada de uma ou mais pessoas (família chegando junta). Negado só passa com liberação e motivo.
const schema = z.object({
  method: z.enum(["QR", "MANUAL"]).default("MANUAL"),
  entries: z.array(z.object({ token: z.string(), override: z.boolean().optional(), reason: z.string().max(300).optional(), deny: z.boolean().optional() })).min(1).max(30),
});

export async function POST(req: Request) {
  const me = await requireUser(["ADMIN", "STAFF", "GATE"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = schema.safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Dados inválidos" }, { status: 400 });
  const results: { token: string; ok: boolean; name?: string; error?: string }[] = [];
  for (const e of b.data.entries) {
    if (e.deny) {
      const p = parseToken(e.token);
      if (p?.kind === "G") {
        const m = await db.groupMember.findUnique({ where: { id: p.id }, include: { group: { select: { name: true } } } });
        if (m) await db.entry.create({ data: { kind: "GROUP", personName: m.name, relation: `Grupo ${m.group.name}`, result: "DENIED", reason: "Entrada negada pela portaria", method: b.data.method, staffId: me.id } });
        results.push({ token: e.token, ok: !!m, name: m?.name });
        continue;
      }
      const dep = p?.kind === "D" ? await db.dependent.findUnique({ where: { id: p.id }, select: { titleId: true } }) : null;
      const titleId = p?.kind === "T" ? p.id : dep?.titleId;
      const person = titleId ? (await familyOf(titleId)).find((x) => (p?.kind === "D" ? x.dependentId === p.id : x.kind === "MEMBER")) : null;
      if (person) await db.entry.create({ data: { kind: person.kind, titleId, dependentId: person.dependentId, personName: person.name, relation: person.relation, result: "DENIED", reason: person.reasons.join("; ").slice(0, 500) || e.reason || null, method: b.data.method, staffId: me.id } });
      results.push({ token: e.token, ok: !!person, name: person?.name });
      continue;
    }
    const r = await registerEntry({ token: e.token, override: e.override, reason: e.reason, method: b.data.method }, me.id);
    results.push(r.ok ? { token: e.token, ok: true, name: r.person.name } : { token: e.token, ok: false, error: r.error });
  }
  return NextResponse.json({ ok: results.every((r) => r.ok), results });
}
