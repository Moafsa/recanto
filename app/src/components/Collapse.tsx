"use client";
import { useState } from "react";
import { ChevronDown } from "lucide-react";

/** Seção que começa fechada e abre ao clicar. */
export default function Collapse({ title, hint, badge, children, defaultOpen = false, id }: { title: string; hint?: string; badge?: React.ReactNode; children: React.ReactNode; defaultOpen?: boolean; id?: string }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section id={id} className="a-card overflow-hidden">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center justify-between gap-3 px-6 py-5 text-left transition-colors hover:bg-[var(--raise)]">
        <span className="min-w-0"><span className="a-title block text-[16px]">{title}</span>{hint && <span className="a-muted mt-0.5 block text-[12.5px]">{hint}</span>}</span>
        <span className="flex shrink-0 items-center gap-3">{badge}<ChevronDown size={18} className={`a-muted transition-transform ${open ? "rotate-180" : ""}`} /></span>
      </button>
      {open && <div className="border-t px-6 py-6" style={{ borderColor: "var(--line)" }}>{children}</div>}
    </section>
  );
}
