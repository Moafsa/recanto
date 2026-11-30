"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { brl } from "@/lib/park";

type Item = { id: string; label: string; amountCents: number; at: string };

/** Botão + janela "Marcar como pago por fora": escolhe os itens, a data e a observação. */
export function PayOutside({ sellerId, name, disabled }: { sellerId: string; name: string; disabled?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[] | null>(null);
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const [f, setF] = useState({ date: today, note: "" });
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setItems(null); setErr("");
    void fetch(`/api/admin/sellers/payout?sellerId=${sellerId}`).then((r) => r.json()).then((d) => { const l: Item[] = d.items ?? []; setItems(l); setSel(Object.fromEntries(l.map((x) => [x.id, true]))); }).catch(() => setItems([]));
  }, [open, sellerId]);
  const chosen = items?.filter((x) => sel[x.id]) ?? [];
  const total = chosen.reduce((s, x) => s + x.amountCents, 0);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr("");
    if (!window.confirm(`Confirma que ${brl(total)} já foram pagos a ${name} FORA do sistema? Nada será enviado.`)) return;
    setBusy(true);
    const r = await fetch("/api/admin/sellers/payout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "outside", sellerId, commissionIds: chosen.map((x) => x.id), totalCents: total, date: f.date, note: f.note }) });
    const d = await r.json().catch(() => ({})); setBusy(false);
    if (!r.ok) return setErr(d.error || "Erro");
    setOpen(false); setF({ date: today, note: "" }); router.refresh();
  }
  return (<>
    <button type="button" className="a-btn a-btn-sm" disabled={disabled} onClick={() => setOpen(true)}>Marcar como pago por fora</button>
    {open && (
      <div className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-black/60 p-4" onClick={() => setOpen(false)}>
        <form onSubmit={save} onClick={(e) => e.stopPropagation()} className="a-card my-8 grid w-full max-w-lg gap-3 p-5" role="dialog" aria-label={`Pago por fora: ${name}`}>
          <div className="a-title text-lg">Pago por fora: {name}</div>
          <p className="a-muted text-[12.5px]">Só registra: o sistema não envia dinheiro. Desmarque o que ainda não foi pago.</p>
          {items === null ? <div className="a-skel h-20" /> : items.length === 0 ? <p className="a-muted text-[13px]">Nada a pagar nesta conta.</p> : (
            <ul className="scroll-thin grid max-h-56 gap-1 overflow-y-auto">{items.map((x) => (
              <li key={x.id}><label className="a-card-flat flex items-center gap-2.5 px-3 py-2 text-[13px]"><input type="checkbox" className="h-4 w-4" checked={!!sel[x.id]} onChange={(e) => setSel({ ...sel, [x.id]: e.target.checked })} /><span className="min-w-0 flex-1 truncate">{x.label}<span className="a-faint block text-xs">{new Date(x.at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</span></span><b className="num">{brl(x.amountCents)}</b></label></li>))}</ul>)}
          <div className="flex items-baseline justify-between"><span className="a-h">Valor pago</span><b className="num text-[20px]">{brl(total)}</b></div>
          <label className="text-xs">Data do pagamento<input type="date" className="a-input mt-1 w-full" required max={today} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
          <label className="text-xs">Observação<input className="a-input mt-1 w-full" required minLength={4} maxLength={200} placeholder="Ex.: PIX pelo app do banco" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
          {err && <p role="alert" className="text-[13px]" style={{ color: "var(--bad)" }}>{err}</p>}
          <div className="flex justify-end gap-2"><button type="button" className="a-btn" onClick={() => setOpen(false)}>Cancelar</button><button className="a-btn a-btn-primary" disabled={busy || !chosen.length}>Registrar pagamento</button></div>
        </form>
      </div>)}
  </>);
}

export function UndoOutside({ payoutId }: { payoutId: string }) {
  const router = useRouter();
  return <button type="button" className="a-btn a-btn-sm" onClick={async () => { if (!window.confirm("Desfazer este registro? Os valores voltam para “a pagar” e podem ser enviados pelo repasse automático.")) return; const r = await fetch("/api/admin/sellers/payout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "undoOutside", payoutId }) }); if (!r.ok) window.alert((await r.json().catch(() => ({}))).error || "Erro"); router.refresh(); }}>Desfazer</button>;
}
