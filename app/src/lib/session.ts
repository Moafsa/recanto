import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";
import { phoneVariants, samePhone } from "./phone";

const COOKIE = "rl_session";
const key = () => new TextEncoder().encode(process.env.SESSION_SECRET || "dev-secret-change-me-dev-secret-change-me");

export type SessionUser = { id: string; role: string; name: string | null; email: string | null; phone: string | null; sellerId: string | null };

export async function createSession(userId: string, ttlHours = 24 * 30, claims: Record<string, string | number> = {}) {
  const token = await new SignJWT({ uid: userId, ...claims })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${ttlHours}h`)
    .sign(key());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * ttlHours,
  });
}

export async function destroySession() {
  (await cookies()).delete(COOKIE);
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    const user = await db.user.findUnique({ where: { id: String(payload.uid) } });
    if (!user || user.role === "DISABLED") return null;
    let sellerId: string | null = null;
    if (user.role === "SELLER") {
      // sessão de vendedor: só vale com o vendedor ativo e a versão do link (sv) igual à atual; "Trocar link" derruba as sessões abertas
      const s = await db.seller.findUnique({ where: { userId: user.id }, select: { id: true, active: true, linkVer: true } });
      if (!s || !s.active || payload.sv !== s.linkVer) return null;
      sellerId = s.id;
    }
    return { id: user.id, role: user.role, name: user.name, email: user.email, phone: user.phone, sellerId };
  } catch {
    return null;
  }
}

/** Para páginas (server components): sem login → /entrar; sem permissão → de volta ao que a pessoa pode ver. Nunca devolve null. */
export async function requirePage(roles: string[]) {
  const u = await getSessionUser();
  if (!u) redirect("/entrar");
  if (!roles.includes(u.role)) redirect(u.role === "SELLER" ? "/admin/pipeline" : u.role === "GATE" ? "/portaria" : "/painel");
  return u;
}

export async function requireUser(roles?: string[]) {
  const u = await getSessionUser();
  if (!u || (roles && !roles.includes(u.role))) return null;
  return u;
}

/** Cria/atualiza usuário pelo e-mail ou telefone e aplica papel ADMIN conforme env. */
export async function upsertUser(input: { email?: string | null; phone?: string | null; name?: string | null }) {
  const email = input.email?.toLowerCase() || null;
  const phone = input.phone || null;
  const admins = (process.env.ADMIN_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const adminPhones = (process.env.ADMIN_PHONES || "").split(",").map((s) => s.replace(/\D/g, "")).filter(Boolean);

  let user =
    (email && (await db.user.findUnique({ where: { email } }))) ||
    (phone && (await db.user.findFirst({ where: { phone: { in: phoneVariants(phone) } } }))) ||
    null;

  const isAdmin = (email && admins.includes(email)) || (phone && adminPhones.some((p) => samePhone(p, phone)));

  if (!user) {
    user = await db.user.create({
      data: { email, phone, name: input.name ?? null, role: isAdmin ? "ADMIN" : "MEMBER" },
    });
  } else {
    user = await db.user.update({
      where: { id: user.id },
      data: {
        email: user.email ?? email,
        phone: user.phone ?? phone,
        name: user.name ?? input.name ?? null,
        ...(isAdmin && user.role !== "ADMIN" ? { role: "ADMIN" } : {}),
      },
    });
  }
  await import("./sellers").then((m) => m.attachSellerFromCookie({ userId: user!.id })).catch(() => {});
  return user;
}


// ── "Ver como sócio": o ADMIN abre o painel de um sócio (para suporte/testes) e volta ao admin com um clique ──
const RETURN = "rl_return";

export async function startImpersonation(adminId: string, targetId: string) {
  const back = await new SignJWT({ uid: adminId, kind: "return" }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("4h").sign(key());
  (await cookies()).set(RETURN, back, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 4 });
  await createSession(targetId, 4);
}

async function returnAdminId(): Promise<string | null> {
  const t = (await cookies()).get(RETURN)?.value;
  if (!t) return null;
  try { const { payload } = await jwtVerify(t, key()); return payload.kind === "return" ? String(payload.uid) : null; } catch { return null; }
}

/** Admin que está vendo como outra pessoa (ou null). */
export async function getImpersonator() {
  const id = await returnAdminId();
  return id ? db.user.findUnique({ where: { id }, select: { id: true, name: true, role: true } }).then((u) => (u?.role === "ADMIN" ? u : null)) : null;
}

export async function stopImpersonation() {
  const admin = await getImpersonator();
  (await cookies()).delete(RETURN);
  if (admin) await createSession(admin.id);
  return !!admin;
}
