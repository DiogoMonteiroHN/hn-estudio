// Pôr no vídeo um plano achado na procura. Só funções puras.
import { clipsDeVideo, comClips, encostar } from "../corte/edicao.ts";
import type { Bruto, Clip, PlanoVisto, Projecto } from "../corte/projecto";

/** O maior trecho seguido do plano sem desfoque nem preparação da filmagem, e sem o que é fraco se sobrar bastante; o plano inteiro se nada
 * se aproveita. */
export function trechoBom(x: Pick<PlanoVisto, "inicio_ms" | "fim_ms" | "desfocado" | "preparacao" | "fraco">): { inicio_ms: number; fim_ms: number } {
  const maus = [...x.desfocado, ...(x.preparacao ?? [])];
  return maiorSem(x, [...maus, ...(x.fraco ?? [])]) ?? maiorSem(x, maus) ?? { inicio_ms: x.inicio_ms, fim_ms: x.fim_ms };
}

function maiorSem(x: { inicio_ms: number; fim_ms: number }, maus: { inicio_ms: number; fim_ms: number }[]) {
  let melhor = { inicio_ms: x.inicio_ms, fim_ms: x.inicio_ms };
  let de = x.inicio_ms;
  for (const d of [...maus].sort((a, b) => a.inicio_ms - b.inicio_ms).concat({ inicio_ms: x.fim_ms, fim_ms: x.fim_ms })) {
    const ate = Math.min(d.inicio_ms, x.fim_ms);
    if (ate - de > melhor.fim_ms - melhor.inicio_ms) melhor = { inicio_ms: de, fim_ms: ate };
    de = Math.max(de, d.fim_ms);
  }
  return melhor.fim_ms - melhor.inicio_ms >= 800 ? melhor : null;
}

/** O mesmo ficheiro, já neste projecto: pelo sítio ou, se mudou de sítio, pelo nome, tamanho e duração. O sítio só não chega: um cartão formatado
 * volta a ter um C0001 no mesmo caminho, e é outro vídeo. */
export const jaNoProjecto = (p: Projecto, b: Bruto): Bruto | undefined =>
  p.brutos.find((x) => x.original.caminho === b.original.caminho && x.original.tamanho_bytes === b.original.tamanho_bytes) ??
  p.brutos.find((x) => x.nome === b.nome && x.original.tamanho_bytes === b.original.tamanho_bytes && x.media.duracao_ms === b.media.duracao_ms);

/** Põe o trecho a seguir ao plano `depoisDe` (`no-inicio` = antes de todos; outro que não exista = no fim). Sem vídeo montado não faz nada: é a montagem que o escolhe. */
export function comPlanoNoVideo(p: Projecto, brutoId: string, t: { inicio_ms: number; fim_ms: number }, depoisDe: string | null, id: string): Projecto {
  const clips = clipsDeVideo(p);
  if (clips.length === 0 || !p.brutos.some((b) => b.id === brutoId)) return p;
  const novo: Clip = { id, bruto_id: brutoId, entrada_ms: t.inicio_ms, saida_ms: t.fim_ms, posicao_ms: 0, velocidade: 1 };
  const i = clips.findIndex((c) => c.id === depoisDe);
  const onde = depoisDe === "no-inicio" ? 0 : i < 0 ? clips.length : i + 1;
  return comClips(p, encostar([...clips.slice(0, onde), novo, ...clips.slice(onde)]), true);
}
