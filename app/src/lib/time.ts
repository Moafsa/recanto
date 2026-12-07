// Horário de Brasília (sem horário de verão desde 2019 → UTC-3 fixo).
export const TZ = "America/Sao_Paulo";

/** "YYYY-MM-DD" no horário de Brasília. */
export function brtDate(d: Date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export function brtHour(d: Date = new Date()) {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hour12: false }).format(d)) % 24;
}

/** Ex.: "terça-feira, 29/09/2026, 19:05". */
export function brtNow(d: Date = new Date()) {
  const day = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
  const time = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(d);
  return `${day}, ${time}`;
}

/** Data só-dia (vencimento, pagamento do Asaas) fica gravada à meia-noite UTC: formatar em Brasília mostraria o dia anterior. */
export const isDateOnly = (d: Date) => d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0;

export function fmtBrt(d: Date, withTime = false) {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: !withTime && isDateOnly(d) ? "UTC" : TZ, day: "2-digit", month: "2-digit", year: "numeric", ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}) }).format(d);
}

/** Início e fim (exclusivo) do dia `yyyy-mm-dd` em Brasília. */
export function dayRange(date: string) {
  const start = new Date(`${date}T00:00:00-03:00`);
  return { start, end: new Date(start.getTime() + 86400000) };
}

/**
 * "2026-10-03" ou "2026-10-03T14:30" (horário de Brasília) → Date.
 * Sem hora: início do dia, ou 23:59:59 se `endOfDay`.
 */
export function parseBrt(input?: string | null, endOfDay = false): Date | null {
  const s = (input ?? "").trim().replace(" ", "T");
  if (!s) return null;
  const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2})(?::\d{2})?)?$/);
  if (!m) return null;
  const d = new Date(`${m[1]}T${m[2] ?? (endOfDay ? "23:59:59" : "00:00:00")}${m[2] ? ":00" : ""}-03:00`);
  return isNaN(d.getTime()) ? null : d;
}

/** "agora", "há 5 min", "há 3 h", "ontem", "há 4 d", ou a data. */
export function ago(d: Date | string | number, now: Date = new Date()) {
  const t = new Date(d).getTime(), s = Math.max(0, (now.getTime() - t) / 1000);
  if (s < 45) return "agora";
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  if (s < 172800) return "ontem";
  if (s < 86400 * 30) return `há ${Math.round(s / 86400)} d`;
  return fmtBrt(new Date(t));
}

/** Prazo de tarefa em linguagem natural: "atrasada 2 d", "hoje 15:00", "amanhã", "05/10". */
export function dueLabel(due: Date | string | null | undefined, now: Date = new Date()) {
  if (!due) return { text: "sem prazo", late: false, today: false };
  const d = new Date(due);
  const dd = brtDate(d), today = brtDate(now), tomorrow = brtDate(new Date(now.getTime() + 86400000));
  const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(d);
  if (d.getTime() < now.getTime() && dd < today) { const days = Math.round((new Date(`${today}T12:00:00-03:00`).getTime() - new Date(`${dd}T12:00:00-03:00`).getTime()) / 86400000); return { text: `atrasada ${days} d`, late: true, today: false }; }
  if (d.getTime() < now.getTime()) return { text: `atrasada (${hm})`, late: true, today: true };
  if (dd === today) return { text: `hoje ${hm}`, late: false, today: true };
  if (dd === tomorrow) return { text: "amanhã", late: false, today: false };
  return { text: fmtBrt(d), late: false, today: false };
}

export const brlShort = (cents: number) => {
  const v = cents / 100;
  if (v >= 1000) return `R$ ${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`;
  return `R$ ${Math.round(v).toLocaleString("pt-BR")}`;
};
