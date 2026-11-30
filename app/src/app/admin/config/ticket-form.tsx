"use client";
import { useState } from "react";
import type { TicketPrices } from "@/lib/ticket-prices";

type Key = Exclude<keyof TicketPrices, "split" | "corkage">;
const ROWS: { tier: "park" | "pool"; title: string }[] = [{ tier: "park", title: "Somente Parque" }, { tier: "pool", title: "Parque + Piscina" }];
const COLS = [["AdultPix", "Adulto PIX/cartão"], ["AdultCash", "Adulto dinheiro"], ["ChildPix", "Criança PIX/cartão"], ["ChildCash", "Criança dinheiro"]] as const;

export default function TicketForm({ initial }: { initial: TicketPrices }) {
  const [split, setSplit] = useState(initial.split);
  const [corkage, setCorkage] = useState((initial.corkage / 100).toFixed(2).replace(".", ","));
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(ROWS.flatMap((r) => COLS.map(([c]) => [r.tier + c, (initial[(r.tier + c) as Key] / 100).toFixed(2).replace(".", ",")]))));
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setMsg(null);
    const toCents = (s: string) => Math.round(Number(s.replace(/\./g, "").replace(",", ".")) * 100);
    const tickets = { split, corkage: toCents(corkage), ...Object.fromEntries(Object.entries(v).map(([k, s]) => [k, toCents(s)])) };
    const r = await fetch("/api/admin/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tickets }) });
    setMsg(r.ok ? { ok: true, t: split ? "Salvo. O site, a Pérola e a portaria já usam os dois ingressos." : "Salvo. Está à venda o ingresso único (com piscina)." } : { ok: false, t: "Não salvou: confira os valores (mínimo R$ 1,00)." });
  }
  return (
    <form onSubmit={save} className="a-card grid gap-4 p-6">
      <div><h3 className="a-title">Ingressos (diárias)</h3><p className="a-muted mt-1 text-[13px]">Valores por pessoa, por dia. Valem no site, na Pérola, na portaria e nos grupos novos. Quiosques são alugados à parte.</p></div>
      <label className="flex items-start gap-2.5 text-[13.5px]"><input type="checkbox" className="mt-0.5 h-5 w-5 accent-[#2f7df0]" checked={split} onChange={(e) => setSplit(e.target.checked)} /><span><b>Vender dois ingressos</b> (Somente Parque e Parque + Piscina)<span className="a-faint block text-xs">Desligado: um ingresso único, com piscina, pelos valores de &ldquo;Parque + Piscina&rdquo;. Confira os preços antes de ligar.</span></span></label>
      {ROWS.map((r) => (
        <fieldset key={r.tier} className="grid gap-2" disabled={r.tier === "park" && !split} style={{ opacity: r.tier === "park" && !split ? 0.55 : 1 }}>
          <legend className="a-h mb-1">{r.title}</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{COLS.map(([c, l]) => <label key={c} className="text-xs">{l} (R$)<input className="a-input mt-1 w-full" inputMode="decimal" required value={v[r.tier + c]} onChange={(e) => setV({ ...v, [r.tier + c]: e.target.value })} /></label>)}</div>
        </fieldset>
      ))}
      <label className="max-w-[220px] text-xs">Taxa de rolha, por família ou grupo (R$)<input className="a-input mt-1 w-full" inputMode="decimal" required value={corkage} onChange={(e) => setCorkage(e.target.value)} /></label>
      <div className="flex flex-wrap items-center gap-3"><button className="a-btn a-btn-primary">Salvar ingressos</button>{msg && <span role="status" className="text-[13px]" style={{ color: msg.ok ? "var(--ok)" : "var(--bad)" }}>{msg.t}</span>}</div>
    </form>
  );
}
