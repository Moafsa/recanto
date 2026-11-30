import { NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "crypto";
import { getConfig } from "@/lib/config";
import { audit } from "@/lib/notices";
import { decideTransfer } from "@/lib/transfer-auth";

const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

// "Validação de saque via webhook" do Asaas. Sem token configurado aqui, nada é aprovado.
export async function POST(req: Request) {
  const token = (await getConfig("ASAAS_TRANSFER_AUTH_TOKEN")).trim();
  const got = (req.headers.get("asaas-access-token") ?? "").trim();
  if (token.length < 16 || !same(got, token)) {
    // diagnóstico SEM gravar nenhum token: só presença, tamanhos e se o Asaas mandou o token do webhook de pagamentos por engano
    const other = (await getConfig("ASAAS_WEBHOOK_TOKEN")).trim();
    const why = token.length < 16 ? "token da validação não configurado (ou menor que 16 caracteres)" : !got ? `o Asaas não enviou o cabeçalho asaas-access-token (cabeçalhos recebidos: ${[...req.headers.keys()].filter((k) => /token|auth|asaas/i.test(k)).join(", ") || "nenhum de token"})`
      : other && same(got, other) ? "o Asaas enviou o token do webhook de PAGAMENTOS, não o da validação de saque" : `token diferente (recebido com ${got.length} caracteres, esperado ${token.length})`;
    console.warn("[saque] 401:", why);
    await audit({ channel: "ASAAS", action: "SAQUE_NEGADO_TOKEN", detail: why });
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = await req.json().catch(() => null);
  const d = await decideTransfer(body);
  await audit({ channel: "ASAAS", action: d.status === "APPROVED" ? "SAQUE_APROVADO" : "SAQUE_RECUSADO", detail: `${String(body?.type)} ${String(body?.transfer?.id ?? "")} ${String(body?.transfer?.value ?? "")}${d.status === "REFUSED" ? ` · ${d.refuseReason}` : ""}` });
  return NextResponse.json(d);
}
