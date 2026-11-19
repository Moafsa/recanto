/** Normaliza para dígitos com DDI 55. Retorna null se inválido. */
export function normalizePhone(input: string): string | null {
  let d = (input || "").replace(/\D/g, "");
  if (d.startsWith("0")) d = d.replace(/^0+/, "");
  if (d.length === 10 || d.length === 11) d = "55" + d;
  if (!d.startsWith("55")) return d.length >= 11 && d.length <= 15 ? d : null;
  return d.length === 12 || d.length === 13 ? d : null;
}

/** O WhatsApp entrega números do Brasil com ou sem o 9º dígito. Devolve as duas formas (ou só a original). */
export function phoneVariants(input: string): string[] {
  const d = (input || "").replace(/\D/g, "");
  const out = new Set<string>([d]);
  if (d.startsWith("55")) {
    if (d.length === 13 && d[4] === "9") out.add(d.slice(0, 4) + d.slice(5)); // 55 DD 9XXXXXXXX → sem o 9
    if (d.length === 12 && /[6-9]/.test(d[4])) out.add(d.slice(0, 4) + "9" + d.slice(4)); // com o 9
  }
  return [...out];
}

/** Mesmo número (com/sem 9)? */
export const samePhone = (a: string, b: string) => { const bv = phoneVariants(b); return phoneVariants(a).some((x) => bv.includes(x)); };

/** "5554991480405" → "(54) 99148-0405". Formatos que não reconhece voltam como vieram. */
export function formatPhone(input?: string | null): string {
  const d = (input || "").replace(/\D/g, "");
  const n = d.startsWith("55") && d.length >= 12 ? d.slice(2) : d;
  if (n.length === 11) return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
  if (n.length === 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  return input || "";
}
