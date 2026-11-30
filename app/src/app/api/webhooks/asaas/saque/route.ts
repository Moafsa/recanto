import { NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "crypto";
import { getConfig } from "@/lib/config";
import { audit } from "@/lib/notices";
import { decideTransfer } from "@/lib/transfer-auth";

const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

// "Validação de saque via webhook" do Asaas. Sem token configurado aqui, nada é aprovado.
export async function POST(req: Request) {
  const token = (await getConfig("ASAAS_TRANSFER_AUTH_TOKEN")).trim();
  if (token.length < 16 || !same(req.headers.get("asaas-access-token") ?? "", token)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const d = await decideTransfer(body);
  await audit({ channel: "ASAAS", action: d.status === "APPROVED" ? "SAQUE_APROVADO" : "SAQUE_RECUSADO", detail: `${String(body?.type)} ${String(body?.transfer?.id ?? "")} ${String(body?.transfer?.value ?? "")}${d.status === "REFUSED" ? ` · ${d.refuseReason}` : ""}` });
  return NextResponse.json(d);
}
