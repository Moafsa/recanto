import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getImpersonator, getSessionUser } from "@/lib/session";
import { brl, PARK } from "@/lib/park";
import ChatWidget from "@/components/ChatWidget";
import DependentsEditor from "@/components/DependentsEditor";
import ProfileForm from "@/components/ProfileForm";
import RenewBox from "@/components/RenewBox";
import PayButton from "@/components/PayButton";
import ImpersonationBar from "@/components/ImpersonationBar";
import PainelBar from "@/components/PainelBar";
import Carteirinhas from "@/components/Carteirinhas";
import Collapse from "@/components/Collapse";
import ContractGate from "@/components/ContractGate";
import ContractText from "@/components/ContractText";
import { Chip } from "../admin/ui";
import { activeTemplate, missingForContract, renderContract } from "@/lib/contract";
import { validity } from "@/lib/renewal";
import { cardGross, renewalPriceCents } from "@/lib/asaas";
import { fmtBrt } from "@/lib/time";
import { aiEnabled } from "@/lib/config";
import { ChevronDown } from "lucide-react";
import { addMonths } from "@/lib/titles";

const tone = (s: string) => (s === "ACTIVE" || s === "RECEIVED" ? "ok" : s === "PENDING" ? "warn" : s === "OVERDUE" || s === "EXPIRED" ? "bad" : undefined) as "ok" | "warn" | "bad" | undefined;
const LABEL: Record<string, string> = { PENDING: "Aguardando pagamento", ACTIVE: "Ativo", OVERDUE: "Em atraso", EXPIRED: "Vencido", CANCELLED: "Cancelado", RECEIVED: "Pago", REFUNDED: "Estornado" };
const H = ({ children }: { children: React.ReactNode }) => <h3 className="a-h mb-3 mt-8 uppercase tracking-wider">{children}</h3>;

export const dynamic = "force-dynamic";

type Pay = { id: string; kind: string; number: number; valueCents: number; feeCents: number; status: string; dueDate: Date; paidAt: Date | null; invoiceUrl: string | null; titleId: string; billingType: string };

/** Cobranças agrupadas por temporada: a 1ª tem entrada + parcelas; cada renovação abre a temporada seguinte. */
function seasonsOf(t: { activatedAt: Date | null; payments: Pay[] }) {
  const base = t.payments.filter((p) => p.kind !== "RENEWAL");
  const renewals = t.payments.filter((p) => p.kind === "RENEWAL" && p.status !== "CANCELLED").sort((a, b) => a.number - b.number);
  const yr = (d: Date) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", year: "numeric" }).format(d);
  const season = (k: number) => {
    if (!t.activatedAt) return { title: k === 0 ? "Temporada 1" : `Temporada ${k + 1}`, sub: k === 0 ? "começa quando a entrada é paga" : "começa quando a renovação é paga" };
    const st = addMonths(t.activatedAt, 12 * k), en = addMonths(st, 12);
    return { title: `Temporada ${yr(st)}/${yr(en)}`, sub: `${fmtBrt(st)} a ${fmtBrt(en)}` };
  };
  const out = [{ key: "s1", ...season(0), rows: base }];
  renewals.forEach((r, i) => out.push({ key: r.id, ...season(i + 1), rows: [r] }));
  return out.reverse(); // mais recente primeiro
}

export default async function Painel() {
  const user = await getSessionUser();
  if (!user) redirect("/entrar");
  if (user.role === "GATE") redirect("/portaria");
  const impersonator = await getImpersonator();
  const titles = await db.title.findMany({
    where: { holderId: user.id, status: { not: "CANCELLED" } },
    include: { dependents: true, payments: { orderBy: { dueDate: "asc" } }, acceptances: { select: { version: true, acceptedAt: true } }, entries: { orderBy: { at: "desc" }, take: 40 } },
    orderBy: { number: "asc" },
  });
  const me = await db.user.findUnique({ where: { id: user.id } });
  const autoTitles = new Set((await db.pixAuthorization.findMany({ where: { titleId: { in: titles.map((t) => t.id) }, status: { in: ["CREATED", "ACTIVE"] }, fallbackAt: null }, select: { titleId: true } })).map((x) => x.titleId));
  const tpl = await activeTemplate();
  const price = await renewalPriceCents();
  const cardPrice = price ? (await cardGross(price)).grossCents : null;
  const missing = me ? missingForContract(me) : [];
  const profile = {
    name: me?.name ?? "", email: me?.email ?? "", cpf: me?.cpf ?? "", birthDate: me?.birthDate ? me.birthDate.toISOString().slice(0, 10) : "", phone: me?.phone ?? "",
    cep: me?.cep ?? "", street: me?.street ?? "", streetNumber: me?.streetNumber ?? "", complement: me?.complement ?? "", district: me?.district ?? "", city: me?.city ?? "", state: me?.state ?? "",
  };
  // Primeiro acesso: aparece o pop-up até o titular aceitar a versão vigente do contrato (não aparece para admin "vendo como sócio").
  const pending = me && missing.length === 0 ? titles.find((t) => t.status !== "CANCELLED" && !t.acceptances.some((a) => a.version === tpl.version)) : undefined;
  const pendingFull = pending ? await db.title.findUnique({ where: { id: pending.id }, include: { holder: true, dependents: true } }) : null;
  const entries = titles.flatMap((t) => t.entries.map((e) => ({ ...e, titleCode: t.code ?? String(t.number).padStart(3, "0") }))).sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 60);

  return (
    <div className="adm">
      {impersonator && <ImpersonationBar who={user.name || user.email || user.phone || "sócio"} />}
      {pending && pendingFull && (
        <ContractGate titleId={pending.id} version={tpl.version} title={tpl.title} preview={!!impersonator}>
          <ContractText text={renderContract(tpl.body, pendingFull.holder, pendingFull, new Date(), tpl.version)} />
        </ContractGate>
      )}
      <PainelBar name={user.name || user.email || user.phone || ""} admin={user.role !== "MEMBER"} />

      <main className="mx-auto grid w-full max-w-[1240px] gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_390px] lg:py-8">
        <div className="grid min-w-0 content-start gap-6">
          <h1 className="text-[24px] font-extrabold tracking-tight sm:text-[28px]">Olá, {(user.name || "sócio").split(" ")[0]}</h1>

          {titles.length === 0 && (
            <div className="a-card p-7">
              <h2 className="a-title text-[18px]">Você ainda não tem um título</h2>
              <p className="a-muted mt-2 text-[14px]">Garanta o título familiar na pré-temporada. O parque já está aberto; as piscinas abrem em {PARK.openingLabel}.</p>
              <Link href="/painel/titulo" className="a-btn a-btn-primary mt-5 h-11 px-6">Contratar título</Link>
            </div>
          )}

          {titles.map((t) => {
            const v = validity(t);
            const acc = t.acceptances.find((a) => a.version === tpl.version);
            const renewOpen = t.payments.some((p) => p.kind === "RENEWAL" && p.status !== "RECEIVED" && p.status !== "CANCELLED");
            return (
              <section key={t.id} className="a-card p-6 sm:p-7">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><div className="a-h uppercase tracking-wider">Título</div><div className="font-mono text-[40px] font-extrabold leading-none tracking-[0.12em]">{t.code ?? String(t.number).padStart(3, "0")}</div></div>
                  <Chip tone={tone(t.status)}>{LABEL[t.status] ?? t.status}</Chip>
                </div>

                {v.state !== "none" && (
                  <div className="a-card-flat mt-6 p-5" style={v.state === "expired" ? { borderColor: "rgb(242 100 92 / .45)" } : v.state === "soon" ? { borderColor: "rgb(242 172 64 / .45)" } : undefined}>
                    <div className="text-[14px] font-bold">{v.state === "expired" ? <span style={{ color: "var(--bad)" }}>Título vencido em {fmtBrt(v.until!)}</span> : <>Válido até {fmtBrt(v.until!)}{v.state === "soon" && <span className="ml-2" style={{ color: "var(--warn)" }}>({v.daysLeft === 0 ? "vence hoje" : `faltam ${v.daysLeft} dia${v.daysLeft === 1 ? "" : "s"}`})</span>}</>}</div>
                    <p className="a-muted mt-1 text-[12.5px]">{v.state === "expired" ? "O acesso seu e dos dependentes está suspenso até a renovação." : "A renovação é anual e mantém o acesso de toda a família."}</p>
                    {(v.state === "expired" || v.state === "soon" || renewOpen) && t.status !== "PENDING" && <RenewBox titleId={t.id} priceCents={price} cardCents={cardPrice} expired={v.state === "expired"} />}
                  </div>
                )}

                <H>Cobranças</H>
                <div className="grid gap-2.5">
                  {seasonsOf(t).map((g) => {
                    const live = g.rows.filter((p) => p.status !== "CANCELLED");
                    const paid = live.filter((p) => p.status === "RECEIVED").length, late = live.filter((p) => p.status === "OVERDUE").length, open = live.filter((p) => p.status === "PENDING" || p.status === "OVERDUE").length;
                    const total = live.reduce((x, p) => x + p.valueCents + p.feeCents, 0);
                    return (
                      <details key={g.key} className="group a-card-flat overflow-hidden">
                        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3.5 transition-colors hover:bg-[var(--raise)] [&::-webkit-details-marker]:hidden">
                          <span className="min-w-0"><span className="block text-[14px] font-bold">{g.title}</span><span className="a-faint block text-xs">{g.sub}</span></span>
                          <span className="flex flex-wrap items-center gap-2">
                            {late > 0 ? <Chip tone="bad">{late} vencida{late > 1 ? "s" : ""}</Chip> : open > 0 ? <Chip tone="warn">{open} em aberto</Chip> : live.length > 0 ? <Chip tone="ok">Quitada</Chip> : null}
                            <span className="a-muted text-xs">{paid}/{live.length} pagas · <b className="num" style={{ color: "var(--text)" }}>{brl(total)}</b></span>
                            <ChevronDown size={17} className="a-muted transition-transform group-open:rotate-180" aria-hidden />
                          </span>
                        </summary>
                        <ul className="border-t" style={{ borderColor: "var(--line)" }}>
                          {g.rows.map((p) => (
                            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 last:border-b-0" style={{ borderColor: "var(--line)" }}>
                              <div><div className="text-[14px] font-semibold">{p.kind === "ENTRY" ? "Entrada" : p.kind === "RENEWAL" ? "Renovação anual" : `Parcela ${p.number} de ${t.installments}`}</div><div className="a-faint text-xs">vence {fmtBrt(p.dueDate)}{p.paidAt ? ` · paga em ${fmtBrt(p.paidAt)}` : ""}</div></div>
                              <div className="flex items-center gap-3">
                                <span className="num text-right text-[14px] font-bold">{brl(p.valueCents + p.feeCents)}{p.feeCents > 0 && <span className="a-faint block text-[10.5px] font-medium">inclui taxa do cartão</span>}</span>
                                <Chip tone={tone(p.status)}>{LABEL[p.status] ?? p.status}</Chip>
                                {p.invoiceUrl && p.status !== "RECEIVED" && p.status !== "CANCELLED" && <a href={p.invoiceUrl} target="_blank" rel="noopener noreferrer" className="a-btn a-btn-primary a-btn-sm">Pagar</a>}
                                {!p.invoiceUrl && (p.status === "PENDING" || p.status === "OVERDUE") && (autoTitles.has(p.titleId) && p.billingType === "PIX_AUTOMATICO" ? <span className="a-chip" title="O seu banco debita na data do vencimento">Débito automático</span> : <PayButton paymentId={p.id} />)}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </details>
                    );
                  })}
                </div>

                <div className="a-card-flat mt-6 flex flex-wrap items-center justify-between gap-3 p-5">
                  <div><div className="text-[14px] font-bold">Contrato do sócio</div><div className="a-muted text-[12.5px]">{acc ? `Aceito em ${fmtBrt(acc.acceptedAt, true)}` : t.acceptances.length ? "Nova versão aguardando seu aceite" : "Aguardando seu aceite"}</div></div>
                  <div className="flex flex-wrap gap-2">{acc && <a href={`/api/contract/pdf?t=${t.id}`} className="a-btn">Baixar PDF</a>}<Link href={`/painel/contrato?t=${t.id}`} className={acc ? "a-btn" : "a-btn a-btn-primary"}>{acc ? "Ver contrato e registro do aceite" : "Ler e aceitar"}</Link></div>
                </div>

                <H>Carteirinha digital</H>
                <p className="a-muted mb-3 text-[12.5px]">Mostre o QR na portaria (no celular ou impresso). Cada pessoa do título tem o seu, com foto. A foto pode ser trocada uma vez por temporada; para dependentes, gere um link e envie para a pessoa mandar a própria foto.</p>
                <Carteirinhas titleId={t.id} />

                <H>Dependentes</H>
                <DependentsEditor titleId={t.id} deps={t.dependents.map((d) => ({ id: d.id, name: d.name, relation: d.relation, birthDate: d.birthDate ? d.birthDate.toISOString() : null, cpf: d.cpf, phone: d.phone }))} />
              </section>
            );
          })}

          <Collapse id="dados" title="Meus dados" hint="Nome, CPF, nascimento e endereço do titular" badge={missing.length > 0 ? <Chip tone="warn">Falta: {missing.join(", ")}</Chip> : <Chip tone="ok">Completo</Chip>}>
            <ProfileForm initial={profile} cpfLocked={!!me?.cpf && titles.length > 0} />
          </Collapse>

          <Collapse title="Histórico de visitas" hint="Quando você e seus dependentes entraram no parque" badge={<Chip>{entries.length}</Chip>}>
            {entries.length === 0 ? <p className="a-muted text-[14px]">Nenhuma entrada registrada ainda. Ela aparece aqui quando o QR da carteirinha for lido na portaria.</p> : (
              <ul className="-my-2">{entries.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 border-b py-3 last:border-b-0" style={{ borderColor: "var(--line)" }}>
                  <div className="min-w-0"><div className="truncate text-[14px] font-semibold">{e.personName}</div><div className="a-faint text-xs">{e.relation}{titles.length > 1 ? ` · título ${e.titleCode}` : ""}</div></div>
                  <div className="flex shrink-0 items-center gap-3"><span className="a-muted text-[12.5px]">{fmtBrt(e.at, true)}</span><Chip tone={e.result === "DENIED" ? "bad" : "ok"}>{e.result === "DENIED" ? "Negada" : "Entrou"}</Chip></div>
                </li>))}</ul>
            )}
          </Collapse>
        </div>
        <aside className="lg:sticky lg:top-20 lg:self-start">{(await aiEnabled()) ? <ChatWidget embedded /> : <a href={`https://wa.me/${PARK.contact.phone}`} className="block rounded-3xl border border-white/15 p-6 text-center text-sm">Precisa de ajuda? Chame no WhatsApp {PARK.contact.display}.</a>}</aside>
      </main>
    </div>
  );
}
