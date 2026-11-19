"use client";
import { useState } from "react";
import { Copy } from "lucide-react";

export default function CopyLink({ url }: { url: string }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="mt-3 flex flex-wrap gap-2"><input readOnly value={url} className="a-input min-w-0 flex-1 text-xs" onFocus={(e) => e.currentTarget.select()} aria-label="Link de indicação" />
      <button className="a-btn" onClick={() => { navigator.clipboard?.writeText(url); setOk(true); setTimeout(() => setOk(false), 2000); }}><Copy size={14} /> {ok ? "Copiado!" : "Copiar"}</button></div>
  );
}
