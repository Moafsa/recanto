"use client";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, LogOut } from "lucide-react";

/** Janela de aceite do contrato no primeiro acesso: só libera o botão depois de ler até o final. */
export default function ContractGate({ titleId, version, title, preview = false, children }: { titleId: string; version: number; title: string; preview?: boolean; children: React.ReactNode }) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const [atEnd, setAtEnd] = useState(false); const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [done, setDone] = useState(false); const [hidden, setHidden] = useState<boolean | null>(preview ? null : false);

  const check = () => { const el = box.current; if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 28) setAtEnd(true); };
  const flag = `cg-preview-${titleId}-${version}`;
  // Prévia do administrador: depois de fechada, não volta mais neste navegador.
  useEffect(() => { if (preview) { try { setHidden(localStorage.getItem(flag) === "1"); } catch { setHidden(false); } } }, [preview, flag]);
  useEffect(() => { if (hidden !== false) return; check(); document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = ""; }; }, [hidden]);

  async function accept() {
    setBusy(true); setErr("");
    const r = await fetch("/api/contract/accept", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ titleId, version, agree: true, scrolledToEnd: atEnd, method: "POPUP" }) });
    const d = await r.json().catch(() => ({})); setBusy(false);
    if (!r.ok) return setErr(d.error || "Não foi possível registrar o aceite");
    setDone(true);
  }
  const close = () => { document.body.style.overflow = ""; router.refresh(); };

  if (hidden !== false) return null;
  return (
    <div className="fixed inset-0 z-[110] grid place-items-center bg-black/75 p-3 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="cg-title">
      <div className="a-card flex max-h-[94dvh] w-full max-w-3xl flex-col overflow-hidden shadow-2xl">
        <header className="flex items-center gap-3 border-b px-5 py-4" style={{ borderColor: "var(--line)" }}>
          <Image src="/brand/icone.png" alt="" width={36} height={36} className="h-9 w-9 rounded-[10px]" />
          <div className="min-w-0 flex-1"><h2 id="cg-title" className="truncate text-[16px] font-extrabold">{done ? "Contrato aceito" : preview ? "PRÉVIA do pop-up de aceite (só o administrador vê)" : "Leia e aceite o contrato para continuar"}</h2><p className="a-muted text-[12.5px]">{done ? "Seu aceite foi registrado com data, hora e código de verificação." : title}</p></div>
        </header>
        {done ? (
          <div className="grid gap-4 px-6 py-8 text-center">
            <p className="text-[15px]">Obrigado! Uma cópia em PDF com o Termo de Aceite Eletrônico fica sempre disponível na sua Área do Sócio.</p>
            <div className="flex flex-wrap justify-center gap-2"><a href={`/api/contract/pdf?t=${titleId}`} className="a-btn"><Download size={16} />Baixar o contrato em PDF</a><button onClick={close} className="a-btn a-btn-primary">Continuar para a Área do Sócio</button></div>
          </div>
        ) : (
          <>
            <div ref={box} onScroll={check} className="scroll-thin min-h-0 flex-1 overflow-y-auto px-6 py-5" tabIndex={0} aria-label="Texto do contrato">{children}</div>
            <footer className="grid gap-3 border-t px-5 py-4" style={{ borderColor: "var(--line)", background: "var(--panel-2)" }}>
              {!atEnd && <p className="text-[12.5px] font-semibold" style={{ color: "var(--warn)" }} role="status">Role o texto até o final para liberar o aceite.</p>}
              <label className={`flex items-start gap-3 text-[13.5px] ${atEnd ? "cursor-pointer" : "opacity-50"}`}><input type="checkbox" disabled={!atEnd} checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 h-5 w-5 accent-[#2f7df0]" /><span>Li o contrato por inteiro, inclusive a Cláusula 17ª (proteção de dados, com o consentimento para os dados e a foto dos beneficiários menores de idade) e a Cláusula 20ª (aceite eletrônico), e concordo com todas as condições.</span></label>
              {err && <p className="text-[13px]" style={{ color: "var(--bad)" }} role="alert">{err}</p>}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-2"><a href={`/api/contract/pdf?t=${titleId}`} className="a-btn a-btn-sm"><Download size={14} />PDF</a>
                  <button onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); window.location.href = "/"; }} className="a-btn a-btn-sm a-btn-ghost"><LogOut size={14} />Sair sem aceitar</button></div>
                {preview ? <button onClick={() => { try { localStorage.setItem(flag, "1"); } catch { /* sem armazenamento: fecha só desta vez */ } setHidden(true); document.body.style.overflow = ""; }} className="a-btn a-btn-primary h-11 px-7 text-[15px]">Fechar prévia (o aceite é do titular)</button> : <button onClick={accept} disabled={!atEnd || !agree || busy} className="a-btn a-btn-primary h-11 px-7 text-[15px]">{busy ? "Registrando…" : "Li e aceito"}</button>}
              </div>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
