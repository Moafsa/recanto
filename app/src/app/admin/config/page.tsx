import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { db, promoSlots } from "@/lib/db";
import { activeTemplate } from "@/lib/contract";
import { renewalPriceCents } from "@/lib/asaas";
import { ContractEditor, RenewalForm } from "./config-forms";
import GateAccess from "./gate-access";
import TicketForm from "./ticket-form";
import { getPrices } from "@/lib/tickets";
import { fmtBrt } from "@/lib/time";
import { SettingsForm } from "../forms";
import { PageHeader } from "../ui";

export const dynamic = "force-dynamic";

export default async function Config() {
  if (!(await requireUser(["ADMIN"]))) redirect("/admin");
  const slots = await promoSlots();
  const tpl = await activeTemplate();
  const accepted = await db.contractAcceptance.count({ where: { version: tpl.version } });
  const renewal = await renewalPriceCents();
  const accepts = await db.contractAcceptance.findMany({ orderBy: { acceptedAt: "desc" }, take: 30, include: { title: { select: { id: true, code: true, number: true } } } });
  return (
    <>
      <PageHeader title="Configurações" sub="Lote promocional, renovação anual, contrato do sócio e exportação de dados." />
      <div className="grid max-w-4xl gap-4">
        <SettingsForm promoLimit={slots.limit} used={slots.used} />
        <section className="a-card overflow-hidden">
          <div className="border-b px-6 py-4" style={{ borderColor: "var(--line)" }}><h3 className="a-title">Aceites do contrato</h3><p className="a-muted mt-1 text-[13px]">Últimos {accepts.length} aceites eletrônicos, com as provas (data, hora, IP, código de verificação) e o PDF de cada um.</p></div>
          {accepts.length === 0 ? <p className="a-muted px-6 py-8 text-center text-[13px]">Nenhum aceite ainda. O pop-up aparece quando o titular acessa a Área do Sócio pela primeira vez.</p> : (
            <div className="scroll-thin max-h-[420px] overflow-auto"><table className="w-full min-w-[820px]"><thead><tr>{["Titular", "Título", "Versão", "Data e hora", "IP", "Verificação", ""].map((h) => <th key={h} className="a-th">{h}</th>)}</tr></thead>
              <tbody>{accepts.map((a) => (
                <tr key={a.id} className="a-tr"><td className="a-td font-semibold">{a.signerName || "(removido)"}</td><td className="a-td font-mono text-[12.5px]">{a.title.code ?? String(a.title.number).padStart(3, "0")}</td><td className="a-td num">{a.version}</td><td className="a-td a-muted">{fmtBrt(a.acceptedAt, true)}</td><td className="a-td a-muted num">{a.ip ?? "-"}</td><td className="a-td font-mono text-[12px]" title={a.bodyHash ?? ""}>{a.bodyHash ? a.bodyHash.slice(0, 12) : "-"}</td><td className="a-td"><a className="a-btn a-btn-sm" href={`/api/contract/pdf?t=${a.title.id}&v=${a.version}`}>PDF</a></td></tr>
              ))}</tbody></table></div>
          )}
        </section>
        <TicketForm initial={await getPrices()} />
        <GateAccess />
        <RenewalForm cents={renewal} />
        <ContractEditor initial={{ version: tpl.version, title: tpl.title, body: tpl.body, provisional: tpl.provisional, accepted }} />
        <div className="a-card p-6">
          <h3 className="a-title">Exportar para planilha</h3>
          <p className="a-muted mb-4 mt-1 text-[13px]">Arquivos CSV que abrem no Excel ou Google Planilhas.</p>
          <div className="flex flex-wrap gap-2">{[["leads", "Leads"], ["titulos", "Sócios e títulos"], ["pagamentos", "Pagamentos"]].map(([k, l]) => <a key={k} href={`/api/admin/export?tipo=${k}`} className="a-btn">{l}</a>)}</div>
        </div>
      </div>
    </>
  );
}
