// Atendimentos: uma conversa contínua (mesmo telefone/visitante) é dividida em "atendimentos" quando o cliente
// some por mais de 6 horas e volta depois. Serve para ler o histórico e para contar conversas de verdade.
export const EPISODE_GAP_MS = 6 * 3600 * 1000;

export function splitEpisodes<T extends { at: string | Date }>(msgs: T[], gap = EPISODE_GAP_MS): T[][] {
  const out: T[][] = [];
  let last = 0;
  for (const m of msgs) {
    const t = new Date(m.at).getTime();
    if (!out.length || t - last > gap) out.push([m]); else out[out.length - 1].push(m);
    last = t;
  }
  return out;
}
