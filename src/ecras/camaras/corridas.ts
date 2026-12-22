// Trechos seguidos do mesmo som: trocar de câmara a meio não parte o som. Sem DOM, para se poder testar.
import type { Pedaco } from "../corte/visorTempo";

export interface Corrida {
  bruto_id: string;
  entrada_ms: number;
  velocidade: number;
  /** Na linha do tempo. */
  inicio_ms: number;
  fim_ms: number;
}

export function corridas(ps: Pedaco[]): Corrida[] {
  const v: Corrida[] = [];
  let t = 0;
  let saida = -1;
  for (const p of ps) {
    const fim = t + (p.saida_ms - p.entrada_ms) / p.velocidade;
    const u = v[v.length - 1];
    if (u && u.bruto_id === p.bruto_id && u.velocidade === p.velocidade && Math.abs(saida - p.entrada_ms) <= 1) u.fim_ms = fim;
    else v.push({ bruto_id: p.bruto_id, entrada_ms: p.entrada_ms, velocidade: p.velocidade, inicio_ms: t, fim_ms: fim });
    saida = p.saida_ms;
    t = fim;
  }
  return v;
}

/** A corrida em `t`; −1 depois do fim. */
export const corridaEm = (v: Corrida[], t: number) => v.findIndex((c) => t >= c.inicio_ms && t < c.fim_ms);
