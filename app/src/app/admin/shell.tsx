"use client";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, Columns3, LayoutDashboard, ListChecks, LogOut, Menu, MessageSquare, Plug, ScanLine, Search, Settings, Users, Wallet, X, UserRound, MessagesSquare, Handshake, UsersRound, Wine, Banknote, Ticket } from "lucide-react";
import { Avatar, cx } from "./ui";

type Item = { href: string; label: string; icon: React.ComponentType<{ size?: number; strokeWidth?: number }>; adminOnly?: boolean; seller?: boolean; badge?: "inbox" | "tasks" };
const GROUPS: { title?: string; items: Item[] }[] = [
  { items: [
    { href: "/admin", label: "Painel", icon: LayoutDashboard },
    { href: "/admin/pipeline", label: "Funil de vendas", icon: Columns3, seller: true },
    { href: "/admin/inbox", label: "Conversas", icon: MessageSquare, badge: "inbox", seller: true },
    { href: "/admin/tarefas", label: "Tarefas", icon: ListChecks, badge: "tasks", seller: true },
    { href: "/portaria", label: "Portaria", icon: ScanLine },
  ] },
  { title: "Operação", items: [
    { href: "/admin/socios", label: "Sócios e títulos", icon: Users },
    { href: "/admin/cobrancas", label: "Cobranças", icon: Wallet },
    { href: "/admin/grupos", label: "Grupos de visitação", icon: UsersRound },
    { href: "/admin/diarias", label: "Diárias", icon: Ticket, adminOnly: true },
    { href: "/admin/caixa", label: "Caixa do dia", icon: Banknote },
    { href: "/admin/rolhas", label: "Taxas de rolha", icon: Wine },
    { href: "/admin/vendedores", label: "Vendedores", icon: Handshake, adminOnly: true },
  ] },
  { title: "Sistema", items: [
    { href: "/admin/avisos", label: "Pérola e avisos", icon: Bot, adminOnly: true },
    { href: "/admin/integracoes", label: "Integrações", icon: Plug, adminOnly: true },
    { href: "/admin/config", label: "Configurações", icon: Settings, adminOnly: true },
  ] },
];

type SearchRes = { leads: { id: string; name: string; sub: string; status: string }[]; members: { id: string; name: string; sub: string; q: string }[]; chats: { id: string; name: string; sub: string }[] };

function SearchPalette({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [res, setRes] = useState<SearchRes | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => {
    if (q.trim().length < 2) { setRes(null); return; }
    setBusy(true);
    const t = setTimeout(async () => {
      const r = await fetch(`/api/admin/search?q=${encodeURIComponent(q.trim())}`).then((x) => x.json()).catch(() => null);
      setRes(r); setBusy(false);
    }, 220);
    return () => clearTimeout(t);
  }, [q]);
  const go = (href: string) => { onClose(); router.push(href); };
  const sections: [string, React.ReactNode[]][] = res ? [
    ["Leads", res.leads.map((l) => <Row key={l.id} icon={<UserRound size={15} />} title={l.name} sub={l.sub} onClick={() => go(`/admin/pipeline?lead=${l.id}`)} />)],
    ["Sócios", res.members.map((m) => <Row key={m.id} icon={<Users size={15} />} title={m.name} sub={m.sub} onClick={() => go(`/admin/socios?q=${encodeURIComponent(m.q)}`)} />)],
    ["Conversas", res.chats.map((c) => <Row key={c.id} icon={<MessagesSquare size={15} />} title={c.name} sub={c.sub} onClick={() => go(`/admin/inbox?c=${c.id}`)} />)],
  ] : [];
  const any = sections.some(([, r]) => r.length);
  return (
    <div className="fixed inset-0 z-[100] grid place-items-start justify-items-center bg-black/60 p-4 pt-[12vh]" onMouseDown={onClose}>
      <div className="a-card w-full max-w-xl overflow-hidden shadow-2xl" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Buscar">
        <div className="flex items-center gap-3 border-b px-4" style={{ borderColor: "var(--line)" }}>
          <Search size={17} className="a-muted" />
          <input ref={ref} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && onClose()} placeholder="Buscar lead, sócio, telefone, CPF ou conversa" className="h-12 w-full bg-transparent text-[15px] outline-none placeholder:text-[var(--faint)]" />
          <kbd className="a-chip">Esc</kbd>
        </div>
        <div className="max-h-[50vh] overflow-y-auto p-2">
          {q.trim().length < 2 && <p className="a-muted px-3 py-6 text-center text-[13px]">Digite pelo menos 2 letras.</p>}
          {busy && !res && <div className="grid gap-2 p-2"><div className="a-skel h-10" /><div className="a-skel h-10" /></div>}
          {res && !any && !busy && <p className="a-muted px-3 py-6 text-center text-[13px]">Nada encontrado para &ldquo;{q}&rdquo;.</p>}
          {sections.map(([t, rows]) => rows.length > 0 && (
            <div key={t} className="mb-1"><div className="a-h px-3 pb-1 pt-2">{t}</div>{rows}</div>
          ))}
        </div>
      </div>
    </div>
  );
}
function Row({ icon, title, sub, onClick }: { icon: React.ReactNode; title: string; sub?: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left hover:bg-[var(--raise)]">
      <span className="a-muted">{icon}</span><span className="min-w-0 flex-1 truncate font-semibold">{title}</span>{sub && <span className="a-faint truncate text-xs">{sub}</span>}
    </button>
  );
}

export default function AdminShell({ user, children, initialBadges }: { user: { name: string; role: string }; children: React.ReactNode; initialBadges: { inbox: number; tasks: number } }) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState(false);
  const [badges, setBadges] = useState(initialBadges);
  const isAdmin = user.role === "ADMIN";

  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearch(true); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const poll = useCallback(async () => {
    const r = await fetch("/api/admin/badges").then((x) => (x.ok ? x.json() : null)).catch(() => null);
    if (r) setBadges(r);
  }, []);
  useEffect(() => { const t = setInterval(poll, 30000); return () => clearInterval(t); }, [poll]);
  useEffect(() => { poll(); }, [path, poll]);

  const active = (href: string) => (href === "/admin" ? path === "/admin" : path === href || path.startsWith(href + "/"));
  const logout = async () => { await fetch("/api/auth/logout", { method: "POST" }); window.location.href = "/"; };

  const nav = (
    <nav className="a-nav flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-4" aria-label="Menu principal">
      {GROUPS.map((g, gi) => {
        const items = g.items.filter((i) => (user.role === "SELLER" ? i.seller : isAdmin || !i.adminOnly));
        if (!items.length) return null;
        return (
          <div key={gi}>
            {g.title && <div className="a-faint px-3 pb-1.5 text-[11px] font-bold uppercase tracking-wider">{g.title}</div>}
            <ul className="grid gap-0.5">
              {items.map((it) => {
                const on = active(it.href), n = it.badge ? badges[it.badge] : 0;
                return (
                  <li key={it.href}>
                    <Link href={it.href} aria-current={on ? "page" : undefined}
                      className={cx("flex h-10 items-center gap-3 rounded-[10px] px-3 text-[13.5px] font-semibold transition-colors", on ? "text-white" : "a-muted hover:bg-[var(--raise)] hover:text-[var(--text)]")}
                      style={on ? { background: "var(--brand-soft)", boxShadow: "inset 2px 0 0 var(--brand-hi)" } : undefined}>
                      <it.icon size={18} strokeWidth={1.9} />
                      <span className="flex-1 truncate">{it.label}</span>
                      {n > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-bold text-white" style={{ background: it.badge === "tasks" ? "var(--warn)" : "var(--brand-hi)", color: it.badge === "tasks" ? "#1a1204" : "#fff" }}>{n > 99 ? "99+" : n}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );

  const brand = (
    <Link href="/admin" className="flex items-center gap-3 px-5 py-4">
      <Image src="/brand/icone.png" alt="" width={36} height={36} className="h-9 w-9 rounded-[10px]" />
      <span className="leading-tight"><span className="block text-[14px] font-extrabold tracking-tight">Recanto da Lagoa</span><span className="a-faint block text-[11.5px] font-semibold">Gestão</span></span>
    </Link>
  );
  const me = (
    <div className="flex items-center gap-3 border-t px-4 py-3" style={{ borderColor: "var(--line)" }}>
      <Avatar name={user.name} size={34} />
      <div className="min-w-0 flex-1"><div className="truncate text-[13px] font-bold">{user.name}</div><div className="a-faint text-[11.5px]">{isAdmin ? "Administrador" : "Equipe"}</div></div>
      <button onClick={logout} className="a-icon-btn" aria-label="Sair" title="Sair"><LogOut size={17} /></button>
    </div>
  );

  return (
    <div className="adm">
      {/* barra lateral (desktop) */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[248px] flex-col border-r lg:flex" style={{ background: "var(--panel-2)", borderColor: "var(--line)" }}>
        {brand}{nav}{me}
      </aside>

      {/* topo (celular) */}
      <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b px-3 lg:hidden" style={{ background: "rgb(14 20 32 / .92)", backdropFilter: "blur(10px)", borderColor: "var(--line)" }}>
        <button onClick={() => setOpen(true)} className="a-icon-btn" aria-label="Abrir menu"><Menu size={20} /></button>
        <Link href="/admin" className="flex items-center gap-2"><Image src="/brand/icone.png" alt="" width={28} height={28} className="h-7 w-7 rounded-lg" /><b className="text-[14px]">Recanto</b></Link>
        <div className="flex-1" />
        <button onClick={() => setSearch(true)} className="a-icon-btn" aria-label="Buscar"><Search size={19} /></button>
      </header>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-black/60" />
          <aside className="absolute inset-y-0 left-0 flex w-[280px] max-w-[86vw] flex-col" style={{ background: "var(--panel-2)" }} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between pr-3">{brand}<button onClick={() => setOpen(false)} className="a-icon-btn" aria-label="Fechar menu"><X size={19} /></button></div>
            {nav}{me}
          </aside>
        </div>
      )}

      <div className="lg:pl-[248px]">
        {/* topo (desktop): busca */}
        <div className="sticky top-0 z-30 hidden h-14 items-center justify-between border-b px-8 lg:flex" style={{ background: "rgb(11 15 23 / .85)", backdropFilter: "blur(10px)", borderColor: "var(--line)" }}>
          <button onClick={() => setSearch(true)} className="flex h-9 w-full max-w-md items-center gap-3 rounded-[10px] border px-3 text-left text-[13px] a-muted transition-colors hover:border-[var(--line-2)]" style={{ background: "var(--panel)", borderColor: "var(--line)" }}>
            <Search size={15} /><span className="flex-1">Buscar lead, sócio ou conversa</span><kbd className="a-chip">Ctrl K</kbd>
          </button>
          <Link href="/" target="_blank" className="a-btn a-btn-ghost a-btn-sm">Ver site</Link>
        </div>
        <main className="mx-auto w-full max-w-[1480px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
      {search && <SearchPalette onClose={() => setSearch(false)} />}
    </div>
  );
}
