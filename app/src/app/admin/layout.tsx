import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import { badgeCounts } from "@/lib/crm";
import AdminShell from "./shell";

export const metadata: Metadata = { title: "Gestão · Recanto da Lagoa", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = await getSessionUser();
  if (!me) redirect("/entrar?next=/admin");
  if (me.role === "GATE") redirect("/portaria");
  if (me.role !== "ADMIN" && me.role !== "STAFF" && me.role !== "SELLER") redirect("/painel");
  const badges = await badgeCounts(me);
  return <AdminShell user={{ name: me.name || me.email || me.phone || "Usuário", role: me.role }} initialBadges={badges}>{children}</AdminShell>;
}
