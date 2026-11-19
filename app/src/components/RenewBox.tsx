"use client";
import { useState } from "react";
import { brl } from "@/lib/park";

/** Renovação anual: escolhe a forma de pagamento e vai para a fatura. */
export default function RenewBox({ titleId, priceCents, cardCents, expired }: { titleId: string; priceCents: number | null; cardCents: number | null; expired: boolean }) {
  const [pay, setPay] = useState<"PIX" | "BOLETO" | "CREDIT_CARD">("PIX");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  if (!priceCents) return <p className="a-muted mt-3 text-[13px]">A renovação será liberada em breve. Qualquer dúvida, fale com o parque pelo WhatsApp.</p>;
  async function go() {
    setBusy(true); setErr("");
    const r = await fetch("/api/titles/renew", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ titleId, billingType: pay }) });
    const d = await r.json().catch(() => ({})); setBusy(false);
    if (!r.ok) return setErr(d.error || "Erro ao gerar a cobrança");
    window.location.href = d.payUrl;
  }
  const amount = pay === "CREDIT_CARD" && cardCents ? cardCents : priceCents;
  return (
    <div className="mt-4 grid gap-3">
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Forma de pagamento">
        {([["PIX", "PIX"], ["BOLETO", "Boleto"], ["CREDIT_CARD", "Cartão"]] as const).map(([k, l]) => (
          <button type="button" key={k} onClick={() => setPay(k)} aria-pressed={pay === k} className={`a-btn ${pay === k ? "a-btn-primary" : ""}`}>{l}</button>))}
      </div>
      {pay === "CREDIT_CARD" && <p className="text-[12.5px]" style={{ color: "var(--warn)" }}>No cartão é somada a taxa da operadora ({brl(amount - priceCents)}).</p>}
      {err && <p className="text-[13px]" style={{ color: "var(--bad)" }} role="alert">{err}</p>}
      <button onClick={go} disabled={busy} className="a-btn a-btn-primary h-11">{busy ? "Gerando fatura…" : `${expired ? "Renovar agora" : "Renovar por 12 meses"} · ${brl(amount)}`}</button>
    </div>
  );
}
