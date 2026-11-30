import Portaria from "../admin/portaria/portaria";
import { getPrices } from "@/lib/tickets";

export const dynamic = "force-dynamic";

export default async function PortariaPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  return <Portaria initialToken={(await searchParams).c ?? null} prices={await getPrices()} />;
}
