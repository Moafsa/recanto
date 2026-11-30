import Pool from "./pool";

export const dynamic = "force-dynamic";

export default async function PiscinaPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  return <Pool initialToken={(await searchParams).c ?? null} />;
}
