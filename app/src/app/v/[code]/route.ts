import { affiliateRedirect } from "@/lib/sellers";

// Link de afiliado: /v/CODIGO grava o vendedor num cookie (60 dias) e leva ao site. Código inválido só abre o site.
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  return affiliateRedirect(req, (await params).code, "/");
}
