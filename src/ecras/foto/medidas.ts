// As medidas de uma imagem por destino, e a conta das formas.
import type { Chave } from "../../lingua/textos";
import type { Limites } from "./tipos";

export interface Medida {
  id: "story" | "post" | "quadrado" | "deitada";
  nome: Chave;
  largura: number;
  altura: number;
}

export const MEDIDAS: Medida[] = [
  { id: "story", nome: "f.medida.story", largura: 1080, altura: 1920 },
  { id: "post", nome: "f.medida.post", largura: 1080, altura: 1350 },
  { id: "quadrado", nome: "f.medida.quadrado", largura: 1080, altura: 1080 },
  { id: "deitada", nome: "f.medida.deitada", largura: 1920, altura: 1080 },
];
const medida = (id: Medida["id"]) => MEDIDAS.find((m) => m.id === id) as Medida;

/** O destino «livre»: site, email, impressos, YouTube. Não há uma forma certa, e o Hub não a diz. */
export const LIVRE = "livre";
export const semForma = (destinos: string[]) => destinos.length > 0 && destinos.every((d) => d === LIVRE);

/** Para onde vai uma imagem. O `destinosDaPeca` do Início é para vídeo: lá, o Instagram é «reels» e o YouTube «shorts». */
export function destinosDaImagem(p: { tipo_codigo: string | null; redes: string[]; destino: string | null }): string[] {
  if (p.tipo_codigo === "stories") return ["stories"];
  if (!p.redes.length) return p.destino && p.destino !== "redes_sociais" ? [LIVRE] : [];
  return [...new Set(p.redes.map((r) => ({ tiktok: "tiktok", youtube: LIVRE })[r.toLowerCase()] ?? "post"))];
}

/** A medida em que uma peça de imagem começa. */
export function medidaDaPeca(destinos: string[]): Medida {
  if (destinos.includes("stories")) return medida("story");
  if (semForma(destinos)) return medida("deitada");
  const soVerticais = destinos.length > 0 && destinos.every((d) => d === "tiktok" || d === LIVRE);
  return medida(soVerticais ? "story" : "post");
}

/** Meio por cento de folga: 1080×1919 ainda é um story. */
export const mesmaForma = (l1: number, a1: number, l2: number, a2: number) => Math.abs(l1 / a1 / (l2 / a2) - 1) <= 0.005;

export const eStory = (l: number, a: number) => mesmaForma(l, a, 1080, 1920);

/** A moldura maior com esta forma que cabe no documento, ao centro. `forma` = largura/altura; `null` é o documento inteiro. */
export function molduraDoRecorte(largura: number, altura: number, forma: number | null): Limites {
  if (!forma) return [0, 0, largura, altura];
  const l = Math.min(largura, Math.round(altura * forma));
  const a = Math.min(altura, Math.round(l / forma));
  return [Math.round((largura - l) / 2), Math.round((altura - a) / 2), l, a];
}

/** Quantos píxeis da imagem por píxel da tela: o maior inteiro que ainda enche o ecrã, e o que cabe num canvas. */
export function reducao(zoom: number, densidade: number, maiorLado: number): number {
  const peloZoom = Math.floor(1 / Math.max(zoom * densidade, 1e-6) + 1e-6);
  return Math.min(256, Math.max(1, peloZoom, Math.ceil(maiorLado / 8192)));
}

export const QUADRADO = 512;
/** Os quadrados da tela (coluna, linha) que um rectângulo da imagem toca. `r` é x0, y0, x1, y1. */
export function quadrados(r: [number, number, number, number], f: number, largura: number, altura: number): [number, number][] {
  const lado = QUADRADO * f;
  const [x0, y0, x1, y1] = [Math.max(0, r[0]), Math.max(0, r[1]), Math.min(largura, r[2]), Math.min(altura, r[3])];
  const v: [number, number][] = [];
  if (x1 <= x0 || y1 <= y0) return v;
  for (let j = Math.floor(y0 / lado); j * lado < y1; j++) for (let i = Math.floor(x0 / lado); i * lado < x1; i++) v.push([i, j]);
  return v;
}
