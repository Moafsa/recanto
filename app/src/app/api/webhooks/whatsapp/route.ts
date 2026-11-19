import { NextResponse } from "next/server";
import { saveIncoming } from "@/lib/ai";
import { scheduleReply } from "@/lib/wa-queue";
import { getConfig } from "@/lib/config";
import { processMedia } from "@/lib/wa-media";
import { createHmac, timingSafeEqual } from "crypto";

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Webhook de mensagens recebidas via ConextBot.
// Aceita o formato padrão da Cloud API (entry[].changes[].value.messages[]) e um formato simples
// { from, text }. Configure no ConextBot a URL: {APP_URL}/api/webhooks/whatsapp
// com o MESMO segredo em Admin → Integrações. Aceita o segredo puro num header (x-webhook-secret, Bearer…)
// ou assinatura HMAC-SHA256 do corpo (hex/base64, com ou sem "sha256=").
const SIG_HEADER = /secret|signature|token|hmac|authorization/i;

function authorized(req: Request, raw: string, secret: string) {
  const hex = createHmac("sha256", secret).update(raw).digest("hex");
  const b64 = createHmac("sha256", secret).update(raw).digest("base64");
  const seen: string[] = [];
  let ok = false;
  req.headers.forEach((value, name) => {
    if (!SIG_HEADER.test(name)) return;
    seen.push(name);
    const v = value.trim().replace(/^bearer\s+/i, "").replace(/^sha256=/i, "");
    if (same(v, secret) || same(v.toLowerCase(), hex) || same(v, b64)) ok = true;
  });
  if (!ok) console.warn("[whatsapp webhook] assinatura não confere; headers de autenticação recebidos:", seen.join(", ") || "(nenhum)");
  return ok;
}

type Incoming = { from: string; text: string; id: string | null; mediaId?: string; kind?: "image" | "audio" | "document"; caption?: string; mime?: string; filename?: string };
const NON_TEXT: Record<string, string> = {
  audio: "um áudio", voice: "um áudio", image: "uma imagem", video: "um vídeo", document: "um documento", sticker: "uma figurinha", location: "uma localização", contacts: "um contato",
};

function fromMessage(m: any): Incoming | null {
  const from = String(m?.from ?? "");
  if (!from) return null;
  const id = m?.id ? String(m.id) : null;
  const t = m?.type;
  const text = t === "text" ? m.text?.body : t === "button" ? m.button?.text : t === "interactive" ? (m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title) : null;
  if (text) return { from, text: String(text), id };
  if (t === "image" && m.image?.id) return { from, id, kind: "image", mediaId: String(m.image.id), caption: m.image.caption ? String(m.image.caption) : undefined, text: "" };
  if ((t === "audio" || t === "voice") && (m.audio?.id || m.voice?.id)) return { from, id, kind: "audio", mediaId: String(m.audio?.id ?? m.voice?.id), mime: m.audio?.mime_type ?? m.voice?.mime_type, text: "" };
  if (t === "document" && m.document?.id) return { from, id, kind: "document", mediaId: String(m.document.id), caption: m.document.caption ? String(m.document.caption) : undefined, mime: m.document.mime_type, filename: m.document.filename ? String(m.document.filename) : undefined, text: "" };
  if (t in NON_TEXT) return { from, id, text: `[O cliente enviou ${NON_TEXT[t]}${m?.image?.caption ? ` com a legenda "${m.image.caption}"` : ""}, que você não consegue abrir. Peça com gentileza que escreva a dúvida em texto.]` };
  return null;
}

function extract(body: any): Incoming[] {
  const out: Incoming[] = [];
  for (const e of body?.entry ?? [])
    for (const c of e?.changes ?? [])
      for (const m of c?.value?.messages ?? []) { const x = fromMessage(m); if (x) out.push(x); }
  if (!out.length && body?.from && (body?.text?.body || typeof body?.text === "string"))
    out.push({ from: String(body.from), text: String(body.text?.body ?? body.text), id: body?.id ? String(body.id) : null });
  return out;
}

const hasOnlyStatuses = (body: any) => (body?.entry ?? []).every((e: any) => (e?.changes ?? []).every((c: any) => !(c?.value?.messages ?? []).length));

export async function POST(req: Request) {
  const secret = await getConfig("CONEXTBOT_WEBHOOK_SECRET");
  // A identidade do cliente vem do telefone deste webhook: sem segredo configurado, recusa tudo (fail-closed).
  if (!secret) return NextResponse.json({ error: "Webhook não configurado: defina o segredo em Admin → Integrações" }, { status: 503 });
  const raw = await req.text();
  if (!authorized(req, raw, secret)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body: unknown = null;
  try { body = JSON.parse(raw); } catch { /* corpo inválido */ }
  const msgs = extract(body);
  if (!msgs.length && !hasOnlyStatuses(body)) console.log("[whatsapp webhook] mensagem não reconhecida:", raw.slice(0, 400));

  // Grava já e responde 200 na hora; a resposta sai depois do silêncio (várias mensagens seguidas = uma resposta só).
  for (const m of msgs) {
    const phone = m.from.replace(/\D/g, "");
    if (m.kind && m.mediaId) { void processMedia({ kind: m.kind, mediaId: m.mediaId, phone, wamid: m.id, caption: m.caption, mime: m.mime, filename: m.filename }).catch((e) => console.error("[wa-media]", e)); continue; }
    try {
      const session = await saveIncoming({ channel: "WHATSAPP", externalId: phone, message: m.text, phone, wamid: m.id });
      if (session && !session.humanTakeover) await scheduleReply(session.id, phone);
    } catch (err) {
      console.error("[whatsapp webhook]", err);
    }
  }
  return NextResponse.json({ ok: true });
}
