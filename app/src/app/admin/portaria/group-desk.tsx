"use client";
import { useEffect, useState } from "react";
import { brl } from "@/lib/park";
import GroupCash from "../grupos/group-cash";

type Row = { id: string; name: string; visitDate: string | null; people: number; balanceCents: number; paidCents: number };

/** Na portaria: escolher um grupo com saldo e receber. */
export default function GroupDesk({ isAdmin }: { isAdmin: boolean }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [id, setId] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => { if (open) void fetch("/api/admin/groups/pay").then((r) => r.json()).then((d) => setRows(d.groups ?? [])).catch(() => setRows([])); }, [open, tick]);
  return (
    <section className="a-card">
      <button onClick={() => { setOpen(!open); setId(""); }} aria-expanded={open} className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"><span><span className="a-title block">Receber pagamento de grupo</span><span className="a-muted block text-[12.5px]">Dinheiro, maquininha ou PIX, inclusive em partes.</span></span><span className="a-muted text-xl leading-none">{open ? "−" : "+"}</span></button>
      {open && (
        <div className="grid gap-3 border-t p-4" style={{ borderColor: "var(--line)" }}>
          {rows?.length === 0 && !id && <p className="a-muted text-[13px]">Nenhum grupo com saldo em aberto.</p>}
          {!!rows?.length && <select className="a-input h-11" value={id} onChange={(e) => setId(e.target.value)} aria-label="Grupo"><option value="">Escolha o grupo…</option>{rows.map((g) => <option key={g.id} value={g.id}>{g.name}{g.visitDate ? ` · ${g.visitDate.split("-").reverse().join("/")}` : ""} · falta {brl(g.balanceCents)}</option>)}</select>}
          {id && <GroupCash groupId={id} isAdmin={isAdmin} onChange={() => setTick((t) => t + 1)} />}
        </div>
      )}
    </section>
  );
}
