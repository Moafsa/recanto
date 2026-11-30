import Link from "next/link";

export function GateTabs({ on }: { on: "entrada" | "piscina" }) {
  return (
    <nav className="mb-5 flex gap-2" aria-label="Posto de conferência">
      {([["entrada", "/portaria", "Entrada do parque"], ["piscina", "/portaria/piscina", "Piscina"]] as const).map(([k, h, l]) => <Link key={k} href={h} aria-current={on === k ? "page" : undefined} className={`a-btn h-11 flex-1 justify-center sm:flex-none ${on === k ? "a-btn-primary" : ""}`}>{l}</Link>)}
    </nav>
  );
}
