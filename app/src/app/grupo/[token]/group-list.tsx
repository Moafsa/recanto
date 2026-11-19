"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";

type P = { id: string; name: string; tail: string | null; url: string };

export default function GroupList({ people }: { people: P[] }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<P | null>(null);
  const [svg, setSvg] = useState("");
  useEffect(() => { if (!sel) { setSvg(""); return; } QRCode.toString(sel.url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0b1220", light: "#ffffff" } }).then(setSvg).catch(() => setSvg("")); }, [sel]);
  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const shown = people.filter((p) => !q.trim() || norm(p.name).includes(norm(q.trim())));
  if (sel) return (
    <div className="mt-5 text-center">
      <div className="a-title text-lg">{sel.name}</div>
      <div className="mx-auto mt-3 w-64 max-w-full rounded-2xl bg-white p-3" dangerouslySetInnerHTML={{ __html: svg }} aria-label={`QR de entrada de ${sel.name}`} />
      <p className="a-muted mt-3 text-[13px]">Mostre este QR na portaria. Pode tirar um print para não perder.</p>
      <button className="a-btn mt-4" onClick={() => setSel(null)}>Não sou eu / voltar à lista</button>
    </div>
  );
  return (
    <div className="mt-5">
      <p className="a-muted mb-3 text-[13px]">Toque no <b>seu nome</b> para ver o QR de entrada.</p>
      <input className="a-input mb-3 w-full" placeholder="Buscar seu nome" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar seu nome" />
      <ul className="max-h-[55vh] overflow-y-auto" style={{ borderTop: "1px solid var(--line)" }}>
        {shown.map((p) => (<li key={p.id}><button className="flex w-full items-center justify-between gap-3 py-3 text-left text-[15px] font-semibold" style={{ borderBottom: "1px solid var(--line)" }} onClick={() => setSel(p)}><span>{p.name}</span>{p.tail && <span className="a-faint text-xs font-normal">•••• {p.tail}</span>}</button></li>))}
        {shown.length === 0 && <li className="a-muted py-4 text-center text-[13px]">Nenhum nome encontrado. Fale com quem organizou o grupo.</li>}
      </ul>
    </div>
  );
}
