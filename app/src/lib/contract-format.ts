// Formatação do texto do contrato em blocos (títulos, cláusulas, itens). Sem dependências: serve à tela e ao PDF.
export type Block = { t: "title" | "sub" | "h" | "item" | "p" | "gap"; text: string; num?: string };

export function parseContract(text: string): Block[] {
  const out: Block[] = [];
  const lines = text.replace(/\r/g, "").split("\n");
  let first = true;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { if (out.length && out[out.length - 1].t !== "gap") out.push({ t: "gap", text: "" }); continue; }
    if (first) { out.push({ t: "title", text: line }); first = false; continue; }
    if (out.length === 1 || (out.length === 2 && out[1].t === "gap")) { out.push({ t: "sub", text: line }); continue; }
    if (/^(CLÁUSULA \d+ª|ANEXO [IVX]+|QUADRO-RESUMO)/.test(line)) { out.push({ t: "h", text: line }); continue; }
    const m = /^(\d+\.\d+\.)\s+(.*)$/.exec(line);
    if (m) { out.push({ t: "item", num: m[1], text: m[2] }); continue; }
    out.push({ t: "p", text: line });
  }
  return out;
}
