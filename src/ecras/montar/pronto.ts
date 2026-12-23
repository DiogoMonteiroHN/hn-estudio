// O que o vídeo montado já leva, lido do projecto: vale o mesmo acabado de montar, no dia seguinte ou depois de se mexer à mão.
import { clipsDeVideo, duracaoDoClip } from "../corte/edicao.ts";
import type { Projecto } from "../corte/projecto";
import { jaMontado, type Passo } from "./aSeguir.ts";
import { estaFirme, estaFixa, imagemDoClip, temMovimento } from "../imagem/doClip.ts";

const n = (quantos: number, um: string, varios: string) => (quantos === 0 ? null : `${quantos} ${quantos === 1 ? um : varios}`);

export function oQueLeva(p: Projecto): string[] {
  const clips = clipsDeVideo(p);
  const imagens = clips.map((c) => imagemDoClip(p, c.id));
  const musica = p.linha_do_tempo.faixas.find((f) => f.tipo === "audio" && f.musica)?.musica;
  const { fecho, marca, pecas } = p.motion;
  const daPeca = (tipo: string) => (pecas ?? []).filter((x) => x.tipo === tipo).length;
  return [
    musica && `Música «${musica.nome.replace(/\.[^.]+$/, "")}»`,
    n(imagens.filter(estaFirme).length, "plano estabilizado", "planos estabilizados"),
    n(clips.filter((c) => c.cor).length, "plano com a cor acertada", "planos com a cor acertada"),
    n((p.imagem.transicoes ?? []).filter((t) => clips.some((c) => c.id === t.clip_id)).length, "transição", "transições"),
    n(imagens.filter((i) => temMovimento(i) && !estaFixa(i)).length, "movimento de câmara", "movimentos de câmara"),
    n(daPeca("capitulo"), "capítulo", "capítulos"),
    n(daPeca("passo"), "passo com nome", "passos com nome"),
    n(daPeca("frase"), "frase", "frases"),
    p.legendas.blocos.length > 0 && "Legendas",
    marca?.ligado && "Logótipo pequeno do princípio ao fim",
    fecho.ligado && "Cartão da marca no fim",
  ].filter((x): x is string => Boolean(x));
}

/** Está montado, pela IA ou à mão, e não há nada por decidir. */
export const estaPronto = (p: Projecto, passo: Passo): boolean =>
  passo === "rever" || (passo === "ver" && (jaMontado(p) || p.corte.sugestoes.length > 0));

/** «11 planos, 26 segundos», já com o cartão do fim. */
export function tamanho(p: Projecto): string {
  const clips = clipsDeVideo(p);
  const { fecho } = p.motion;
  const s = Math.round((clips.reduce((t, c) => t + duracaoDoClip(c), 0) + (fecho.ligado ? fecho.duracao_ms : 0)) / 1000);
  const dura = s < 90 ? `${s} segundos` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
  return `${clips.length === 1 ? "1 plano" : `${clips.length} planos`}, ${dura}`;
}
