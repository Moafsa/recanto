import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { activeTemplate, renderContract, sha256 } from "@/lib/contract";
import { contractPdf } from "@/lib/contract-pdf";

// PDF do contrato. Aceito: texto gravado no aceite + Termo de Aceite (imutável). Não aceito: pré-visualização do texto atual.
// Quem pode baixar: o próprio titular e a equipe do admin.
export async function GET(req: Request) {
  const u = await getSessionUser();
  if (!u) return new NextResponse("Faça login", { status: 401 });
  const q = new URL(req.url).searchParams;
  const title = await db.title.findUnique({ where: { id: q.get("t") || "" }, include: { holder: true, dependents: true, acceptances: { orderBy: { acceptedAt: "desc" } } } });
  if (!title || (title.holderId !== u.id && !["ADMIN", "STAFF"].includes(u.role))) return new NextResponse("Não encontrado", { status: 404 });
  const wanted = Number(q.get("v"));
  const acc = (wanted ? title.acceptances.find((a) => a.version === wanted) : null) ?? title.acceptances[0] ?? null;
  const tpl = await activeTemplate();
  const code = title.code ?? String(title.number).padStart(3, "0");
  const text = acc ? acc.bodySnapshot : renderContract(tpl.body, title.holder, title, new Date(), tpl.version);
  const hash = acc?.bodyHash ?? sha256(text);
  const pdf = await contractPdf({
    title: `Contrato ${code}`, text, verification: hash.slice(0, 16).toUpperCase(),
    accepted: acc ? { acceptedAt: acc.acceptedAt, version: acc.version, hash, ip: acc.ip, userAgent: acc.userAgent, scrolledToEnd: acc.scrolledToEnd, method: acc.method, signerName: acc.signerName ?? title.holder.name, signerCpf: acc.signerCpf ?? title.holder.cpf, signerContact: acc.signerContact, titleCode: code } : null,
  });
  return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${q.get("inline") ? "inline" : "attachment"}; filename="contrato-recanto-da-lagoa-${code}${acc ? "" : "-previa"}.pdf"`, "Cache-Control": "private, no-store" } });
}
