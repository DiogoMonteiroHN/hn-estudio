// As imagens por segundo do vídeo final. Seguem o que se filmou, quando o destino aceita: com brutos a 25 ou 50, um vídeo a 30
// repetia imagens e o movimento tremia. Só funções puras.
import { predefinicao } from "../base/destinos.ts";
import type { Bruto, Destino, Projecto } from "./projecto";

export const CADENCIAS = [25, 30] as const;
export type Cadencia = (typeof CADENCIAS)[number];

/** A cadência que serve este bruto; `null` se não se sabe a dele. */
export function daCamara(b: Bruto): Cadencia | null {
  const { fps_num: n, fps_den: d } = b.media;
  if (!n || !d) return null;
  const v = n / d;
  return Math.abs(v - 25) < 0.1 || Math.abs(v - 50) < 0.1 ? 25 : 30;
}

/** Quanto tempo de vídeo há de cada cadência. */
function tempos(brutos: Bruto[]): Record<Cadencia, number> {
  const t = { 25: 0, 30: 0 };
  for (const b of brutos) {
    const c = daCamara(b);
    if (c) t[c] += b.media.duracao_ms;
  }
  return t;
}

const aceita25 = (codigo: string) => Boolean(predefinicao(codigo)?.aceita25);

export function cadenciaCerta(brutos: Bruto[], codigo: string): Cadencia {
  const t = tempos(brutos);
  return aceita25(codigo) && t[25] > t[30] ? 25 : 30;
}

const com = (p: Projecto, fps: number): Projecto => (p.destino.fps === fps ? p : { ...p, destino: { ...p.destino, fps } });

/** Depois de entrarem brutos. Um projecto antigo, um já com cortes ou o que o Davi escolheu ficam como estão. */
export function cadenciaAoImportar(p: Projecto): Projecto {
  const comecado = p.linha_do_tempo.faixas.some((f) => f.tipo === "video" && f.clips.length > 0);
  return p.cadencia_por === "auto" && !comecado ? com(p, cadenciaCerta(p.brutos, p.destino.codigo)) : p;
}

/** Outro destino: o que o Davi escolheu mantém-se, se lá se aceitar. */
export function mudarDestino(p: Projecto, destino: Destino): Projecto {
  const novo = { ...p, destino: { ...destino, fps: p.destino.fps } };
  if (p.cadencia_por === "auto") return com(novo, cadenciaCerta(p.brutos, destino.codigo));
  return p.destino.fps === 25 && !aceita25(destino.codigo) ? com(novo, 30) : novo;
}

/** Para o desfazer: entretanto pode ter-se mudado de destino para um que não aceita 25. */
export const porCadencia = (p: Projecto, x: { fps: number; por: string } | undefined): Projecto =>
  x ? { ...com(p, x.fps === 25 && !aceita25(p.destino.codigo) ? 30 : x.fps), cadencia_por: x.por } : p;

export const escolherCadencia = (p: Projecto, fps: Cadencia): Projecto => ({ ...com(p, fps), cadencia_por: "davi" });

/** Para trocar num toque no Entregar: a outra cadência que este vídeo pode ter; `null` se não há escolha a fazer. */
export function outraCadencia(p: Projecto): Cadencia | null {
  if (p.destino.fps === 25) return 30;
  return cadenciaCerta(p.brutos, p.destino.codigo) === 25 ? 25 : null;
}

/** O que se diz ao Davi: a cadência com que sai, e porquê. */
export function fraseDaCadencia(p: Projecto): string {
  const { fps, codigo, nome } = p.destino;
  const t = tempos(p.brutos);
  const sai = `Sai a ${String(fps).replace(".", ",")} imagens por segundo`;
  if (t[25] + t[30] === 0) return `${sai}.`;
  const filmado: Cadencia = t[25] > t[30] ? 25 : 30;
  if (t[25] > 0 && t[30] > 0) return fps === filmado ? `${sai}, como a maior parte do que se filmou. O resto acerta-se a essa cadência.` : `${sai}. A maior parte foi filmada para ${filmado}: o movimento pode tremer um pouco.`;
  if (fps === filmado) return `${sai}, como foi filmado.`;
  if (filmado === 25 && !aceita25(codigo)) return `${sai}: não encontrámos escrito que ${nome} aceite 25. Foi filmado a 25 ou 50, e o movimento pode tremer um pouco.`;
  return `${sai}. Foi filmado para ${filmado}: o movimento pode tremer um pouco.`;
}
