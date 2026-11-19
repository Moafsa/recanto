import { NextResponse } from "next/server";
import { z } from "zod";
import { PHOTO_MAX_BYTES, resolvePhotoLink, savePhoto, sniffImage } from "@/lib/photo";
import { audit } from "@/lib/notices";

// O dependente envia a foto pelo link assinado. Vale a mesma regra: uma troca por temporada.
export async function POST(req: Request) {
  const b = z.object({ token: z.string(), dataUrl: z.string().max(900_000) }).safeParse(await req.json().catch(() => ({})));
  const link = b.success ? await resolvePhotoLink(b.data.token) : null;
  if (!b.success || !link) return NextResponse.json({ error: "Este link não vale mais. Peça um novo ao titular." }, { status: 403 });
  const dep = { id: link.id, name: link.name };
  const m = /^data:image\/[a-z+]+;base64,([A-Za-z0-9+/=]+)$/.exec(b.data.dataUrl);
  if (!m) return NextResponse.json({ error: "Imagem inválida" }, { status: 400 });
  const buf = Buffer.from(m[1], "base64");
  if (buf.length > PHOTO_MAX_BYTES) return NextResponse.json({ error: "A foto ficou grande demais. Tente outra." }, { status: 413 });
  const mime = sniffImage(buf);
  if (!mime) return NextResponse.json({ error: "Envie uma foto JPG, PNG ou WebP" }, { status: 400 });
  const saved = await savePhoto(link.kind, dep.id, mime, buf, false);
  if (!saved.ok) return NextResponse.json({ error: saved.error }, { status: saved.error.startsWith("Não foi possível processar") ? 400 : 429 });
  await audit({ channel: "PAINEL", action: "FOTO_ATUALIZADA", detail: `${link.kind === "USER" ? "Titular" : "Dependente"} ${dep.name} enviou a foto pelo link` });
  return NextResponse.json({ ok: true });
}
