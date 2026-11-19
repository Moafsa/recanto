import nodemailer from "nodemailer";
import { getConfig } from "./config";
import { PARK, HOURS } from "./park";

export async function smtpConfigured() {
  return !!(await getConfig("SMTP_HOST")) && !!(await getConfig("SMTP_FROM"));
}

async function transport() {
  const port = Number(await getConfig("SMTP_PORT")) || 587;
  const user = await getConfig("SMTP_USER");
  return nodemailer.createTransport({
    host: await getConfig("SMTP_HOST"), port, secure: port === 465,
    auth: user ? { user, pass: await getConfig("SMTP_PASS") } : undefined,
  });
}

export async function sendMail(to: string, subject: string, html: string) {
  if (!(await smtpConfigured())) throw new Error("SMTP não configurado (Admin → Integrações)");
  return (await transport()).sendMail({ from: await getConfig("SMTP_FROM"), to, subject, html });
}

export async function verifySmtp() {
  await (await transport()).verify();
}

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function siteUrl() {
  return ((await getConfig("APP_URL")) || "https://recantodalagoa.com.br").replace(/\/$/, "");
}

export type EmailOpts = {
  title: string;
  /** Texto curto que aparece na prévia da caixa de entrada. */
  preheader?: string;
  /** HTML do corpo (parágrafos <p>, listas, etc.). */
  body: string;
  cta?: { label: string; url: string };
};

/** Template padrão de todos os e-mails do parque (tabelas + CSS inline: funciona em Gmail, Outlook e celular). */
export async function renderEmail({ title, preheader = "", body, cta }: EmailOpts) {
  const base = await siteUrl();
  const font = "'Segoe UI',Helvetica,Arial,sans-serif";
  const p = "margin:0 0 16px;font-size:16px;line-height:1.65;color:#33475b;";
  const styled = body.replace(/<p>/g, `<p style="${p}">`);
  const button = cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0 8px"><tr><td align="center" bgcolor="#fdb913" style="border-radius:999px;background:linear-gradient(90deg,#fdb913,#ff8a4c)"><a href="${esc(cta.url)}" target="_blank" style="display:inline-block;padding:15px 34px;font-family:${font};font-size:16px;font-weight:700;color:#0b2540;text-decoration:none;border-radius:999px">${esc(cta.label)}</a></td></tr></table>`
    : "";
  const link = (href: string, label: string) => `<a href="${href}" target="_blank" style="color:#0b63c5;text-decoration:none;font-weight:600">${label}</a>`;
  const ico = (n: string, kind: "s" | "i", px: number) => `<img src="${base}/brand/email/${kind}-${n}.png" width="${px}" height="${px}" alt="" style="display:block;width:${px}px;height:${px}px;border:0">`;
  const btn = (n: string, href: string, label: string) => `<td style="padding:0 7px"><a href="${href}" target="_blank" title="${label}" style="text-decoration:none">${ico(n, "s", 44)}</a></td>`;
  const social = [
    btn("whatsapp", `https://wa.me/${PARK.contact.phone}`, "WhatsApp"),
    btn("instagram", PARK.instagram, "Instagram"),
    btn("site", base, "Site"),
    btn("pin", `https://www.google.com/maps/dir/?api=1&destination=${PARK.coords.lat},${PARK.coords.lng}`, "Como chegar"),
  ].join("");
  const row = (n: string, html: string) => `<tr><td valign="middle" style="padding:6px 12px 6px 0">${ico(n, "i", 34)}</td><td valign="middle" style="padding:6px 0;font-size:13.5px;line-height:1.5;color:#4d6378">${html}</td></tr>`;
  const info = [
    row("pin", `<a href="https://www.google.com/maps/dir/?api=1&destination=${PARK.coords.lat},${PARK.coords.lng}" target="_blank" style="color:#4d6378;text-decoration:none">${esc(PARK.address)}</a>`),
    row("clock", `${esc(HOURS.days)}, das ${esc(HOURS.access)}`),
  ].join("");
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#eaf2f8;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#eaf2f8;font-size:1px;line-height:1px">${esc(preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eaf2f8;"><tr><td align="center" style="padding:32px 14px">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:24px;overflow:hidden;box-shadow:0 12px 40px rgba(11,60,110,.14)">
    <tr><td align="center" bgcolor="#0a5fbf" style="background:linear-gradient(160deg,#0b6fd6 0%,#0a4f9e 100%);padding:38px 24px 30px">
      <img src="${base}/brand/email-logo.png" width="200" alt="${esc(PARK.name)}" style="display:block;width:200px;max-width:70%;height:auto;border:0">
    </td></tr>
    <tr><td style="height:5px;line-height:5px;font-size:0;background:linear-gradient(90deg,#fdb913,#ff8a4c,#1e90ff)" bgcolor="#fdb913">&nbsp;</td></tr>
    <tr><td style="padding:40px 40px 32px;font-family:${font}">
      <h1 style="margin:0 0 20px;font-family:Georgia,'Times New Roman',serif;font-size:28px;line-height:1.25;font-weight:normal;color:#0b3a6b">${esc(title)}</h1>
      ${styled}
      ${button}
    </td></tr>
    <tr><td style="padding:0 40px"><div style="height:1px;background:#e3ecf3;line-height:1px;font-size:0">&nbsp;</div></td></tr>
    <tr><td align="center" style="padding:30px 40px 12px;font-family:${font}">
      <div style="font-weight:700;color:#0b3a6b;font-size:15px;margin-bottom:16px">${esc(PARK.name)} · Parque Aquático e Camping</div>
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>${social}</tr></table>
    </td></tr>
    <tr><td align="center" style="padding:14px 40px 34px;font-family:${font}">
      <table role="presentation" cellpadding="0" cellspacing="0" style="text-align:left">${info}</table>
    </td></tr>
  </table>
  <p style="max-width:560px;margin:18px auto 0;font-family:${font};font-size:12px;line-height:1.6;color:#8aa0b3;text-align:center">Você recebeu este e-mail porque tem cadastro ou contato com o ${esc(PARK.name)}.<br>© ${new Date().getFullYear()} ${esc(PARK.name)} · ${esc(PARK.city)}</p>
</td></tr></table>
</body></html>`;
}

/** Boas-vindas quando o título é ativado (best effort: nunca quebra o fluxo). */
export async function sendTitleActivated(to: string, name: string, code: string) {
  try {
    if (!(await smtpConfigured())) return;
    const n = code;
    const html = await renderEmail({
      title: "Bem-vindo(a) ao Recanto da Lagoa!",
      preheader: `Seu título ${n} está ativo.`,
      body: `<p>Olá, <b>${esc(name)}</b>! Sua entrada foi confirmada e o título <b>${n}</b> está <b>ativo</b>. 🎉</p><p>Abertura das piscinas: <b>${PARK.openingLabel}</b> (o parque já está aberto para visitação, camping e churrasqueiras). Na Área do sócio você acompanha suas cobranças e cadastra seus dependentes.</p>`,
      cta: { label: "Acessar a Área do sócio", url: `${await siteUrl()}/painel` },
    });
    await sendMail(to, `Título ${n} ativado · ${PARK.name}`, html);
  } catch (e) { console.error("[mail]", e); }
}
