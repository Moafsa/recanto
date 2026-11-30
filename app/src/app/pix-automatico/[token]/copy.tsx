"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export function CopyCode({ code }: { code: string }) {
  const [ok, setOk] = useState(false);
  return (<>
    <textarea readOnly value={code} rows={3} className="a-input mt-3 w-full break-all text-xs" onFocus={(e) => e.currentTarget.select()} aria-label="Código PIX copia e cola" />
    <button className="a-btn a-btn-primary mt-2 h-12 w-full justify-center" onClick={() => { navigator.clipboard?.writeText(code); setOk(true); }}>{ok ? "Código copiado" : "Copiar código PIX"}</button>
  </>);
}

/** Atualiza a tela sozinha enquanto espera o pagamento e a confirmação do banco. */
export function AutoRefresh() {
  const router = useRouter();
  useEffect(() => { const t = setInterval(() => document.visibilityState === "visible" && router.refresh(), 10000); return () => clearInterval(t); }, [router]);
  return null;
}
