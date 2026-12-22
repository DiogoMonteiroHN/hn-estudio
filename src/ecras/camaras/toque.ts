// O que muda quando o Davi escolhe uma câmara. Só contas, para se poderem testar.
import type { Troca } from "./api";
import { clipEm, clipsDeVideo } from "../corte/edicao.ts";
import type { Clip, Projecto } from "../corte/projecto";
import { temImagem, vista, vistas } from "./camaras.ts";

/** O instante do bruto do som que corresponde a `t_ms` da linha do tempo. */
export const noSom = (c: Clip, t_ms: number) => c.entrada_ms + Math.round((t_ms - c.posicao_ms) * c.velocidade);

/** O trecho do plano que uma troca muda: parado, o plano todo; a tocar, do cursor para a frente. */
export const trechoDoToque = (c: Clip, t_ms: number, aTocar: boolean) => ({ ...c, entrada_ms: aTocar ? Math.min(noSom(c, t_ms), c.saida_ms - 1) : c.entrada_ms });

/**
 * As trocas de um toque. A tocar, a câmara escolhida fica até ao sítio onde já se via outra: numa aula cheia de cortes, parar
 * no fim do plano fazia a imagem voltar atrás ao fim de uns segundos, e assim também não se perde o que já se escolheu à frente.
 */
export function trocasDoToque(p: Projecto, t_ms: number, aTocar: boolean, camara: string): Troca[] {
  const clips = clipsDeVideo(p);
  const c = clipEm(clips, t_ms);
  const via = c && vista(p, c)?.camara;
  if (!c || !via || via === camara) return [];
  const troca = (x: Clip): Troca => ({ bruto_id: x.bruto_id, inicio_ms: x.entrada_ms, fim_ms: x.saida_ms, camara });
  const trocas = [troca(trechoDoToque(c, t_ms, aTocar))];
  if (!aTocar) return trocas;
  for (const x of clips.slice(clips.indexOf(c) + 1)) {
    if (vista(p, x)?.camara !== via || !vistas(p, x).some((v) => v.camara === camara)) break;
    trocas.push(troca(x));
  }
  return trocas;
}

/** Há mais do que uma câmara para escolher neste projecto. Sem isto, nada das câmaras aparece. */
export const temCamaras = (p: Projecto) =>
  (p.gravacoes ?? []).some((g) => g.confirmada && g.camaras.filter((c) => c.ficheiros.some((f) => p.brutos.some((b) => b.id === f.bruto_id && temImagem(b)))).length > 1);
