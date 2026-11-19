// PDF do contrato (texto aceito, exatamente como foi gravado) + Termo de Aceite Eletrônico com as provas.
import PDFDocument from "pdfkit";
import { readFileSync } from "fs";
import { join } from "path";
import { parseContract } from "./contract-format";
import { COMPANY } from "./park";

export type AcceptMeta = {
  acceptedAt: Date; version: number; hash: string; ip: string | null; userAgent: string | null; scrolledToEnd: boolean; method: string | null;
  signerName: string | null; signerCpf: string | null; signerContact: string | null; titleCode: string;
};

const fmt = (d: Date) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "full", timeStyle: "medium" }).format(d) + " (horário de Brasília)";
const cpfFmt = (c?: string | null) => { const d = (c ?? "").replace(/\D/g, ""); return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : c || "-"; };
const BLUE = "#0b3a6b", GRAY = "#5b6b7f";

export async function contractPdf(opts: { title: string; text: string; accepted: AcceptMeta | null; verification: string }): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margins: { top: 64, bottom: 64, left: 62, right: 62 }, bufferPages: true, info: { Title: opts.title, Author: COMPANY.name, Subject: "Contrato de adesão ao título de sócio" } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((res) => doc.on("end", () => res(Buffer.concat(chunks))));
  const W = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  // cabeçalho
  try { doc.image(readFileSync(join(process.cwd(), "public/brand/logo-pdf.png")), doc.page.margins.left, 40, { width: 70 }); } catch { /* sem logo */ }
  doc.fillColor(BLUE).font("Helvetica-Bold").fontSize(9).text(COMPANY.name, doc.page.margins.left + 82, 46, { width: W - 82 });
  doc.fillColor(GRAY).font("Helvetica").fontSize(8.5).text(`CNPJ ${COMPANY.cnpj}  |  ${COMPANY.email}  |  WhatsApp ${COMPANY.whatsapp}`, doc.page.margins.left + 82, 59, { width: W - 82 });
  doc.text(COMPANY.seat, doc.page.margins.left + 82, 71, { width: W - 82 });
  doc.y = 112; doc.x = doc.page.margins.left;
  if (!opts.accepted) {
    doc.roundedRect(doc.page.margins.left, doc.y, W, 24, 4).fill("#fff3d6");
    doc.fillColor("#8a5a00").font("Helvetica-Bold").fontSize(9).text("PRÉ-VISUALIZAÇÃO: este contrato ainda NÃO foi aceito pelo titular.", doc.page.margins.left + 10, doc.y - 17, { width: W - 20 });
    doc.y += 16;
  }

  for (const b of parseContract(opts.text)) {
    doc.x = doc.page.margins.left;
    switch (b.t) {
      case "title": doc.moveDown(0.4).fillColor(BLUE).font("Helvetica-Bold").fontSize(14).text(b.text, { align: "center", width: W }); break;
      case "sub": doc.fillColor(GRAY).font("Helvetica-Bold").fontSize(9.5).text(b.text, { align: "center", width: W }); break;
      case "h": if (doc.y > doc.page.height - doc.page.margins.bottom - 70) doc.addPage(); doc.moveDown(0.7).fillColor(BLUE).font("Helvetica-Bold").fontSize(10.5).text(b.text, { width: W }); { const y = doc.y + 1; doc.moveTo(doc.page.margins.left, y).lineTo(doc.page.margins.left + W, y).lineWidth(0.5).strokeColor("#c9d6e3").stroke(); doc.y = y + 4; } break;
      case "item": { doc.font("Helvetica").fontSize(9.6); { const need = Math.min(doc.heightOfString(b.text, { width: W - 30, align: "justify", lineGap: 1.6 }), 46); if (doc.y + need > doc.page.height - doc.page.margins.bottom) doc.addPage(); } const y0 = doc.y; doc.fillColor("#1d2733").font("Helvetica-Bold").fontSize(9.6).text(b.num!, doc.page.margins.left, y0, { width: 30, lineBreak: false }); doc.font("Helvetica").fontSize(9.6).text(b.text, doc.page.margins.left + 30, y0, { width: W - 30, align: "justify", lineGap: 1.6 }); doc.moveDown(0.35); break; }
      case "gap": doc.moveDown(0.25); break;
      default: doc.fillColor("#1d2733").font("Helvetica").fontSize(9.6).text(b.text, { width: W, align: "justify", lineGap: 1.6 }); doc.moveDown(0.3);
    }
  }

  // Termo de aceite eletrônico (provas)
  doc.addPage(); doc.x = doc.page.margins.left;
  doc.fillColor(BLUE).font("Helvetica-Bold").fontSize(14).text("TERMO DE ACEITE ELETRÔNICO", { align: "center", width: W });
  doc.moveDown(0.3).fillColor(GRAY).font("Helvetica").fontSize(9).text("Registro das evidências do aceite, conforme a Cláusula 20ª do contrato (art. 10, § 2º, da MP 2.200-2/2001 e Lei 14.063/2020).", { align: "center", width: W });
  doc.moveDown(1.2);
  const a = opts.accepted;
  const rows: [string, string][] = a ? [
    ["Situação", "CONTRATO ACEITO ELETRONICAMENTE"],
    ["Título (código)", a.titleCode], ["Versão do contrato", String(a.version)],
    ["Signatário", a.signerName || "-"], ["CPF", cpfFmt(a.signerCpf)], ["Contato", a.signerContact || "-"],
    ["Data e hora do aceite", fmt(a.acceptedAt)], ["Endereço IP", a.ip || "não identificado"], ["Navegador / dispositivo", a.userAgent || "não identificado"],
    ["Leitura até o final", a.scrolledToEnd ? "Sim (o botão de aceite só foi liberado após a rolagem até o fim do texto)" : "Não registrada"],
    ["Forma do aceite", a.method === "POPUP" ? "Janela de aceite no primeiro acesso à Área do Sócio" : "Página do contrato na Área do Sócio"],
    ["Código de verificação (SHA-256)", a.hash],
  ] : [["Situação", "AINDA NÃO ACEITO (pré-visualização)"]];
  for (const [k, v] of rows) {
    const y = doc.y;
    doc.fillColor(GRAY).font("Helvetica-Bold").fontSize(8.5).text(k.toUpperCase(), doc.page.margins.left, y, { width: 150 });
    doc.fillColor("#1d2733").font(k.startsWith("Código") ? "Courier" : "Helvetica").fontSize(k.startsWith("Código") ? 7.4 : 9.5).text(v, doc.page.margins.left + 158, y, { width: W - 158 });
    doc.y = Math.max(doc.y, y + 14) + 6;
    doc.moveTo(doc.page.margins.left, doc.y - 3).lineTo(doc.page.margins.left + W, doc.y - 3).lineWidth(0.4).strokeColor("#e1e8ef").stroke();
  }
  doc.x = doc.page.margins.left; doc.moveDown(1.2).fillColor(GRAY).font("Helvetica").fontSize(8.5).text("Verificação de integridade: o código SHA-256 acima é calculado sobre o texto integral do contrato aceito. Qualquer alteração no texto, mesmo de uma única letra, produz um código diferente. O texto aceito fica arquivado pelo Parque, sem possibilidade de edição.", { width: W, align: "justify", lineGap: 1.5 });

  // rodapé com paginação
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom; doc.page.margins.bottom = 0;
    doc.fillColor(GRAY).font("Helvetica").fontSize(7.5).text(`${COMPANY.name}  |  Verificação ${opts.verification}  |  Página ${i + 1} de ${range.count}`, doc.page.margins.left, doc.page.height - 38, { width: W, align: "center", lineBreak: false });
    doc.page.margins.bottom = bottom;
  }
  doc.end();
  return done;
}
