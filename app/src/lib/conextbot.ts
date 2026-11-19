// Cliente da API do ConextBot (WhatsApp Cloud API oficial da Meta).
// Endpoint: POST {BASE}/messages  |  Authorization: Bearer cxk_...
import { getConfig } from "./config";

export async function conextbotConfigured() {
  return !!(await getConfig("CONEXTBOT_API_KEY"));
}

async function post(body: unknown) {
  const key = await getConfig("CONEXTBOT_API_KEY");
  if (!key) throw new Error("API Key do ConextBot não configurada (Admin → Integrações)");
  const res = await fetch(`${await getConfig("CONEXTBOT_BASE_URL")}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`ConextBot ${res.status}: ${await res.text()}`);
  return res.json().catch(() => ({}));
}

export function sendText(to: string, text: string) {
  return post({ to, type: "text", text: { body: text } });
}

/** Template aprovado (marketing/utilidade) com variáveis de texto no corpo. */
export function sendTemplate(to: string, name: string, lang: string, vars: string[] = []) {
  return post({ to, type: "template", template: { name, language: { code: lang }, ...(vars.length ? { components: [{ type: "body", parameters: vars.map((text) => ({ type: "text", text })) }] } : {}) } });
}

/** Situação de um template na Meta ("APPROVED", "PENDING", "REJECTED"…), com cache curto. null = não achou ou falhou. */
const tplCache = new Map<string, { at: number; status: string | null }>();
export async function templateStatus(name: string): Promise<string | null> {
  const c = tplCache.get(name);
  if (c && Date.now() - c.at < 10 * 60_000) return c.status;
  let status: string | null = null;
  try {
    const key = await getConfig("CONEXTBOT_API_KEY");
    if (key) {
      const r = await fetch(`${await getConfig("CONEXTBOT_BASE_URL")}/templates`, { headers: { Authorization: `Bearer ${key}` } });
      status = (((await r.json()).templates ?? []) as { name: string; status: string }[]).find((t) => t.name === name)?.status ?? null;
    }
  } catch { /* mantém null */ }
  tplCache.set(name, { at: Date.now(), status });
  return status;
}

/** Template de autenticação (botão "copiar código"), formato padrão da Cloud API. */
export async function sendOtp(to: string, code: string) {
  const name = await getConfig("CONEXTBOT_OTP_TEMPLATE");
  if (!name) return sendText(to, `Seu código de acesso ao Recanto da Lagoa: ${code}\nVálido por 5 minutos. Não compartilhe.`);
  return post({
    to,
    type: "template",
    template: {
      name,
      language: { code: await getConfig("CONEXTBOT_OTP_TEMPLATE_LANG") },
      components: [
        { type: "body", parameters: [{ type: "text", text: code }] },
        { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] },
      ],
    },
  });
}

/** Envia uma imagem por link público (formato Cloud API). */
export function sendImage(to: string, link: string, caption?: string) {
  return post({ to, type: "image", image: { link, ...(caption ? { caption } : {}) } });
}

/** Baixa uma mídia recebida (foto) pelo id do WhatsApp, usando a rota de mídia do ConextBot. Máx. 8 MB. */
export async function fetchMedia(mediaId: string): Promise<{ buf: Buffer; mime: string }> {
  const key = await getConfig("CONEXTBOT_API_KEY");
  if (!key) throw new Error("API Key do ConextBot não configurada");
  const base = await getConfig("CONEXTBOT_BASE_URL");
  const auth = { Authorization: `Bearer ${key}` };
  const res = await fetch(`${base}/media/${encodeURIComponent(mediaId)}`, { headers: auth, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`ConextBot mídia ${res.status}`);
  const ct = (res.headers.get("content-type") || "").split(";")[0].trim();
  let buf: Buffer, mime = ct;
  if (ct.includes("json")) {
    const j = await res.json().catch(() => ({} as Record<string, string>));
    const b64 = j.data || j.base64;
    if (b64) { buf = Buffer.from(String(b64).replace(/^data:[^,]+,/, ""), "base64"); mime = j.mime_type || j.mimeType || "image/jpeg"; }
    else if (j.url) { const r2 = await fetch(j.url, { headers: auth, signal: AbortSignal.timeout(20000) }); if (!r2.ok) throw new Error(`mídia ${r2.status}`); buf = Buffer.from(await r2.arrayBuffer()); mime = (r2.headers.get("content-type") || "image/jpeg").split(";")[0]; }
    else throw new Error("resposta de mídia sem arquivo");
  } else buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 8 * 1024 * 1024) throw new Error("foto grande demais");
  return { buf, mime };
}
