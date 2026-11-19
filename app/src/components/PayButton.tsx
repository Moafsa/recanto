"use client";
import { useState } from "react";

/** Cobrança sem fatura ainda: o sócio escolhe como pagar e o link é gerado na hora. */
export default function PayButton({ paymentId }: { paymentId: string }) {
  const [open, setOpen] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  async function go(billingType: "PIX" | "BOLETO" | "CREDIT_CARD") {
    setBusy(true); setErr("");
    const r = await fetch("/api/payments/invoice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ paymentId, billingType }) });
    const d = await r.json().catch(() => ({})); setBusy(false);
    if (!r.ok) return setErr(d.error || "Não foi possível gerar a fatura");
    window.location.href = d.payUrl;
  }
  if (!open) return <button onClick={() => setOpen(true)} className="a-btn a-btn-primary a-btn-sm">Gerar fatura</button>;
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Como pagar">
      {([["PIX", "PIX"], ["BOLETO", "Boleto"], ["CREDIT_CARD", "Cartão"]] as const).map(([k, l]) => <button key={k} disabled={busy} onClick={() => go(k)} className="a-btn a-btn-sm" title={k === "CREDIT_CARD" ? "No cartão é somada a taxa da operadora" : undefined}>{busy ? "…" : l}</button>)}
      {err && <span className="basis-full text-[11.5px]" style={{ color: "var(--bad)" }} role="alert">{err}</span>}
    </div>
  );
}
