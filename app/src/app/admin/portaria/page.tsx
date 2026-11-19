import { redirect } from "next/navigation";

export default async function PortariaAdmin({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const c = (await searchParams).c;
  redirect(c ? `/portaria?c=${encodeURIComponent(c)}` : "/portaria");
}
