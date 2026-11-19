import type { Metadata, Viewport } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import PortariaBar from "./bar";

export const metadata: Metadata = { title: "Portaria · Recanto da Lagoa", robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: "#0b0f17", width: "device-width", initialScale: 1 };
export const dynamic = "force-dynamic";

// Tela cheia, pensada para o celular na entrada do parque. Aceita ADMIN, STAFF e GATE (porteiro).
export default async function PortariaLayout({ children }: { children: React.ReactNode }) {
  const me = await getSessionUser();
  if (!me) redirect("/entrar");
  if (!["ADMIN", "STAFF", "GATE"].includes(me.role)) redirect("/painel");
  return (
    <div className="adm">
      <PortariaBar name={me.name || "Portaria"} canAdmin={me.role !== "GATE"} />
      <main className="mx-auto w-full max-w-[1180px] px-4 py-5 sm:px-6 sm:py-8">{children}</main>
    </div>
  );
}
