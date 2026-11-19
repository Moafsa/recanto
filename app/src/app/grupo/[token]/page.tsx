import type { Metadata } from "next";
import Image from "next/image";
import { db } from "@/lib/db";
import { credentialUrl, makeToken } from "@/lib/portaria";
import GroupList from "./group-list";

export const metadata: Metadata = { title: "Lista do grupo · Recanto da Lagoa", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

// Link único da lista do grupo (sem login): cada integrante toca no próprio nome e mostra o QR na portaria.
export default async function GrupoPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const g = /^[\w-]{8,24}$/.test(token) ? await db.group.findUnique({ where: { token }, include: { members: { orderBy: { name: "asc" } } } }) : null;
  const shell = (c: React.ReactNode) => (
    <div className="adm grid place-items-center px-4 py-8"><div className="a-card w-full max-w-md p-6">
      <Image src="/brand/icone.png" alt="Recanto da Lagoa" width={48} height={48} className="mx-auto h-12 w-12 rounded-[12px]" />{c}</div></div>
  );
  if (!g || g.status === "CANCELLED") return shell(<><h1 className="mt-4 text-center text-xl font-extrabold">Link inválido</h1><p className="a-muted mt-2 text-center text-[14px]">Esta lista não existe mais. Fale com quem organizou o grupo.</p></>);
  const people = await Promise.all(g.members.map(async (m) => ({ id: m.id, name: m.name, tail: m.phone ? m.phone.slice(-4) : null, url: await credentialUrl(makeToken("G", m.id)) })));
  return shell(
    <>
      <h1 className="mt-4 text-center text-xl font-extrabold">{g.name}</h1>
      <p className="a-muted mt-1 text-center text-[13.5px]">{g.visitDate ? `Visita em ${g.visitDate.split("-").reverse().join("/")} · ` : ""}{g.members.length} pessoa(s)</p>
      <GroupList people={people} />
    </>
  );
}
