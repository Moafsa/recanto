import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/session";
import { db } from "@/lib/db";
import { activeSellers, reassignGroup } from "@/lib/reassign";
import { brtDate } from "@/lib/time";
import { cpfValid } from "@/lib/rules";
import { account, cancelLink, closeShort, createLink, openGroups, recordCounter, reopenGroup, reverseCounter } from "@/lib/group-pay";

// Conta do grupo (portaria e painel). Vendedor usa a Pérola. Estorno e encerramento: só ADMIN.
const ROLES = ["ADMIN", "STAFF", "GATE"];

export async function GET(req: Request) {
  if (!(await requireUser(ROLES))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ groups: await openGroups(brtDate()) });
  const a = await account(id);
  return a ? NextResponse.json({ ...a, sellers: await activeSellers() }) : NextResponse.json({ error: "Grupo não encontrado" }, { status: 404 });
}

const people = z.array(z.string()).max(300).optional(), payer = z.string().trim().min(2).max(80), cents = z.number().int().min(1).max(10_000_000);
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("counter"), groupId: z.string(), cents, method: z.enum(["DINHEIRO", "DEBITO", "CREDITO", "PIX_DIRETO"]), payerName: payer, memberIds: people }),
  z.object({ action: z.literal("link"), groupId: z.string(), cents, payerName: payer, cpfCnpj: z.string(), billing: z.enum(["PIX", "BOLETO", "CREDIT_CARD"]), memberIds: people }),
  z.object({ action: z.literal("cancelLink"), paymentId: z.string() }),
  z.object({ action: z.literal("reverse"), paymentId: z.string() }),
  z.object({ action: z.literal("close"), groupId: z.string(), reason: z.string().trim().min(4).max(200) }),
  z.object({ action: z.literal("reopen"), groupId: z.string() }),
  z.object({ action: z.literal("seller"), groupId: z.string(), sellerId: z.string().nullable() }),
]);

export async function POST(req: Request) {
  const me = await requireUser(ROLES);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = schema.safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Confira o valor e o nome de quem está pagando" }, { status: 400 });
  const d = b.data, who = { userId: me.id, name: me.name || me.role };
  if (["reverse", "close", "reopen"].includes(d.action) && me.role !== "ADMIN") return NextResponse.json({ error: "Só o administrador pode fazer isso" }, { status: 403 });
  if (d.action === "seller") {
    // portaria e funcionário só indicam o vendedor de grupo que ainda não tem; trocar é do administrador
    if (me.role !== "ADMIN") {
      const g = await db.group.findUnique({ where: { id: d.groupId }, select: { sellerId: true } });
      if (!d.sellerId || !g || g.sellerId) return NextResponse.json({ error: "Este grupo já tem vendedor: só o administrador muda" }, { status: 403 });
    }
    const m = await reassignGroup(d.groupId, d.sellerId, who);
    return NextResponse.json(m.ok ? m : { error: m.message }, { status: m.ok ? 200 : 400 });
  }
  let doc = "";
  if (d.action === "link") {
    doc = d.cpfCnpj.replace(/\D/g, "");
    if (!(doc.length === 14 || (doc.length === 11 && cpfValid(doc)))) return NextResponse.json({ error: "CPF/CNPJ de quem vai pagar é inválido" }, { status: 400 });
  }
  const r =
    d.action === "counter" ? await recordCounter(d, who) :
    d.action === "link" ? await createLink({ ...d, cpfCnpj: doc }, who) :
    d.action === "cancelLink" ? await cancelLink(d.paymentId, who) :
    d.action === "reverse" ? await reverseCounter(d.paymentId, who) :
    d.action === "close" ? await closeShort(d.groupId, d.reason, who) : await reopenGroup(d.groupId, who);
  return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.message }, { status: 400 });
}
