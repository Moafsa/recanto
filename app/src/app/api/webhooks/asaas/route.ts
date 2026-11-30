import { NextResponse } from "next/server";
import { applyWebhook } from "@/lib/asaas";
import { getConfig } from "@/lib/config";
import { audit } from "@/lib/notices";
import { applyTransferWebhook } from "@/lib/sellers";

export async function POST(req: Request) {
  const token = await getConfig("ASAAS_WEBHOOK_TOKEN");
  if (token && req.headers.get("asaas-access-token") !== token) {
    // validação de saque apontada para este endereço (de pagamentos) por engano: deixa registrado para achar rápido
    const wrong = await req.json().catch(() => null);
    if (wrong?.type === "TRANSFER" && wrong?.transfer) {
      console.warn("[saque] validação de saque chegou no endereço de PAGAMENTOS; no Asaas a URL deve terminar em /api/webhooks/asaas/saque");
      await audit({ channel: "ASAAS", action: "SAQUE_URL_ERRADA", detail: "Validação de saque enviada para /api/webhooks/asaas (falta /saque)" });
    }
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = await req.json().catch(() => null);
  if (typeof body?.event === "string" && body.event.startsWith("PIX_AUTOMATIC_")) {
    const { applyAutoEvent } = await import("@/lib/pix-auto");
    await applyAutoEvent(body).catch((e) => console.error("[pix-auto-webhook]", e)); // o agendador repete a sincronização
  }
  if (body?.event && body?.payment?.id) await applyWebhook(body.event, body.payment);
  if (body?.event && body?.transfer) await applyTransferWebhook(body.event, body.transfer).catch(() => {});
  return NextResponse.json({ ok: true });
}
