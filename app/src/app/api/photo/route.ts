import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { PHOTO_MAX_BYTES, canEditPhoto, isKind, savePhoto, sniffImage } from "@/lib/photo";
import { audit } from "@/lib/notices";

// Envia/troca a foto. O navegador já recorta e reduz (JPEG ~512px); aqui só validamos tamanho e tipo reais.
export async function POST(req: Request) {
  const u = await getSessionUser();
  if (!u) return NextResponse.json({ error: "Faça login" }, { status: 401 });
  const b = z.object({ kind: z.string(), id: z.string(), dataUrl: z.string().max(900_000) }).safeParse(await req.json().catch(() => ({})));
  const kind = b.success ? b.data.kind.toUpperCase() : "";
  if (!b.success || !isKind(kind)) return NextResponse.json({ error: "Dados inválidos" }, { status: 400 });
  if (!(await canEditPhoto(u, kind, b.data.id))) return NextResponse.json({ error: "Sem permissão" }, { status: 403 });
  if (kind === "USER" ? !(await db.user.findUnique({ where: { id: b.data.id }, select: { id: true } })) : !(await db.dependent.findUnique({ where: { id: b.data.id }, select: { id: true } }))) return NextResponse.json({ error: "Pessoa não encontrada" }, { status: 404 });
  const m = /^data:image\/[a-z+]+;base64,([A-Za-z0-9+/=]+)$/.exec(b.data.dataUrl);
  if (!m) return NextResponse.json({ error: "Imagem inválida" }, { status: 400 });
  const buf = Buffer.from(m[1], "base64");
  if (buf.length > PHOTO_MAX_BYTES) return NextResponse.json({ error: "A foto ficou grande demais. Tente outra." }, { status: 413 });
  const mime = sniffImage(buf);
  if (!mime) return NextResponse.json({ error: "Envie uma foto JPG, PNG ou WebP" }, { status: 400 });
  const saved = await savePhoto(kind, b.data.id, mime, buf, ["ADMIN", "STAFF"].includes(u.role));
  if (!saved.ok) return NextResponse.json({ error: saved.error }, { status: saved.error.startsWith("Não foi possível processar") ? 400 : 429 });
  await audit({ actorId: u.id, channel: "PAINEL", action: "FOTO_ATUALIZADA", detail: `${kind} ${b.data.id}` });
  return NextResponse.json({ ok: true });
}
