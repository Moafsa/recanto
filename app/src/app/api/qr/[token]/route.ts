import QRCode from "qrcode";
import { NextResponse } from "next/server";
import { credentialUrl, parseToken } from "@/lib/portaria";

// Imagem PNG do QR da carteirinha. Só abre com a credencial assinada (a mesma que está no QR); usada para enviar o QR pelo WhatsApp.
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const token = (await ctx.params).token.replace(/\.png$/i, "");
  if (!parseToken(token)) return new NextResponse("Não encontrado", { status: 404 });
  const png = await QRCode.toBuffer(await credentialUrl(token), { type: "png", width: 640, margin: 3, errorCorrectionLevel: "M", color: { dark: "#0b1220", light: "#ffffff" } });
  return new NextResponse(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=600", "X-Content-Type-Options": "nosniff" } });
}
