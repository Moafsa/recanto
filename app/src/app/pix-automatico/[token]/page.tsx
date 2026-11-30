import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import QRCode from "qrcode";
import { db } from "@/lib/db";
import { brl } from "@/lib/park";
import { AutoRefresh, CopyCode } from "./copy";

export const metadata: Metadata = { title: "PIX Automático · Recanto da Lagoa", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

// Página pública (link com código aleatório): entrada + autorização do PIX Automático.
export default async function PixAutomaticoPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const a = /^[\w-]{16,40}$/.test(token) ? await db.pixAuthorization.findUnique({ where: { token }, include: { title: { include: { payments: { orderBy: { number: "asc" } } } } } }) : null;
  const shell = (c: React.ReactNode) => (
    <div className="adm grid place-items-center px-4 py-8"><div className="a-card w-full max-w-md p-6 text-center">
      <Image src="/brand/icone.png" alt="Recanto da Lagoa" width={48} height={48} className="mx-auto h-12 w-12 rounded-[12px]" />{c}</div></div>
  );
  if (!a) return shell(<><h1 className="mt-4 text-xl font-extrabold">Link inválido</h1><p className="a-muted mt-2 text-[14px]">Confira o link ou fale com o parque.</p></>);
  const entry = a.title.payments.find((p) => p.kind === "ENTRY");
  const entryPaid = entry?.status === "RECEIVED";
  const head = <h1 className="mt-4 text-xl font-extrabold">Título de Sócio {a.title.code ?? a.title.number}</h1>;
  if (a.title.status === "CANCELLED") return shell(<>{head}<p className="a-muted mt-3 text-[14px]">Este título foi cancelado.</p></>);
  if (a.status === "ACTIVE" || a.status === "FINISHED") return shell(<>{head}<p className="mt-4 text-[17px] font-extrabold" style={{ color: "var(--ok)" }}>{a.status === "FINISHED" ? "Todas as parcelas foram pagas." : "PIX Automático ativo!"}</p><p className="a-muted mt-2 text-[14px]">Entrada recebida.{a.status === "ACTIVE" ? ` O seu banco vai debitar ${a.title.installments} parcela(s) de ${brl(a.installmentCents)} nas datas de vencimento.` : ""}</p><Link href="/painel" className="a-btn mt-4 justify-center">Ir para a Área do Sócio</Link></>);
  if (a.fallbackAt || !["CREATED"].includes(a.status)) {
    const link = !entryPaid && entry?.invoiceUrl && !entry.invoiceUrl.includes("/pix-automatico/") ? entry.invoiceUrl : null;
    return shell(<>{head}<p className="mt-4 text-[15px] font-bold" style={{ color: "var(--warn)" }}>O PIX Automático não foi ativado.</p><p className="a-muted mt-2 text-[14px]">{entryPaid ? "Sua entrada foi recebida. As parcelas serão pagas por PIX comum: os links ficam na Área do Sócio." : link ? "Pague a entrada pelo PIX comum no botão abaixo. As parcelas também serão por PIX comum." : "Estamos preparando a cobrança por PIX comum. Atualize em alguns minutos."}</p>{link && <a href={link} className="a-btn a-btn-primary mt-4 h-12 justify-center">Pagar entrada por PIX</a>}<Link href="/painel" className="a-btn mt-3 justify-center">Ir para a Área do Sócio</Link>{!entryPaid && !link && <AutoRefresh />}</>);
  }
  if (entryPaid) return shell(<>{head}<p className="mt-4 text-[16px] font-extrabold">Entrada recebida. Falta o seu banco confirmar a autorização.</p><p className="a-muted mt-2 text-[14px]">Se não confirmar, as parcelas passam a ser por PIX comum. Você não precisa pagar a entrada de novo.</p><AutoRefresh /></>);
  const expired = a.qrExpiresAt < new Date();
  const svg = expired ? "" : await QRCode.toString(a.payload, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  return shell(<>
    {head}
    <p className="a-muted mt-2 text-[14px]">Entrada de <b>{brl(a.entryCents)}</b> agora. Depois, {a.title.installments} parcelas de <b>{brl(a.installmentCents)}</b> debitadas automaticamente.</p>
    {expired ? <p className="mt-4 text-[14px] font-bold" style={{ color: "var(--warn)" }}>Este QR Code venceu. Estamos gerando a cobrança por PIX comum: volte em alguns minutos.</p> : <>
      <div className="mx-auto mt-4 w-64 max-w-full rounded-2xl bg-white p-3" dangerouslySetInnerHTML={{ __html: svg }} aria-label="QR Code do PIX Automático" />
      <CopyCode code={a.payload} />
      <ol className="a-muted mt-4 grid gap-1 text-left text-[13px]"><li>1. Pague com o app do seu banco (QR Code ou copia e cola).</li><li>2. <b>Autorize o PIX Automático</b> quando o banco pedir.</li><li>3. Pronto: não precisa pagar parcela por parcela.</li></ol>
      <p className="a-faint mt-3 text-xs">QR válido por 24 horas. Você pode cancelar a autorização pelo app do banco.</p></>}
    <AutoRefresh />
  </>);
}
