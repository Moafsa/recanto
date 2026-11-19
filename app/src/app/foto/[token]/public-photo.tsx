"use client";
import { useRef, useState } from "react";
import { Camera, CheckCircle2 } from "lucide-react";

export default function PublicPhoto({ token, name, hasPhoto, locked, nextAt }: { token: string; name: string; hasPhoto: boolean; locked: boolean; nextAt: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [v, setV] = useState<number | null>(hasPhoto ? 1 : null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [done, setDone] = useState(false); const [lock, setLock] = useState(locked);
  const initials = name.split(/\s+/).map((w) => w.replace(/[^\p{L}]/gu, "")).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "#";

  async function pick(file: File) {
    setErr(""); setBusy(true); setDone(false);
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      const side = Math.min(bmp.width, bmp.height), S = 480;
      const c = document.createElement("canvas"); c.width = S; c.height = S;
      c.getContext("2d")!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, S, S);
      let q = 0.85, url = c.toDataURL("image/jpeg", q);
      while (url.length > 480_000 && q > 0.4) { q -= 0.1; url = c.toDataURL("image/jpeg", q); }
      const r = await fetch("/api/photo/public", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, dataUrl: url }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Não foi possível enviar a foto");
      setV(Date.now()); setDone(true); if (hasPhoto || v) setLock(true);
    } catch (e) { setErr((e as Error).message || "Não foi possível usar esta foto"); }
    setBusy(false);
  }
  return (
    <div className="mt-6 grid justify-items-center gap-4">
      <div className="h-40 w-40 overflow-hidden rounded-full" style={{ background: "var(--raise)" }}>
        {v ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={`/api/photo/public/${token}?v=${v}`} alt={`Foto de ${name}`} className="h-full w-full object-cover" /> : <span className="a-faint grid h-full w-full place-items-center text-4xl font-bold">{initials}</span>}
      </div>
      <input ref={input} type="file" accept="image/*" capture="user" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void pick(f); e.target.value = ""; }} />
      {lock ? (
        <p className="a-muted text-[13px]" role="status">A foto já foi trocada nesta temporada{nextAt ? ` (nova troca após ${new Date(nextAt).toLocaleDateString("pt-BR")})` : ""}. Se precisar corrigir, fale com o parque.</p>
      ) : (
        <button onClick={() => input.current?.click()} disabled={busy} className="a-btn a-btn-primary h-12 px-6 text-[15px]"><Camera size={18} />{busy ? "Enviando…" : v ? "Trocar a foto" : "Tirar ou escolher uma foto"}</button>
      )}
      {!lock && v && <p className="a-faint text-xs">Atenção: depois de trocar, só será possível mudar de novo na próxima temporada.</p>}
      {done && <p className="inline-flex items-center gap-2 text-[14px] font-semibold" style={{ color: "var(--ok)" }} role="status"><CheckCircle2 size={17} />Foto enviada! Já aparece na sua carteirinha.</p>}
      {err && <p className="text-[13px]" style={{ color: "var(--bad)" }} role="alert">{err}</p>}
    </div>
  );
}
