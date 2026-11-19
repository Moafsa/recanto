"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatCpf } from "@/lib/rules";

export type Profile = { name: string; email: string; cpf: string; birthDate: string; cep: string; street: string; streetNumber: string; complement: string; district: string; city: string; state: string; phone: string };
const field = "a-input";
const lab = "a-label";

/** "Meus dados": cadastro e endereço do titular (preenche rua, bairro e cidade pelo CEP). */
export default function ProfileForm({ initial, cpfLocked }: { initial: Profile; cpfLocked: boolean }) {
  const router = useRouter();
  const [f, setF] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false); const [cepBusy, setCepBusy] = useState(false);
  const set = (k: keyof Profile, v: string) => setF((x) => ({ ...x, [k]: v }));

  async function onCep(v: string) {
    const d = v.replace(/\D/g, "").slice(0, 8);
    set("cep", d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d);
    if (d.length !== 8) return;
    setCepBusy(true);
    try {
      const r = await fetch(`https://viacep.com.br/ws/${d}/json/`).then((x) => x.json());
      if (!r.erro) setF((x) => ({ ...x, street: r.logradouro || x.street, district: r.bairro || x.district, city: r.localidade || x.city, state: r.uf || x.state }));
    } catch { /* o CEP continua preenchido; o resto é manual */ }
    setCepBusy(false);
  }
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    const body: Record<string, string> = { name: f.name, email: f.email, birthDate: f.birthDate, cep: f.cep, street: f.street, streetNumber: f.streetNumber, complement: f.complement, district: f.district, city: f.city, state: f.state };
    if (!cpfLocked) body.cpf = f.cpf;
    const r = await fetch("/api/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({})); setBusy(false);
    setMsg(r.ok ? { ok: true, t: "Dados salvos." } : { ok: false, t: d.error || "Não foi possível salvar." });
    if (r.ok) router.refresh();
  }

  return (
    <form onSubmit={save} className="grid gap-4" aria-label="Meus dados">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><label className={lab} htmlFor="pf-name">Nome completo</label><input id="pf-name" className={field} value={f.name} onChange={(e) => set("name", e.target.value)} autoComplete="name" /></div>
        <div><label className={lab} htmlFor="pf-cpf">CPF{cpfLocked && " (não pode ser alterado)"}</label><input id="pf-cpf" className={`${field} ${cpfLocked ? "opacity-60" : ""}`} value={formatCpf(f.cpf)} onChange={(e) => set("cpf", e.target.value)} readOnly={cpfLocked} inputMode="numeric" /></div>
        <div><label className={lab} htmlFor="pf-bd">Data de nascimento</label><input id="pf-bd" type="date" className={field} value={f.birthDate} onChange={(e) => set("birthDate", e.target.value)} autoComplete="bday" /></div>
        <div><label className={lab} htmlFor="pf-ph">WhatsApp (do login)</label><input id="pf-ph" className={`${field} opacity-60`} value={f.phone} readOnly /></div>
        <div><label className={lab} htmlFor="pf-em">E-mail</label><input id="pf-em" type="email" className={field} value={f.email} onChange={(e) => set("email", e.target.value)} autoComplete="email" /></div>
      </div>
      <div className="grid gap-4 sm:grid-cols-6">
        <div className="sm:col-span-2"><label className={lab} htmlFor="pf-cep">CEP {cepBusy && <span style={{ color: "var(--brand-text)" }}>buscando…</span>}</label><input id="pf-cep" className={field} value={f.cep} onChange={(e) => onCep(e.target.value)} inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" /></div>
        <div className="sm:col-span-4"><label className={lab} htmlFor="pf-st">Rua</label><input id="pf-st" className={field} value={f.street} onChange={(e) => set("street", e.target.value)} autoComplete="address-line1" /></div>
        <div className="sm:col-span-1"><label className={lab} htmlFor="pf-nu">Número</label><input id="pf-nu" className={field} value={f.streetNumber} onChange={(e) => set("streetNumber", e.target.value)} /></div>
        <div className="sm:col-span-2"><label className={lab} htmlFor="pf-co">Complemento</label><input id="pf-co" className={field} value={f.complement} onChange={(e) => set("complement", e.target.value)} /></div>
        <div className="sm:col-span-3"><label className={lab} htmlFor="pf-di">Bairro</label><input id="pf-di" className={field} value={f.district} onChange={(e) => set("district", e.target.value)} /></div>
        <div className="sm:col-span-4"><label className={lab} htmlFor="pf-ci">Cidade</label><input id="pf-ci" className={field} value={f.city} onChange={(e) => set("city", e.target.value)} /></div>
        <div className="sm:col-span-2"><label className={lab} htmlFor="pf-uf">UF</label><input id="pf-uf" className={field} value={f.state} maxLength={2} onChange={(e) => set("state", e.target.value.toUpperCase())} /></div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={busy} className="a-btn a-btn-primary">{busy ? "Salvando…" : "Salvar meus dados"}</button>
        {msg && <span role="status" className="text-[13px]" style={{ color: msg.ok ? "var(--ok)" : "var(--bad)" }}>{msg.t}</span>}
      </div>
    </form>
  );
}
