import QRCode from "qrcode";
import { credentialUrl, familyOf } from "@/lib/portaria";
import { LOCK_MSG, photoRule } from "@/lib/photo";
import PhotoUpload from "./PhotoUpload";
import { Chip } from "@/app/admin/ui";

/** Carteirinha digital: um cartão com foto e QR para cada pessoa do título (a portaria lê e confere na hora). */
export default async function Carteirinhas({ titleId }: { titleId: string }) {
  const people = await familyOf(titleId);
  const cards = await Promise.all(people.map(async (p) => {
    const rule = await photoRule(p.photoKind, p.photoId);
    return { ...p, lockedMsg: rule.locked ? LOCK_MSG(rule.nextAt) : null, svg: await QRCode.toString(await credentialUrl(p.token), { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0b1220", light: "#ffffff" } }) };
  }));
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {cards.map((c) => {
        const blocked = c.level === "denied";
        return (
          <div key={c.token} className="a-card-flat p-4" style={blocked ? { borderColor: "rgb(242 100 92 / .4)" } : undefined}>
            <PhotoUpload kind={c.photoKind} id={c.photoId} name={c.name} version={c.photoV} size={52} lockedMsg={c.lockedMsg} shareable={c.kind === "DEPENDENT" && !blocked} />
            <div className="mt-3 flex items-center gap-4 border-t pt-3" style={{ borderColor: "var(--line)" }}>
              <div className={`h-[104px] w-[104px] shrink-0 overflow-hidden rounded-[12px] bg-white p-1 ${blocked ? "opacity-30 grayscale" : ""}`} aria-label={`QR code de ${c.name}`} dangerouslySetInnerHTML={{ __html: c.svg }} />
              <div className="min-w-0">
                <div className="a-muted text-[12.5px]">{c.relation}{c.age !== null ? ` · ${c.age} anos` : ""}</div>
                <div className="mt-1.5"><Chip tone={blocked ? "bad" : c.level === "warn" ? "warn" : "ok"}>{blocked ? "Sem acesso" : c.level === "warn" ? "Atenção" : "Acesso liberado"}</Chip></div>
                {c.reasons[0] && <div className="mt-1.5 text-[11.5px] leading-snug" style={{ color: blocked ? "var(--bad)" : "var(--faint)" }}>{c.reasons[0]}</div>}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
