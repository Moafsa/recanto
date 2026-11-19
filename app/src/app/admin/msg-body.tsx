"use client";
import { displayMessage } from "@/lib/chat-display";

export type MediaRef = { id: string; kind: string } | null | undefined;

/** Corpo da mensagem na conversa do admin: player de áudio com a transcrição, foto ampliável, ou texto. */
export default function MsgBody({ content, media }: { content: string; media?: MediaRef }) {
  const d = displayMessage(content, media?.kind);
  return (
    <>
      {d.label && <div className="mb-1 text-[11px] font-bold opacity-70">{d.label}</div>}
      {media?.kind === "IMAGE" && (
        <a href={`/api/admin/media/${media.id}`} target="_blank" rel="noopener noreferrer" className="mb-1.5 block" title="Abrir a foto em tamanho maior">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/admin/media/${media.id}`} alt="Foto enviada pelo cliente" loading="lazy" className="max-h-64 w-auto max-w-full rounded-[10px] object-cover" />
        </a>
      )}
      {media?.kind === "AUDIO" && <audio controls preload="none" src={`/api/admin/media/${media.id}`} className="mb-1.5 h-9 w-64 max-w-full" aria-label="Áudio enviado pelo cliente" />}
      {media?.kind === "PDF" && (
        <a href={`/api/admin/media/${media.id}`} target="_blank" rel="noopener noreferrer" className="mb-1.5 inline-flex items-center gap-1.5 rounded-[10px] border border-current/20 px-2.5 py-1.5 text-xs font-bold underline">📄 Abrir o PDF</a>
      )}
      {d.text && <div className="whitespace-pre-wrap break-words">{d.text}</div>}
    </>
  );
}
