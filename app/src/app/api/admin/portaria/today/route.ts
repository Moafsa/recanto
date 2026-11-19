import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";

export async function GET(req: Request) {
  if (!(await requireUser(["ADMIN", "STAFF", "GATE"]))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const day = new URL(req.url).searchParams.get("d");
  const date = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const start = new Date(`${date}T00:00:00-03:00`), end = new Date(start.getTime() + 86400000);
  const rows = await db.entry.findMany({ where: { at: { gte: start, lt: end } }, orderBy: { at: "desc" }, take: 400, include: { title: { select: { number: true, code: true } } } });
  const staff = await db.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.staffId).filter(Boolean) as string[])] } }, select: { id: true, name: true } });
  const sn = new Map(staff.map((s) => [s.id, s.name]));
  const ok = rows.filter((r) => r.result !== "DENIED");
  return NextResponse.json({
    date,
    counts: {
      socios: ok.filter((r) => r.kind === "MEMBER").length, dependentes: ok.filter((r) => r.kind === "DEPENDENT").length,
      visitantes: ok.filter((r) => r.kind === "VISITOR").reduce((s, r) => s + (r.adults ?? 0) + (r.children ?? 0), 0) + ok.filter((r) => r.kind === "GROUP").length, negados: rows.filter((r) => r.result === "DENIED").length,
    },
    rows: rows.map((r) => ({ id: r.id, at: r.at, kind: r.kind, name: r.personName, relation: r.relation, title: r.title?.code ?? (r.title ? String(r.title.number).padStart(3, "0") : null), result: r.result, reason: r.reason, method: r.method, by: r.staffId ? sn.get(r.staffId) ?? null : null, adults: r.adults, children: r.children })),
  });
}
