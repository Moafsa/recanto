// Configurações/integrações editáveis no painel. Valores ficam no banco (segredos criptografados
// com AES-256-GCM, chave derivada de SESSION_SECRET); se não houver no banco, cai para o .env.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { db } from "./db";

export type CfgDef = {
  key: string; group: "geral" | "ia" | "whatsapp" | "asaas" | "google" | "smtp" | "relatorio";
  label: string; help?: string; secret?: boolean; env?: string; default?: string;
  options?: { value: string; label: string }[];
};

export const CFG: CfgDef[] = [
  { key: "APP_URL", group: "geral", label: "Endereço do site (URL)", help: "Ex.: https://www.recantodalagoa.com.br — usado nos webhooks e no login Google.", env: "APP_URL", default: "http://localhost:3000" },

  { key: "AI_ENABLED", group: "ia", label: "Pérola (atendimento automático)", help: "Desligado: a Pérola não responde no WhatsApp nem no site, o chat some do site e o follow-up de vendas para. As mensagens continuam chegando na caixa de entrada para a equipe responder.", env: "AI_ENABLED", default: "true", options: [{ value: "true", label: "Ligada" }, { value: "false", label: "Desligada" }] },
  { key: "AI_PROVIDER", group: "ia", label: "Provedor de IA", env: "AI_PROVIDER", default: "openai", options: [{ value: "openai", label: "OpenAI (ChatGPT)" }, { value: "anthropic", label: "Anthropic (Claude)" }] },
  { key: "AI_MEDIA_ENABLED", group: "ia", label: "Entender áudios e fotos", help: "Ligado: a Pérola ouve áudios (transcrição) e vê fotos enviadas no WhatsApp. O conteúdo é enviado ao provedor de IA. O áudio exige a chave da OpenAI.", env: "AI_MEDIA_ENABLED", default: "true", options: [{ value: "true", label: "Ligado" }, { value: "false", label: "Desligado" }] },
  { key: "OPENAI_API_KEY", group: "ia", label: "Chave da OpenAI", help: "Começa com sk-… (platform.openai.com/api-keys)", secret: true, env: "OPENAI_API_KEY" },
  { key: "OPENAI_MODEL", group: "ia", label: "Modelo OpenAI", env: "OPENAI_MODEL", default: "gpt-4.1-mini" },
  { key: "ANTHROPIC_API_KEY", group: "ia", label: "Chave da Anthropic", help: "Só se escolher Claude como provedor.", secret: true, env: "ANTHROPIC_API_KEY" },
  { key: "AI_MODEL", group: "ia", label: "Modelo Anthropic", env: "AI_MODEL", default: "claude-sonnet-5-5" },

  { key: "CONEXTBOT_BASE_URL", group: "whatsapp", label: "URL da API do ConextBot", env: "CONEXTBOT_BASE_URL", default: "https://app.conext.click/api/v1" },
  { key: "CONEXTBOT_API_KEY", group: "whatsapp", label: "API Key do ConextBot", help: "Portal Dev → Meu Número WhatsApp → API Keys (cxk_…).", secret: true, env: "CONEXTBOT_API_KEY" },
  { key: "CONEXTBOT_OTP_TEMPLATE", group: "whatsapp", label: "Template do código de login", help: "Nome do template de autenticação aprovado na Meta. Vazio = texto simples (só funciona na janela de 24h).", env: "CONEXTBOT_OTP_TEMPLATE" },
  { key: "CONEXTBOT_OTP_TEMPLATE_LANG", group: "whatsapp", label: "Idioma do template", env: "CONEXTBOT_OTP_TEMPLATE_LANG", default: "pt_BR" },
  { key: "WA_REPLY_DELAY", group: "whatsapp", label: "Espera antes de responder (segundos)", help: "Se o cliente mandar várias mensagens seguidas, a Pérola espera este tempo de silêncio e responde tudo de uma vez. Entre 1 e 20.", env: "WA_REPLY_DELAY", default: "7" },
  { key: "FOLLOWUP_ENABLED", group: "whatsapp", label: "Follow-up automático de vendas", help: "Ligado: a Pérola retoma a conversa de quem demonstrou interesse e sumiu, até 2 vezes, só dentro da janela de 24h do WhatsApp e entre 8h e 21h. Depois que a janela fecha, vira uma tarefa para a equipe.", env: "FOLLOWUP_ENABLED", default: "true", options: [{ value: "true", label: "Ligado" }, { value: "false", label: "Desligado" }] },
  { key: "CONEXTBOT_FOLLOWUP_TEMPLATE", group: "whatsapp", label: "Template de retomada de vendas", help: "Nome do template de marketing aprovado na Meta, enviado UMA vez ao lead interessado quando a janela de 24h fecha sem resposta. Variável {{1}} = primeiro nome. Vazio (padrão) = não envia template, só cria tarefa para a equipe. Ex.: recanto_retomada_titulo. Só é enviado se estiver APROVADO.", env: "CONEXTBOT_FOLLOWUP_TEMPLATE", default: "" },
  { key: "PARCELA_AVISOS", group: "whatsapp", label: "Avisos automáticos de parcela", help: "Ligado: o sistema avisa o sócio pelo WhatsApp 3 dias antes, no dia, 2 e 7 dias depois do vencimento da parcela, com o link de pagamento. Só envia com os templates aprovados na Meta, entre 9h e 19h, uma vez por aviso.", env: "PARCELA_AVISOS", default: "true", options: [{ value: "true", label: "Ligado" }, { value: "false", label: "Desligado" }] },
  { key: "PARCELA_TEMPLATE_AVENCER", group: "whatsapp", label: "Template: parcela a vencer", help: "Nome do template de utilidade aprovado na Meta (5 variáveis: nome, parcela, valor, vencimento, link).", env: "PARCELA_TEMPLATE_AVENCER", default: "recanto_parcela_a_vencer" },
  { key: "PARCELA_TEMPLATE_ATRASADA", group: "whatsapp", label: "Template: parcela atrasada", help: "Nome do template de utilidade aprovado na Meta (mesmas 5 variáveis).", env: "PARCELA_TEMPLATE_ATRASADA", default: "recanto_parcela_atrasada" },
  { key: "CONEXTBOT_WEBHOOK_SECRET", group: "whatsapp", label: "Segredo do webhook", help: "Configure o mesmo valor no header x-webhook-secret do ConextBot.", secret: true, env: "CONEXTBOT_WEBHOOK_SECRET" },

  { key: "ASAAS_ENV", group: "asaas", label: "Ambiente", env: "ASAAS_ENV", default: "sandbox", options: [{ value: "sandbox", label: "Teste (sandbox)" }, { value: "production", label: "Produção" }] },
  { key: "ASAAS_API_KEY", group: "asaas", label: "Chave de API do Asaas", help: "Asaas → Integrações → Chave de API ($aact_…).", secret: true, env: "ASAAS_API_KEY" },
  { key: "ASAAS_PIX_AUTOMATIC", group: "asaas", label: "PIX Automático no título", help: "Ligado: na contratação o sócio pode escolher PIX Automático (autoriza uma vez e o banco debita as parcelas). Antes de ligar: confirme que a conta tem o recurso, marque os eventos de PIX Automático no webhook de pagamentos do Asaas e faça um teste real. Se o Asaas recusar, a venda segue com PIX comum.", env: "ASAAS_PIX_AUTOMATIC", default: "false", options: [{ value: "false", label: "Desligado" }, { value: "true", label: "Ligado" }] },
  { key: "ASAAS_CARD_PASS_FEE", group: "asaas", label: "Cartão: cliente paga a taxa", help: "Ligado: a taxa da operadora é somada à fatura do cartão e o parque recebe o valor cheio.", env: "ASAAS_CARD_PASS_FEE", default: "true", options: [{ value: "true", label: "Sim, repassar ao cliente" }, { value: "false", label: "Não, o parque absorve" }] },
  { key: "ASAAS_CARD_FEE_PERCENT", group: "asaas", label: "Cartão: taxa percentual (%)", help: "Taxa do Asaas no cartão à vista (confira no seu contrato). Padrão de tabela: 2,99.", env: "ASAAS_CARD_FEE_PERCENT", default: "2.99" },
  { key: "ASAAS_CARD_FEE_FIXED", group: "asaas", label: "Cartão: taxa fixa por cobrança (R$)", help: "Valor fixo por transação. Padrão de tabela: 0,49.", env: "ASAAS_CARD_FEE_FIXED", default: "0.49" },
  { key: "ASAAS_SPLIT_WALLET_ID", group: "asaas", label: "Taxa da plataforma: carteira (walletId)", help: "walletId da conta Asaas que recebe a taxa de manutenção. Vazio = sem repasse. Vale só para cobranças novas.", env: "ASAAS_SPLIT_WALLET_ID" },
  { key: "ASAAS_SPLIT_PERCENT", group: "asaas", label: "Taxa da plataforma: percentual (%)", help: "Percentual de cada cobrança repassado automaticamente à carteira acima. Ex.: 5 ou 7,5.", env: "ASAAS_SPLIT_PERCENT" },
  { key: "ASAAS_WEBHOOK_TOKEN", group: "asaas", label: "Token do webhook", help: "Crie um token qualquer e informe o mesmo no webhook do Asaas.", secret: true, env: "ASAAS_WEBHOOK_TOKEN" },
  { key: "ASAAS_TRANSFER_AUTH_TOKEN", group: "asaas", label: "Token da validação de saque (PIX automático)", help: "Opcional. Pelo menos 16 caracteres. No Asaas (Integrações → Mecanismos de segurança → Validação de saque via webhook) use a URL https://recantodalagoa.com.br/api/webhooks/asaas/saque e este mesmo token. O sistema só aprova repasses de vendedor criados por ele. Deixe desmarcadas as opções de validar estornos, splits e operações feitas pela tela.", secret: true, env: "ASAAS_TRANSFER_AUTH_TOKEN" },

  { key: "SMTP_HOST", group: "smtp", label: "Servidor SMTP", help: "Ex.: smtp.gmail.com, smtp.hostinger.com, smtp.sendgrid.net", env: "SMTP_HOST" },
  { key: "SMTP_PORT", group: "smtp", label: "Porta", help: "465 (SSL) ou 587 (STARTTLS)", env: "SMTP_PORT", default: "587" },
  { key: "SMTP_USER", group: "smtp", label: "Usuário", env: "SMTP_USER" },
  { key: "SMTP_PASS", group: "smtp", label: "Senha (ou senha de app)", secret: true, env: "SMTP_PASS" },
  { key: "SMTP_FROM", group: "smtp", label: "Remetente", help: 'Ex.: Recanto da Lagoa <contato@seudominio.com.br>', env: "SMTP_FROM" },

  { key: "REPORT_ENABLED", group: "relatorio", label: "Resumo diário", env: "REPORT_ENABLED", default: "true", options: [{ value: "true", label: "Ligado" }, { value: "false", label: "Desligado" }] },
  { key: "REPORT_HOUR", group: "relatorio", label: "Horário de envio (hora cheia, Brasília)", help: "Ex.: 19 = 19h. O parque fecha às 18h30.", env: "REPORT_HOUR", default: "19" },
  { key: "REPORT_EMAILS", group: "relatorio", label: "E-mails que recebem o resumo", help: "Separe por vírgula.", env: "REPORT_EMAILS" },
  { key: "REPORT_WHATSAPP", group: "relatorio", label: "WhatsApp que recebe o resumo", help: "Com DDD, separe por vírgula. Mensagem livre só chega se a pessoa falou com o número do parque nas últimas 24 h.", env: "REPORT_WHATSAPP" },

  { key: "GOOGLE_CLIENT_ID", group: "google", label: "Google Client ID", env: "GOOGLE_CLIENT_ID" },
  { key: "GOOGLE_CLIENT_SECRET", group: "google", label: "Google Client Secret", secret: true, env: "GOOGLE_CLIENT_SECRET" },
];

const aesKey = () => createHash("sha256").update(process.env.SESSION_SECRET || "dev-secret-change-me-dev-secret-change-me").digest();
const enc = (plain: string) => {
  const iv = randomBytes(12); const c = createCipheriv("aes-256-gcm", aesKey(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `enc:${Buffer.concat([iv, c.getAuthTag(), data]).toString("base64")}`;
};
const dec = (v: string) => {
  if (!v.startsWith("enc:")) return v;
  try {
    const b = Buffer.from(v.slice(4), "base64");
    const d = createDecipheriv("aes-256-gcm", aesKey(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch { return ""; }
};

const placeholder = (v?: string) => !v || v.endsWith("...") || v.startsWith("troque");

export async function getConfig(key: string): Promise<string> {
  const def = CFG.find((c) => c.key === key);
  try {
    const row = await db.setting.findUnique({ where: { key: `cfg:${key}` } });
    if (row?.value) return dec(row.value);
  } catch {}
  const fromEnv = def?.env ? process.env[def.env] : undefined;
  if (fromEnv && !placeholder(fromEnv)) return fromEnv;
  return def?.default ?? "";
}

export async function setConfig(key: string, value: string) {
  const def = CFG.find((c) => c.key === key);
  if (!def) throw new Error("Chave desconhecida");
  const k = `cfg:${key}`;
  if (value.trim() === "") { await db.setting.deleteMany({ where: { key: k } }); return; }
  const stored = def.secret ? enc(value.trim()) : value.trim();
  await db.setting.upsert({ where: { key: k }, update: { value: stored }, create: { key: k, value: stored } });
}

/** Para a tela: nunca devolve segredos, só máscara e origem. */
export async function listConfig() {
  const out: { key: string; group: string; label: string; help?: string; secret: boolean; options?: CfgDef["options"]; value: string; masked: string; source: "painel" | "env" | "padrão" | "vazio" }[] = [];
  for (const def of CFG) {
    const row = await db.setting.findUnique({ where: { key: `cfg:${def.key}` } }).catch(() => null);
    const envV = def.env ? process.env[def.env] : undefined;
    const source = row?.value ? "painel" : envV && !placeholder(envV) ? "env" : def.default ? "padrão" : "vazio";
    const real = await getConfig(def.key);
    out.push({
      key: def.key, group: def.group, label: def.label, help: def.help, secret: !!def.secret, options: def.options,
      value: def.secret ? "" : real,
      masked: def.secret && real ? `••••••••${real.slice(-4)}` : "",
      source,
    });
  }
  return out;
}

export async function asaasBase() {
  return (await getConfig("ASAAS_ENV")) === "production" ? "https://api.asaas.com/v3" : "https://sandbox.asaas.com/api/v3";
}

/** Chave geral da Pérola (Integrações → IA). */
export const aiEnabled = async () => (await getConfig("AI_ENABLED")) !== "false";
