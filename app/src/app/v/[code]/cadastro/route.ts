import { affiliateRedirect } from "@/lib/sellers";

// Link de venda: o cliente se cadastra sozinho (entra com o WhatsApp ou o Google) e já cai na contratação do título, vinculado ao vendedor.
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  return affiliateRedirect(req, (await params).code, "/entrar?next=/painel/titulo");
}
