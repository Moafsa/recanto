// Rótulos das formas de pagamento (usado no servidor e no navegador).
export const COUNTER = ["DINHEIRO", "DEBITO", "CREDITO", "PIX_DIRETO"] as const;
export type CounterMethod = (typeof COUNTER)[number];
export const METHOD: Record<string, string> = { DINHEIRO: "Dinheiro", DEBITO: "Maquininha débito", CREDITO: "Maquininha crédito", PIX_DIRETO: "PIX direto", LINK: "Link (Asaas)", PIX: "PIX", CARTAO: "Cartão" };
