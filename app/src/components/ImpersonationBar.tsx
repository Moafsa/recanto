"use client";
import { useState } from "react";

export default function ImpersonationBar({ who }: { who: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="sticky top-0 z-[95] flex flex-wrap items-center justify-center gap-3 px-4 py-2.5 text-sm font-semibold" style={{ background: "#f2ac40", color: "#1a1204" }} role="status">
      <span>Você está vendo o painel como <b>{who}</b>. Alterações aqui valem de verdade para este sócio.</span>
      <button disabled={busy} onClick={async () => { setBusy(true); await fetch("/api/admin/impersonate/stop", { method: "POST" }); window.location.href = "/admin/socios"; }}
        className="rounded-full px-4 py-1 text-xs font-extrabold" style={{ background: "#1a1204", color: "#fff" }}>{busy ? "Voltando…" : "Voltar ao admin"}</button>
    </div>
  );
}
