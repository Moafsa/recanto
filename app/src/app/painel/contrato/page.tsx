import Link from "next/link";
import { redirect } from "next/navigation";
import { Download } from "lucide-react";
import { db } from "@/lib/db";
import { getImpersonator, getSessionUser } from "@/lib/session";
import { activeTemplate, missingForContract, renderContract } from "@/lib/contract";
import ContractAccept from "@/components/ContractAccept";
import ContractText from "@/components/ContractText";
import PrintButton from "@/components/PrintButton";
import { Chip } from "@/app/admin/ui";
import { fmtBrt } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function Contrato({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/entrar?next=/painel");
  const id = (await searchParams).t;
  const title = await db.title.findFirst({ where: { holderId: user.id, status: { not: "CANCELLED" }, ...(id ? { id } : {}) }, include: { dependents: true, holder: true, acceptances: { orderBy: { acceptedAt: "desc" } } }, orderBy: { number: "asc" } });
  if (!title) redirect("/painel");
  const impersonating = !!(await getImpersonator());
  const tpl = await activeTemplate();
  const acc = title.acceptances.find((a) => a.version === tpl.version);
  const last = title.acceptances[0];
  const miss = missingForContract(title.holder);
  const code = title.code ?? String(title.number).padStart(3, "0");
  const text = acc ? acc.bodySnapshot : renderContract(tpl.body, title.holder, title, new Date(), tpl.version);

  return (
    <div className="adm px-4 py-8 print:bg-white print:text-black">
      <div className="mx-auto max-w-3xl">
        <Link href="/painel" className="no-print a-btn a-btn-ghost a-btn-sm">← Voltar à Área do sócio</Link>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
          <div><h1 className="text-[24px] font-extrabold tracking-tight print:text-black">{tpl.title}</h1><p className="a-muted mt-1 text-sm print:text-black">Título <b className="font-mono tracking-widest">{code}</b> · versão {acc ? acc.version : tpl.version}</p></div>
          <div className="no-print flex flex-wrap gap-2"><a href={`/api/contract/pdf?t=${title.id}&inline=1`} target="_blank" rel="noopener" className="a-btn">Abrir PDF</a><a href={`/api/contract/pdf?t=${title.id}`} className="a-btn a-btn-primary"><Download size={16} />{acc ? "Baixar PDF do contrato aceito" : "Baixar PDF (prévia)"}</a></div>
        </div>

        {!acc && last && <p className="no-print a-card mt-5 px-5 py-3 text-sm" style={{ borderColor: "rgb(242 172 64 / .4)", color: "var(--warn)" }} role="status">O parque publicou uma nova versão do contrato. Leia e aceite novamente. Seu aceite anterior (versão {last.version}, {fmtBrt(last.acceptedAt)}) continua registrado.</p>}
        {!acc && miss.length > 0 && <p className="no-print a-card mt-5 px-5 py-3 text-sm" style={{ borderColor: "rgb(242 100 92 / .4)", color: "var(--bad)" }} role="alert">Para aceitar, complete em <Link href="/painel" className="font-bold underline">Meus dados</Link>: {miss.join(", ")}.</p>}
        {!acc && impersonating && <p className="no-print a-card mt-5 px-5 py-3 text-sm" style={{ borderColor: "rgb(242 172 64 / .4)", color: "var(--warn)" }} role="status">Você está vendo como administrador. O aceite precisa ser feito pelo próprio titular.</p>}

        <article className="a-card mt-6 p-6 sm:p-8 print:border-0 print:bg-white print:p-0 print:text-black"><ContractText text={text} /></article>

        {acc && (
          <section className="a-card mt-6 p-6" aria-label="Registro do aceite">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h2 className="a-title">Registro do aceite eletrônico</h2><Chip tone="ok">Contrato aceito</Chip></div>
            <dl className="grid gap-x-8 gap-y-3 text-[13.5px] sm:grid-cols-2">
              {[["Signatário", acc.signerName], ["CPF", acc.signerCpf ? acc.signerCpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : null], ["Data e hora (Brasília)", fmtBrt(acc.acceptedAt, true)], ["Versão do contrato", String(acc.version)], ["Endereço IP", acc.ip ?? "não identificado"], ["Leitura até o final", acc.scrolledToEnd ? "Sim" : "Não registrada"], ["Forma do aceite", acc.method === "POPUP" ? "Janela de aceite (primeiro acesso)" : "Página do contrato"]].map(([k, v]) => <div key={k as string}><dt className="a-faint text-xs font-semibold">{k}</dt><dd className="font-semibold">{v || "-"}</dd></div>)}
              <div className="sm:col-span-2"><dt className="a-faint text-xs font-semibold">Navegador / dispositivo</dt><dd className="break-all text-[12.5px]">{acc.userAgent ?? "-"}</dd></div>
              <div className="sm:col-span-2"><dt className="a-faint text-xs font-semibold">Código de verificação (SHA-256 do texto aceito)</dt><dd className="break-all font-mono text-[12px]">{acc.bodyHash ?? "-"}</dd></div>
            </dl>
          </section>
        )}

        <div className="mt-6 grid gap-4">
          {!acc && miss.length === 0 && !impersonating && <ContractAccept titleId={title.id} version={tpl.version} />}
          <div className="no-print"><PrintButton /></div>
        </div>
      </div>
    </div>
  );
}
