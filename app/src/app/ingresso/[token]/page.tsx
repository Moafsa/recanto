import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import QRCode from "qrcode";
import { db } from "@/lib/db";
import { parseToken } from "@/lib/portaria";
import { getSessionUser } from "@/lib/session";
import { passUrl } from "@/lib/tickets";
import { brtDate } from "@/lib/time";

export const metadata: Metadata = { title: "Seu ingresso · Recanto da Lagoa", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

// Ingresso da família (sem login): um QR só, com a lista de quem tem piscina.
export default async function IngressoPage({ params }: { params: Promise<{ token: string }> }) {
  const token = decodeURIComponent((await params).token);
  const t = parseToken(token);
  const pass = t?.kind === "P" ? await db.dayPass.findUnique({ where: { id: t.id }, include: { people: { orderBy: [{ kind: "asc" }, { name: "asc" }] } } }) : null;
  const shell = (c: React.ReactNode) => (
    <div className="adm grid place-items-center px-4 py-8"><div className="a-card w-full max-w-md p-6 text-center">
      <Image src="/brand/icone.png" alt="Recanto da Lagoa" width={48} height={48} className="mx-auto h-12 w-12 rounded-[12px]" />{c}</div></div>
  );
  if (!pass) return shell(<><h1 className="mt-4 text-xl font-extrabold">Ingresso não encontrado</h1><p className="a-muted mt-2 text-[14px]">Confira o link ou fale com a portaria.</p></>);
  const valid = pass.date === brtDate(new Date()), date = pass.date.split("-").reverse().join("/");
  const svg = valid ? await QRCode.toString(await passUrl(pass.id), { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0b1220", light: "#ffffff" } }) : "";
  const me = await getSessionUser();
  return shell(
    <>
      <h1 className="mt-4 text-xl font-extrabold">Família de {pass.holderName}</h1>
      <p className="a-muted mt-1 text-[13.5px]">Ingresso válido somente em {date}</p>
      {valid ? <><div className="mx-auto mt-4 w-64 max-w-full rounded-2xl bg-white p-3" dangerouslySetInnerHTML={{ __html: svg }} aria-label="QR do ingresso" />
        <p className="a-muted mt-3 text-[13px]">Mostre este QR na entrada da <b>piscina</b>. Guarde este link ou tire um print.</p></>
        : <p className="mt-4 text-[15px] font-bold" style={{ color: "var(--bad)" }}>Este ingresso não vale para hoje.</p>}
      <ul className="mt-4 text-left" style={{ borderTop: "1px solid var(--line)" }}>
        {pass.people.map((p) => (<li key={p.id} className="flex items-center justify-between gap-3 py-2.5 text-[14px]" style={{ borderBottom: "1px solid var(--line)" }}><span className="font-semibold">{p.name}</span><span className="a-chip" style={{ color: p.pool ? "var(--ok)" : undefined }}>{p.pool ? "Parque + Piscina" : "Somente Parque"}</span></li>))}
      </ul>
      {me && ["ADMIN", "STAFF", "GATE"].includes(me.role) && <Link href={`/portaria/piscina?c=${encodeURIComponent(token)}`} className="a-btn a-btn-primary mt-4 w-full justify-center">Equipe: conferir na piscina</Link>}
    </>
  );
}
