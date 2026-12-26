// Imagem · Estabilizar no projecto: o que se escolhe, a quem se aplica e a que imagem. Só funções puras; as contas do tremor
// são de `imagem/estabilizar.rs`.
import type { Clip, Estabilizacao, ImagemDoClip, Projecto } from "../corte/projecto";
import type { Plana, Quadro } from "./motor";
import { imagensSeguidas } from "../camaras/camaras.ts";
import { clipsDeVideo } from "../corte/edicao.ts";
import { comImagem, imagemDoClip } from "./doClip.ts";

export type Nivel = "suave" | "forte";
export const NIVEIS: { id: Nivel; nome: string; frase: string; forca: number }[] = [
  { id: "suave", nome: "Suave", frase: "Tira o tremor da mão e deixa a câmara andar", forca: 35 },
  { id: "forte", nome: "Forte", frase: "Quase como num tripé; corta mais as bordas", forca: 75 },
];
/** Abaixo disto (% da largura) o tremor não se vê: 1,6 píxeis num vídeo de 1080. */
export const TREMOR_QUE_SE_VE = 0.15;
/** A partir daqui (0,3 %: três píxeis em 1080) o «suave» ainda deixa um resto que se nota num plano parado. */
export const TREMOR_FORTE = 0.3;
/** Nos planos todos de uma vez, só os até aqui: um plano de minutos é uma aula em tripé. */
const MAXIMO_EM_TODOS_MS = 60_000;

/** O caminho medido, se ainda for do bruto que se vê neste plano. */
export const medidaDe = (i: ImagemDoClip | null, visto: Clip): Estabilizacao | null => (i?.estabilizar && i.estabilizar.bruto_id === visto.bruto_id && i.estabilizar.pontos.length > 4 ? i.estabilizar : null);

/** O plano cabe no que se mediu? Um fotograma ou dois a menos na ponta não contam; no fim um pouco mais, que o som de um ficheiro pode acabar depois da imagem. */
export const cobreOPlano = (e: Estabilizacao, visto: Clip): boolean => e.pontos[0][0] <= visto.entrada_ms + 100 && e.pontos[e.pontos.length - 1][0] >= visto.saida_ms - 250;

export const nivelDe = (e: Estabilizacao | null): Nivel | null => (!e?.ligada ? null : e.forca > 55 ? "forte" : "suave");

/** Vale a pena mexer-lhe sem ninguém pedir? */
export const treme = (e: Estabilizacao): boolean => e.qualidade === "boa" && e.tremor >= TREMOR_QUE_SE_VE;
/** Treme, mas não se percebeu bem a câmara: não se mexe, e diz-se a quem vai ver. */
export const tremeSemRemedio = (e: Estabilizacao): boolean => e.qualidade !== "boa" && e.tremor >= TREMOR_QUE_SE_VE;
/** O que se escolhe sozinho para este plano. */
export const nivelPara = (e: Estabilizacao): Nivel | null => (!treme(e) ? null : e.tremor >= TREMOR_FORTE ? "forte" : "suave");

export const comNivel = (e: Estabilizacao, nivel: Nivel | null, por: "ia" | "davi") => (i: ImagemDoClip): ImagemDoClip => ({
  ...i,
  estabilizar: { ...e, ligada: nivel !== null, forca: NIVEIS.find((n) => n.id === nivel)?.forca ?? e.forca, por },
});

/** Os planos que falta medir (`imagensSeguidas`). O que o Davi já escolheu, ligado ou desligado, fica como está. */
export const porMedir = (p: Projecto, planos: { clips: Clip[]; visto: Clip }[]) =>
  planos.filter(({ clips, visto }) => {
    const medidas = clips.map((c) => medidaDe(imagemDoClip(p, c.id), visto));
    if (medidas.some((e) => e?.por === "davi")) return false;
    // Os que ficaram «fraca» medem-se outra vez: até 23/12/2026 também contavam os segundos em que se pegava na câmara.
    return visto.saida_ms - visto.entrada_ms <= MAXIMO_EM_TODOS_MS && !medidas.every((e) => e && e.qualidade === "boa" && cobreOPlano(e, visto));
  });

/** O que se vê, e não o que se ouve: um plano por cima da voz muda de bocado sem que a fala mexa. */
const jaSeVia = (antes: Projecto, id: string, { bruto_id, entrada_ms, saida_ms }: Clip) =>
  imagensSeguidas(antes).some((x) => x.clips.some((c) => c.id === id) && x.visto.bruto_id === bruto_id && x.visto.entrada_ms <= entrada_ms && x.visto.saida_ms >= saida_ms);

/**
 * Os que cresceram desde `antes` para fora do que se mediu (destapou-se quem fala): o resto ficava a tremer. Só os que estão estabilizados, ou que
 * a IA viu e não tremiam; um plano por medir continua por medir.
 */
export const cresceram = (antes: Projecto, p: Projecto): { clip_id: string; visto: Clip; e: Estabilizacao }[] =>
  imagensSeguidas(p).flatMap(({ clips: [c], visto }) => {
    const e = medidaDe(imagemDoClip(p, c.id), visto);
    if (!e || cobreOPlano(e, visto) || jaSeVia(antes, c.id, visto)) return [];
    return e.ligada || (e.por === "ia" && visto.saida_ms - visto.entrada_ms <= MAXIMO_EM_TODOS_MS) ? [{ clip_id: c.id, visto, e }] : [];
  });
/** Com a medida nova. O que o Davi escolheu fica; o que a IA escolheu escolhe-se outra vez. */
export const comMedidaNova = (p: Projecto, clipId: string, era: Estabilizacao, e: Estabilizacao): Projecto =>
  comMedida(p, clipId, era.por === "ia" ? comNivel(e, nivelPara(e), "ia") : (i) => ({ ...i, estabilizar: { ...e, ligada: era.ligada, forca: era.forca, por: era.por } }));

/** A mesma medida em todos os lados do plano deste clip. */
export const comMedida = (p: Projecto, clipId: string, f: (i: ImagemDoClip) => ImagemDoClip): Projecto =>
  (imagensSeguidas(p).find((x) => x.clips.some((c) => c.id === clipId))?.clips ?? [{ id: clipId }]).reduce<Projecto>((q, c) => comImagem(q, c.id, f), p);

/** Guarda o que se mediu; fica ligado só nos que tremem. Os que entretanto saíram ou mudaram de bruto não contam. */
export const comMedidos = (p: Projecto, medidos: { clip_id: string; e: Estabilizacao }[], existe: (id: string, bruto: string) => boolean, por: "ia" | "davi"): Projecto =>
  medidos.filter((x) => existe(x.clip_id, x.e.bruto_id)).reduce((q, x) => comMedida(q, x.clip_id, comNivel(x.e, nivelPara(x.e), por)), p);

// ── A tocar no visor ──

/** A correcção de cada fotograma do bruto: instante (ms) e a transformação do vídeo para o plano. */
export type Correccao = [number, ...Plana];

const depois = (a: Plana, b: Plana): Plana => [
  a[0] * b[0] + a[1] * b[3], a[0] * b[1] + a[1] * b[4], a[0] * b[2] + a[1] * b[5] + a[2],
  a[3] * b[0] + a[4] * b[3], a[3] * b[1] + a[4] * b[4], a[3] * b[2] + a[4] * b[5] + a[5],
];
const inversa = ([a, b, c, d, e, f]: Plana): Plana => {
  const det = a * e - b * d;
  return [e / det, -b / det, (b * f - e * c) / det, -d / det, a / det, (d * c - a * f) / det];
};
const plana = (c: Correccao): Plana => [c[1], c[2], c[3], c[4], c[5], c[6]];

/**
 * A tocar, o vídeo pode mostrar o fotograma ao lado do que o relógio diz, e com a correcção de outro a imagem tremia mais do
 * que sem ela. Troca-se pela do que lá está (`visto_ms`); longe demais, o vídeo ainda está a chegar e fica como estava.
 */
export function acertarAoVisto(q: Quadro, correccoes: Correccao[], esperada: number, visto_ms: number): Quadro {
  const de = correccoes[esperada];
  if (!de || !q.base || !Number.isFinite(visto_ms) || Math.abs(visto_ms - de[0]) > 250) return q;
  let i = esperada;
  while (i > 0 && correccoes[i][0] > visto_ms + 0.5) i--;
  while (i + 1 < correccoes.length && correccoes[i + 1][0] <= visto_ms + 0.5) i++;
  if (i === esperada) return q;
  const troca = depois(plana(correccoes[i]), inversa(plana(de)));
  const base = depois(troca, q.base);
  const daMascara = depois(inversa(q.base), base);
  return {
    ...q,
    base,
    rasto: q.rasto && { ...q.rasto, de: depois(troca, q.rasto.de) },
    separacao: q.separacao && { ...q.separacao, m: depois(q.separacao.m as Plana, daMascara) },
  };
}
