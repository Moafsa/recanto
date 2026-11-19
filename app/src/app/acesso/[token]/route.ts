import { NextResponse } from "next/server";
import { consumeLink } from "@/lib/gate";
import { createSession } from "@/lib/session";
import { getConfig } from "@/lib/config";
import { audit } from "@/lib/notices";

// Link pessoal do porteiro: valida o token, abre a sessão (90 dias) e vai direto para a portaria.
export async function GET(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const base = ((await getConfig("APP_URL")) || new URL(req.url).origin).replace(/\/$/, "");
  const user = token.length >= 20 ? await consumeLink(token) : null;
  if (!user) return new NextResponse("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>Link inválido</title><body style='font-family:system-ui;background:#0b0f17;color:#e8edf5;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;text-align:center'><div><h1 style='font-size:22px'>Link inválido ou expirado</h1><p style='color:#8e9bb0'>Peça um link novo ao administrador do parque.</p></div></body>", { status: 410, headers: { "content-type": "text/html; charset=utf-8", "referrer-policy": "no-referrer", "cache-control": "no-store" } });
  await createSession(user.id, 24 * 90);
  await audit({ actorId: user.id, channel: "PORTARIA", action: "ACESSO_PORTARIA", detail: `${user.name} entrou pelo link de acesso` });
  return NextResponse.redirect(`${base}/portaria`, { headers: { "referrer-policy": "no-referrer", "cache-control": "no-store" } });
}
