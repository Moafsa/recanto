// Fonte única de verdade dos dados do parque (site, IA e cobrança usam este arquivo).

/** Dados da empresa contratada (cadastro CNPJ/Asaas). O local de funcionamento é PARK.address. */
export const COMPANY = {
  name: "PARQUE E CAMPING RECANTO DA LAGOA LTDA", cnpj: "55.708.849/0001-06",
  seat: "Rua Travessão Esmeralda, nº 8, Zona Rural, CEP 95270-000, Flores da Cunha/RS",
  email: "recantodalagoars@gmail.com", whatsapp: "(54) 99362-2794",
} as const;

export const PARK = {
  name: "Recanto da Lagoa",
  city: "Flores da Cunha - RS",
  address: "Estrada Velha Caxias, 300, bairro São Cristóvão, Flores da Cunha - RS",
  cep: "95270-000",
  instagram: "https://www.instagram.com/recantodalagoars/",
  // contato geral do parque (site, e-mails, dúvidas; é onde a Pérola atende)
  contact: { phone: "5554993622794", display: "(54) 99362-2794" },
  // orçamento de salão de festas e de camping para grupos
  events: { name: "Chaiane", phone: "5554996870742", display: "(54) 99687-0742" },
  // demais casos que a Pérola passa para uma pessoa (cancelamento, negociação, dúvidas fora da base)
  leo: { name: "Leo", phone: "5554991239491", display: "(54) 99123-9491" },
  openingDate: "2026-12-05",
  openingLabel: "5 de dezembro de 2026",
  coords: { lat: -29.074867, lng: -51.171447 },
} as const;

export const TITLE_PLAN = {
  promoCents: 170000,
  normalCents: 240000,
  entryCents: 20000,
  promoLimit: 200,
  includes: ["Titular", "Cônjuge", "Filhos até 21 anos", "Pai e mãe", "Sogro e sogra"],
  // saldo negociável
  options: [
    { installments: 3, valueCents: 50000 },
    { installments: 6, valueCents: 28000 },
    { installments: 12, valueCents: 18000 },
  ],
} as const;

export const DAILY = {
  adultPix: 100, adultCash: 70,
  childPix: 40, childCash: 30,
  corkage: 150,
} as const;

/** Regras de crianças (site, FAQ e Pérola usam este texto). */
export const KIDS = {
  price: "Crianças de 2 a 8 anos pagam o valor de criança.",
  diaper: "Criança que usa fralda só entra na piscina com fralda própria para piscina (fralda de piscina).",
} as const;

export const HOURS = {
  days: "Quinta a segunda-feira",
  access: "08:00 às 18:30",
  pools: "09:00–12:00 e 14:00–18:00",
} as const;

export const brl = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
