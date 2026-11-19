// Peças visuais do admin (sem estado, servem em Server e Client Components).
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");

export function initials(name?: string | null) {
  const p = (name || "").split(/\s+/).map((w) => w.replace(/[^\p{L}]/gu, "")).filter(Boolean);
  return ((p[0]?.[0] ?? "") + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase() || "#";
}

export function Avatar({ name, size = 36, tone = "brand" }: { name?: string | null; size?: number; tone?: "brand" | "muted" }) {
  return (
    <span className="grid shrink-0 place-items-center rounded-full font-bold"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36), background: tone === "brand" ? "var(--brand-soft)" : "var(--raise)", color: tone === "brand" ? "var(--brand-text)" : "var(--muted)" }}>
      {initials(name)}
    </span>
  );
}

export function Chip({ tone, children, title }: { tone?: "ok" | "warn" | "bad" | "brand"; children: React.ReactNode; title?: string }) {
  return <span title={title} className={cx("a-chip", tone)}>{children}</span>;
}

export function PageHeader({ title, sub, actions }: { title: string; sub?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[22px] font-extrabold leading-tight tracking-tight sm:text-2xl">{title}</h1>
        {sub && <p className="a-muted mt-1 text-[13.5px]">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Empty({ icon, title, hint, action }: { icon?: React.ReactNode; title: string; hint?: string; action?: React.ReactNode }) {
  return (
    <div className="grid place-items-center gap-2 px-6 py-12 text-center">
      {icon && <span className="grid h-11 w-11 place-items-center rounded-full" style={{ background: "var(--raise)", color: "var(--muted)" }}>{icon}</span>}
      <div className="font-semibold">{title}</div>
      {hint && <div className="a-muted max-w-sm text-[13px]">{hint}</div>}
      {action}
    </div>
  );
}

/** Variação em % contra o período anterior. `invert`: queda é boa (ex.: inadimplência). */
export function Delta({ value, invert }: { value: number | null; invert?: boolean }) {
  if (value === null) return <span className="a-faint text-xs">novo</span>;
  const r = Math.round(value);
  if (r === 0) return <span className="a-muted inline-flex items-center gap-0.5 text-xs font-semibold"><Minus size={13} />0%</span>;
  const good = invert ? r < 0 : r > 0;
  const Ic = r > 0 ? ArrowUpRight : ArrowDownRight;
  return <span className="inline-flex items-center gap-0.5 text-xs font-bold" style={{ color: good ? "var(--ok)" : "var(--bad)" }}><Ic size={14} />{Math.abs(r)}%</span>;
}
