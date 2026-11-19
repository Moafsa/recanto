import type { Metadata } from "next";
import Image from "next/image";
import QRCode from "qrcode";
import { photoRule, resolvePhotoLink } from "@/lib/photo";
import { credentialUrl, familyOf } from "@/lib/portaria";
import { Chip } from "@/app/admin/ui";
import PublicPhoto from "./public-photo";

export const metadata: Metadata = { title: "Foto da carteirinha · Recanto da Lagoa", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

// Página pública (sem login): o dependente envia a própria foto pelo link que o titular mandou.
export default async function FotoPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await resolvePhotoLink(token);
  const dep = link ? { id: link.id, name: link.name } : null;
  const rule = dep && link ? await photoRule(link.kind, dep.id) : null;
  // A carteirinha do próprio dependente (QR), para ele salvar no celular.
  const me = link ? (await familyOf(link.titleId)).find((p) => (link.kind === "DEPENDENT" ? p.dependentId === link.id : p.kind === "MEMBER")) : null;
  const qr = me ? await QRCode.toString(await credentialUrl(me.token), { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0b1220", light: "#ffffff" } }) : null;
  return (
    <div className="adm grid place-items-center px-4 py-10">
      <div className="a-card w-full max-w-md p-7 text-center">
        <Image src="/brand/icone.png" alt="Recanto da Lagoa" width={52} height={52} className="mx-auto h-[52px] w-[52px] rounded-[12px]" />
        {!dep || !rule ? (
          <>
            <h1 className="mt-5 text-xl font-extrabold">Link inválido</h1>
            <p className="a-muted mt-2 text-[14px]">Este link não vale mais (foi trocado pelo titular ou o título foi encerrado). Peça um novo ao titular, na Área do sócio, em Carteirinha digital.</p>
          </>
        ) : (
          <>
            <h1 className="mt-5 text-xl font-extrabold">Foto da sua carteirinha</h1>
            <p className="a-muted mt-1 text-[14px]">{dep.name.split(" ")[0]}, envie uma foto do rosto, de frente e com boa luz. Ela aparece na portaria quando o seu QR for lido.</p>
            <PublicPhoto token={token} name={dep.name} hasPhoto={rule.exists} locked={rule.locked} nextAt={rule.nextAt ? rule.nextAt.toISOString() : null} />
            {me && qr && (
              <div className="mt-8 border-t pt-6" style={{ borderColor: "var(--line)" }}>
                <h2 className="a-title text-[15px]">Seu QR de entrada</h2>
                <p className="a-muted mx-auto mt-1 max-w-xs text-[13px]">Mostre este QR na portaria do parque. Dica: tire um print desta tela para ter sempre à mão.</p>
                <div className="mx-auto mt-4 h-[200px] w-[200px] overflow-hidden rounded-[14px] bg-white p-1.5" aria-label={`QR code de ${me.name}`} dangerouslySetInnerHTML={{ __html: qr }} />
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2"><span className="text-[14px] font-bold">{me.name}</span><Chip tone={me.level === "denied" ? "bad" : me.level === "warn" ? "warn" : "ok"}>{me.level === "denied" ? "Sem acesso" : me.level === "warn" ? "Atenção" : "Acesso liberado"}</Chip></div>
                <div className="a-faint mt-1 text-xs">{me.relation} · título {me.titleCode}</div>
                {me.reasons[0] && <div className="mt-2 text-[12.5px]" style={{ color: me.level === "denied" ? "var(--bad)" : "var(--warn)" }}>{me.reasons[0]}</div>}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
