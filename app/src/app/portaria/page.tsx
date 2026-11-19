import Portaria from "../admin/portaria/portaria";

export const dynamic = "force-dynamic";

export default async function PortariaPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  return <Portaria initialToken={(await searchParams).c ?? null} />;
}
