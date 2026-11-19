// Áudio e foto recebidos no WhatsApp: transcrição de áudio (OpenAI) e preparo da imagem para a Pérola ver.
import sharp from "sharp";
import { getConfig } from "./config";

export const mediaEnabled = async () => (await getConfig("AI_MEDIA_ENABLED")) !== "false";

/** Transcreve um áudio (voz do WhatsApp) em português. Devolve null se não houver chave da OpenAI ou se falhar. */
export async function transcribeAudio(buf: Buffer, mime = "audio/ogg"): Promise<string | null> {
  const key = await getConfig("OPENAI_API_KEY");
  if (!key) return null;
  for (const model of ["gpt-4o-mini-transcribe", "whisper-1"]) {
    const fd = new FormData();
    fd.append("file", new Blob([new Uint8Array(buf)], { type: mime.split(";")[0] || "audio/ogg" }), "audio.ogg");
    fd.append("model", model); fd.append("language", "pt");
    try {
      const r = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: fd, signal: AbortSignal.timeout(60000) });
      if (!r.ok) { console.warn("[transcrição]", model, r.status, (await r.text()).slice(0, 160)); continue; }
      const t = String((await r.json()).text ?? "").trim();
      return t || null;
    } catch (e) { console.warn("[transcrição]", model, (e as Error).message); }
  }
  return null;
}

/** Foto reduzida (máx. 1024 px, JPEG): leve para a IA e para guardar por poucas horas. */
export const prepareImage = (buf: Buffer) => sharp(buf, { failOn: "error", limitInputPixels: 60_000_000 }).rotate().resize(1024, 1024, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();

export const PDF_MAX_BYTES = 10 * 1024 * 1024;

/** Lê um PDF (texto digital ou escaneado) pela OpenAI e devolve o conteúdo em texto. Null se não houver chave ou se falhar. */
export async function readPdf(buf: Buffer, filename = "documento.pdf"): Promise<string | null> {
  const key = await getConfig("OPENAI_API_KEY");
  if (!key) return null;
  try {
    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: (await getConfig("OPENAI_MODEL")) || "gpt-4.1-mini",
        temperature: 0,
        max_tokens: 3000,
        messages: [{ role: "user", content: [
          { type: "text", text: "Transcreva o conteúdo deste PDF em português, fiel ao original (valores, datas, nomes, números), sem comentar. Se for longo, transcreva o essencial das primeiras páginas. Comece com uma linha 'Tipo: ...' dizendo que documento é (boleto, comprovante, contrato, orçamento, etc.)." },
          { type: "file", file: { filename, file_data: `data:application/pdf;base64,${buf.toString("base64")}` } },
        ] }],
      }),
      signal: AbortSignal.timeout(90000),
    });
    if (!r.ok) { console.warn("[pdf]", r.status, (await r.text()).slice(0, 200)); return null; }
    const t = String((await r.json()).choices?.[0]?.message?.content ?? "").trim();
    return t || null;
  } catch (e) { console.warn("[pdf]", (e as Error).message); return null; }
}
