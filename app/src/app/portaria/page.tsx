import Portaria from "../admin/portaria/portaria";
import { getPrices } from "@/lib/tickets";
import { activeSellers } from "@/lib/reassign";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function PortariaPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  return <Portaria initialToken={(await searchParams).c ?? null} prices={await getPrices()} sellers={await activeSellers()} isAdmin={(await getSessionUser())?.role === "ADMIN"} />;
}
