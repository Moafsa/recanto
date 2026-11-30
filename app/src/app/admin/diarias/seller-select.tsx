"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function PassSeller({ id, current, family, sellers }: { id: string; current: string; family: string; sellers: { id: string; name: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function change(next: string) {
    const name = sellers.find((s) => s.id === next)?.name;
    if (!window.confirm(next ? `Passar a diária de ${family} para ${name}? A comissão ainda não paga vai junto.` : `Deixar a diária de ${family} sem vendedor? A comissão ainda não paga é cancelada.`)) return;
    setBusy(true);
    const r = await fetch("/api/admin/passes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, sellerId: next || null }) });
    setBusy(false);
    if (!r.ok) window.alert((await r.json().catch(() => ({}))).error || "Erro");
    router.refresh();
  }
  return <select className="a-input w-44" disabled={busy} value={current} onChange={(e) => change(e.target.value)} aria-label={`Vendedor da diária de ${family}`}><option value="">Sem vendedor</option>{sellers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}{current && !sellers.some((s) => s.id === current) && <option value={current}>Vendedor inativo</option>}</select>;
}
