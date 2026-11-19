import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";

// Áudio/foto de uma conversa. Só a equipe do admin (ADMIN/STAFF); o porteiro não acessa.
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await requireUser(["ADMIN", "STAFF"]))) return new NextResponse("Não autorizado", { status: 403 });
  const m = await db.messageMedia.findUnique({ where: { id: (await ctx.params).id } });
  if (!m) return new NextResponse("Não encontrado", { status: 404 });
  const ext = m.kind === "PDF" ? "pdf" : m.mime.includes("ogg") ? "ogg" : m.mime.includes("mpeg") ? "mp3" : m.mime.includes("jpeg") ? "jpg" : "bin";
  const base = m.kind === "PDF" ? (m.name ?? "documento").replace(/\.pdf$/i, "").replace(/[^\w -]/g, "_") : `${m.kind === "AUDIO" ? "audio" : "foto"}-${m.id.slice(-6)}`;
  return new NextResponse(new Uint8Array(m.data), { headers: { "Content-Type": m.mime, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff", "Content-Disposition": `inline; filename="${base}.${ext}"` } });
}
