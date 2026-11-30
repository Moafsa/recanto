import { Wine } from "lucide-react";
import { requirePage } from "@/lib/session";
import { brl } from "@/lib/park";
import { corkageReport } from "@/lib/extras";
import { brtDate } from "@/lib/time";
import { Chip, Empty, PageHeader } from "../ui";
import { PrintButton, RemoveFee } from "./actions-ui";

export const dynamic = "force-dynamic";
const SRC = { PORTARIA: "Portaria", GRUPO: "Grupo", AVULSA: "Fatura avulsa" } as const;
const HOW: Record<string, string> = { PIX: "PIX", DINHEIRO: "Dinheiro", CARTAO: "Cartão", CREDIT_CARD: "Cartão", BOLETO: "Boleto" };

export default async function Rolhas({ searchParams }: { searchParams: Promise<{ d?: string }> }) {
  const me = await requirePage(["ADMIN", "STAFF"]);
  const q = (await searchParams).d;
  const r = await corkageReport(q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : brtDate());
  const byPay = Object.entries(r.rows.filter((x) => x.paid).reduce<Record<string, number>>((m, x) => ((m[HOW[x.how] ?? x.how] = (m[HOW[x.how] ?? x.how] ?? 0) + x.cents), m), {}));
  return (
    <>
      <PageHeader title="Taxas de rolha" sub={`Dia ${r.date.split("-").reverse().join("/")}: recebidas na portaria e as incluídas em grupos e faturas avulsas desse dia.`}
        actions={<div className="flex flex-wrap gap-2 print:hidden"><form action="/admin/rolhas" className="flex gap-2"><input type="date" name="d" defaultValue={r.date} className="a-input w-40" aria-label="Dia" /><button className="a-btn">Ver dia</button></form><PrintButton /></div>} />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        {[["Quantidade", String(r.count), ""], ["Recebido", brl(r.receivedCents), byPay.map(([k, v]) => `${k} ${brl(v)}`).join(" · ")], ["A receber (fatura não paga)", brl(r.pendingCents), ""]].map(([l, v, n]) => (
          <div key={l} className="a-card p-5"><div className="a-h">{l}</div><div className="num mt-2 text-[24px] font-extrabold leading-none">{v}</div>{n && <div className="a-faint mt-1.5 text-xs">{n}</div>}</div>))}
      </div>
      <div className="a-card overflow-hidden">
        {r.rows.length === 0 ? <Empty icon={<Wine size={20} />} title="Nenhuma taxa de rolha neste dia" hint="Aparecem quando a portaria cobra, ou quando um grupo ou fatura avulsa inclui a rolha." /> : (
          <div className="overflow-x-auto"><table className="w-full text-[13px]"><thead><tr className="a-faint text-left text-xs"><th className="p-3">Hora</th><th className="p-3">Família / grupo</th><th className="p-3">Origem</th><th className="p-3">Pagamento</th><th className="p-3 text-right">Valor</th><th className="p-3">Situação</th><th className="p-3 print:hidden" /></tr></thead>
            <tbody>{r.rows.map((x) => (
              <tr key={x.source + x.id} className="border-t" style={{ borderColor: "var(--line)" }}>
                <td className="num p-3">{x.at.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</td><td className="p-3 font-semibold">{x.name}</td><td className="p-3">{SRC[x.source]}</td><td className="p-3">{HOW[x.how] ?? x.how}</td>
                <td className="num p-3 text-right font-bold">{brl(x.cents)}</td><td className="p-3"><Chip tone={x.paid ? "ok" : "warn"}>{x.paid ? "Recebida" : "A receber"}</Chip></td>
                <td className="p-3 text-right print:hidden">{me.role === "ADMIN" && x.source === "PORTARIA" && <RemoveFee id={x.id} name={x.name} />}</td></tr>))}</tbody></table></div>)}
      </div>
    </>
  );
}
