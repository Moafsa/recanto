"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Check, Link2, Send } from "lucide-react";

const ini = (name: string) => name.split(/\s+/).map((w) => w.replace(/[^\p{L}]/gu, "")).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "#";

/** Foto da pessoa + trocar (uma vez por temporada) + link para o dependente enviar a própria foto. */
export default function PhotoUpload({ kind, id, name, version, size = 64, lockedMsg, shareable }: { kind: "USER" | "DEPENDENT"; id: string; name: string; version: number | null; size?: number; lockedMsg?: string | null; shareable?: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [v, setV] = useState(version);
  const [lock, setLock] = useState(lockedMsg ?? null);
  const [link, setLink] = useState<string | null>(null); const [until, setUntil] = useState<string | null>(null); const [copied, setCopied] = useState(false); const [lbusy, setLbusy] = useState(false);

  async function pick(file: File) {
    setErr(""); setBusy(true);
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      const side = Math.min(bmp.width, bmp.height), S = 480;
      const c = document.createElement("canvas"); c.width = S; c.height = S;
      c.getContext("2d")!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, S, S);
      let q = 0.85, url = c.toDataURL("image/jpeg", q);
      while (url.length > 480_000 && q > 0.4) { q -= 0.1; url = c.toDataURL("image/jpeg", q); }
      const r = await fetch("/api/photo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, id, dataUrl: url }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { if (r.status === 429) setLock(d.error); throw new Error(d.error || "Não foi possível enviar a foto"); }
      if (v) setLock("A foto já foi trocada nesta temporada. Nova troca só após a renovação do título.");
      setV(Date.now()); router.refresh();
    } catch (e) { setErr((e as Error).message || "Não foi possível usar esta foto"); }
    setBusy(false);
  }
  async function makeLink(rotate = false) {
    if (rotate && !window.confirm("Invalidar o link atual? Quem tiver o link antigo não conseguirá mais enviar a foto.")) return;
    setLbusy(true); setErr("");
    const r = await fetch("/api/photo/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dependentId: id, rotate }) });
    const d = await r.json().catch(() => ({})); setLbusy(false);
    if (!r.ok) return setErr(d.error || "Não foi possível gerar o link");
    setLink(d.url); setUntil(d.validUntil ?? null);
    try { await navigator.clipboard.writeText(d.url); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { /* o link aparece na caixa para copiar à mão */ }
  }

  return (
    <div className="flex min-w-0 items-start gap-3">
      <div className="shrink-0 overflow-hidden rounded-full" style={{ width: size, height: size, background: "var(--raise)" }}>
        {v ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={`/api/photo/${kind}/${id}?v=${v}`} alt={`Foto de ${name}`} className="h-full w-full object-cover" /> : <span className="a-faint grid h-full w-full place-items-center text-sm font-bold">{ini(name)}</span>}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[14px] font-bold">{name}</div>
        <input ref={input} type="file" accept="image/*" capture="user" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void pick(f); e.target.value = ""; }} />
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {lock ? <span className="a-chip" title={lock}>Foto já trocada nesta temporada</span> : (
            <button type="button" disabled={busy} onClick={() => input.current?.click()} className="a-btn a-btn-sm"><Camera size={13} />{busy ? "Enviando…" : v ? "Trocar foto" : "Adicionar foto"}</button>
          )}
          {shareable && <button type="button" disabled={lbusy} onClick={() => makeLink(false)} className="a-btn a-btn-sm a-btn-ghost" title="Gera um link para o dependente enviar a própria foto"><Link2 size={13} />{lbusy ? "Gerando…" : copied ? "Link copiado" : "Link para ele enviar"}</button>}
        </div>
        {link && (
          <div className="mt-2 grid gap-1.5">
            <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="a-input h-8 font-mono text-[11px]" aria-label="Link para o dependente enviar a foto" />
            <div className="flex flex-wrap items-center gap-2 text-[11px] a-faint"><span>{until ? `Vale até ${new Date(until).toLocaleDateString("pt-BR")} (fim da temporada).` : "Vale durante a temporada."}</span>
              <a className="a-btn a-btn-sm" target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`Oi! Envie sua foto para a carteirinha do Recanto da Lagoa por este link: ${link}`)}`}><Send size={12} />Enviar por WhatsApp</a>
              <button type="button" onClick={() => makeLink(true)} disabled={lbusy} className="a-btn a-btn-sm a-btn-ghost">Invalidar e gerar outro</button>
              {copied && <span className="inline-flex items-center gap-1" style={{ color: "var(--ok)" }}><Check size={12} />copiado</span>}</div>
          </div>
        )}
        {lock && <p className="a-faint mt-1 text-[11px] leading-snug">{lock}</p>}
        {err && !lock && <p className="mt-1 text-[11.5px]" style={{ color: "var(--bad)" }} role="alert">{err}</p>}
      </div>
    </div>
  );
}
