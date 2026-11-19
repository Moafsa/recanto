"use client";
import Image from "next/image";
import Link from "next/link";
import { LogOut } from "lucide-react";

export default function PainelBar({ name, admin }: { name: string; admin: boolean }) {
  return (
    <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b px-4 sm:px-6" style={{ background: "rgb(14 20 32 / .92)", backdropFilter: "blur(10px)", borderColor: "var(--line)" }}>
      <Link href="/" className="flex items-center gap-3"><Image src="/brand/icone.png" alt="" width={30} height={30} className="h-[30px] w-[30px] rounded-lg" /><span className="leading-tight"><span className="block text-[14px] font-extrabold">Recanto da Lagoa</span><span className="a-faint block text-[11.5px] font-semibold">Área do sócio</span></span></Link>
      <div className="flex-1" />
      <span className="a-muted hidden text-[13px] font-semibold sm:block">{name}</span>
      {admin && <Link href="/admin" className="a-btn a-btn-sm">Admin</Link>}
      <button onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); window.location.href = "/"; }} className="a-icon-btn" aria-label="Sair" title="Sair"><LogOut size={18} /></button>
    </header>
  );
}
