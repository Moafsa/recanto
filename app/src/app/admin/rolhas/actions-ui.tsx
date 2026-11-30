"use client";
import { useRouter } from "next/navigation";
import { Printer } from "lucide-react";

export function PrintButton() { return <button className="a-btn" onClick={() => window.print()}><Printer size={14} /> Imprimir</button>; }

export function RemoveFee({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  return <button className="a-btn a-btn-sm" onClick={async () => {
    if (!window.confirm(`Apagar a taxa de rolha lançada para ${name}? Use só para corrigir lançamento errado.`)) return;
    const r = await fetch("/api/admin/portaria/corkage", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "remove", id }) });
    if (r.ok) router.refresh(); else window.alert((await r.json().catch(() => ({}))).error || "Erro");
  }}>Apagar</button>;
}
