import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { getConfig, listConfig } from "@/lib/config";
import Integrations from "../integrations";
import { PageHeader } from "../ui";

export const dynamic = "force-dynamic";

export default async function Integracoes() {
  if (!(await requireUser(["ADMIN"]))) redirect("/admin");
  return (<><PageHeader title="Integrações" sub="IA, WhatsApp, pagamentos, e-mail, login Google e resumo diário." /><Integrations items={await listConfig()} appUrl={await getConfig("APP_URL")} /></>);
}
