"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function ContractAccept({ titleId, version }: { titleId: string; version: number }) {
  const router = useRouter();
  const [ok, setOk] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  async function go() {
    setBusy(true); setErr("");
    const r = await fetch("/api/contract/accept", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ titleId, version, agree: true, method: "PAGINA" }) });
    const d = await r.json().catch(() => ({})); setBusy(false);
    if (!r.ok) return setErr(d.error || "Não foi possível registrar o aceite");
    router.refresh();
  }
  return (
    <div className="no-print a-card grid gap-4 p-6">
      <label className="flex cursor-pointer items-start gap-3 text-sm"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-1 h-5 w-5 accent-[#2f7df0]" /><span>Li o contrato acima e concordo com todas as cláusulas.</span></label>
      {err && <p className="text-[13px]" style={{ color: "var(--bad)" }} role="alert">{err}</p>}
      <button onClick={go} disabled={!ok || busy} className="a-btn a-btn-primary h-11 justify-self-start px-7">{busy ? "Registrando…" : "Li e aceito"}</button>
    </div>
  );
}
