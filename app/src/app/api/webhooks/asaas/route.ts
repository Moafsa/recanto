import { NextResponse } from "next/server";
import { applyWebhook } from "@/lib/asaas";
import { getConfig } from "@/lib/config";
import { applyTransferWebhook } from "@/lib/sellers";

export async function POST(req: Request) {
  const token = await getConfig("ASAAS_WEBHOOK_TOKEN");
  if (token && req.headers.get("asaas-access-token") !== token)
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (body?.event && body?.payment?.id) await applyWebhook(body.event, body.payment);
  if (body?.event && body?.transfer) await applyTransferWebhook(body.event, body.transfer).catch(() => {});
  return NextResponse.json({ ok: true });
}
