import { Banknote } from "lucide-react";
import { requirePage } from "@/lib/session";
import { brl } from "@/lib/park";
import { cashReport } from "@/lib/cash";
import { brtDate } from "@/lib/time";
import { Empty, PageHeader } from "../ui";
import { PrintButton } from "../rolhas/actions-ui";

export const dynamic = "force-dynamic";

export default async function Caixa({ searchParams }: { searchParams: Promise<{ d?: string }> }) {
  await requirePage(["ADMIN", "STAFF"]);
  const q = (await searchParams).d;
  const r = await cashReport(q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : brtDate());
  return (
    <>
      <PageHeader title="Caixa do dia" sub={`Dia ${r.date.split("-").reverse().join("/")}: o que foi lançado como recebido no parque (ingressos, diferença da piscina, rolha e grupos no balcão). Links pagos pelo Asaas não entram aqui.`}
        actions={<div className="flex flex-wrap gap-2 print:hidden"><form action="/admin/caixa" className="flex gap-2"><input type="date" name="d" defaultValue={r.date} className="a-input w-40" aria-label="Dia" /><button className="a-btn">Ver dia</button></form><PrintButton /></div>} />
      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <div className="a-card p-5"><div className="a-h">Total do dia</div><div className="num mt-2 text-[28px] font-extrabold leading-none">{brl(r.totalCents)}</div><div className="a-faint mt-1.5 text-xs">{r.rows.length} lançamento(s)</div></div>
        {([["Por forma de pagamento", r.byMethod], ["Por quem registrou", r.byPerson]] as const).map(([t, l]) => <div key={t} className="a-card p-5"><div className="a-h mb-2">{t}</div>{l.length === 0 ? <p className="a-faint text-xs">—</p> : <ul className="grid gap-1 text-[13px]">{l.map(([k, v]) => <li key={k} className="flex justify-between gap-3"><span>{k}</span><b className="num">{brl(v)}</b></li>)}</ul>}</div>)}
      </div>
      <div className="a-card overflow-hidden">
        {r.rows.length === 0 ? <Empty icon={<Banknote size={20} />} title="Nada recebido no parque neste dia" hint="Os lançamentos da portaria aparecem aqui." /> : (
          <div className="overflow-x-auto"><table className="w-full text-[13px]"><thead><tr className="a-faint text-left text-xs"><th className="p-3">Hora</th><th className="p-3">Origem</th><th className="p-3">Quem pagou</th><th className="p-3">Forma</th><th className="p-3">Registrado por</th><th className="p-3 text-right">Valor</th></tr></thead>
            <tbody>{r.rows.map((x, i) => (<tr key={i} className="border-t" style={{ borderColor: "var(--line)" }}><td className="num p-3">{x.at.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}</td><td className="p-3">{x.source}</td><td className="p-3 font-semibold">{x.who}</td><td className="p-3">{x.method}</td><td className="p-3">{x.by}</td><td className="num p-3 text-right font-bold">{brl(x.cents)}</td></tr>))}</tbody></table></div>)}
      </div>
    </>
  );
}
