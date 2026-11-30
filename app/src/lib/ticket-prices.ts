// Tipos e textos dos ingressos avulsos (sem acesso ao banco: também usado no navegador).
import { DAILY, brl } from "./park";

/** Valores em centavos. `pool*` = Parque + Piscina; `park*` = só parque. Com `split` desligado vende-se um ingresso único (com piscina). */
export type TicketPrices = {
  split: boolean;
  corkage: number; // taxa de rolha, por família ou grupo
  parkAdultPix: number; parkAdultCash: number; parkChildPix: number; parkChildCash: number;
  poolAdultPix: number; poolAdultCash: number; poolChildPix: number; poolChildCash: number;
};
export const DEFAULT_PRICES: TicketPrices = {
  split: false,
  corkage: DAILY.corkage * 100,
  parkAdultPix: 3000, parkAdultCash: 3000, parkChildPix: 1500, parkChildCash: 1500,
  poolAdultPix: DAILY.adultPix * 100, poolAdultCash: DAILY.adultCash * 100, poolChildPix: DAILY.childPix * 100, poolChildCash: DAILY.childCash * 100,
};

export type Kind = "ADULT" | "CHILD";
export type Pay = "PIX" | "DINHEIRO" | "CARTAO";
/** Preço por pessoa. Cartão segue o preço do PIX. Sem `split`, todo ingresso é o completo. */
export function unitPrice(p: TicketPrices, kind: Kind, pool: boolean, pay: Pay = "PIX") {
  const tier = pool || !p.split ? "pool" : "park";
  return p[`${tier}${kind === "CHILD" ? "Child" : "Adult"}${pay === "DINHEIRO" ? "Cash" : "Pix"}`];
}

/** Texto único da tabela para a Pérola. */
export function priceText(p: TicketPrices) {
  const row = (pool: boolean) => `adulto ${brl(unitPrice(p, "ADULT", pool))} no PIX ou ${brl(unitPrice(p, "ADULT", pool, "DINHEIRO"))} em dinheiro; criança ${brl(unitPrice(p, "CHILD", pool))} no PIX ou ${brl(unitPrice(p, "CHILD", pool, "DINHEIRO"))} em dinheiro`;
  if (!p.split) return `${row(true)}`;
  return `há DOIS ingressos, por pessoa/dia. (a) PARQUE, sem piscina: ${row(false)}. (b) PARQUE + PISCINA: ${row(true)}. Quiosques com churrasqueira são alugados à parte nos dois casos. Quem comprou só o do parque pode pagar a diferença no mesmo dia, na própria piscina. O visitante recebe um QR da família e o mostra de novo na entrada da piscina`;
}
