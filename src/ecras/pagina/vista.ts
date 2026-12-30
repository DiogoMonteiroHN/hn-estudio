// A janela por onde se vê o documento, sem rotação. A mesma conta está em motor-pagina/src/vista.rs.
import type { Caixa, Folha, Ponto, Vista } from "./tipos";
import { emMm, emPt, PT_POR_MM } from "../vetor/vista.ts";

export { emMm, emPt, PT_POR_MM };
export const ZOOM_MIN = 0.05;
export const ZOOM_MAX = 40;
/** A 100 % um centímetro no papel mede um centímetro num ecrã normal. */
export const REAL = 96 / 72;

export const VISTA: Vista = {
  x: 0, y: 0, zoom: 1, largura: 800, altura: 600, densidade: 1, fundo: [233, 233, 233], modo: "normal",
  guias: true, molduras: true, ligacoes: false, ocultos: false, linhasDeBase: false, grelha: false,
  guiasInteligentes: true, encaixarNasGuias: true, encaixarNaGrelha: false, guiasTrancadas: false,
};

export const aoDocumento = (v: Vista, x: number, y: number): Ponto => [v.x + x / v.zoom, v.y + y / v.zoom];
/** Arrasta a vista: o que está debaixo do rato vai com ele. */
export const arrastada = (v: Vista, dx: number, dy: number): Vista => ({ ...v, x: v.x - dx / v.zoom, y: v.y - dy / v.zoom });
const dentro = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
/** Aproxima ou afasta; o ponto do documento em (x, y) fica no mesmo sítio do ecrã. */
export function aproximada(v: Vista, zoom: number, x = v.largura / 2, y = v.altura / 2): Vista {
  const z = dentro(zoom);
  return { ...v, zoom: z, x: v.x + x / v.zoom - x / z, y: v.y + y / v.zoom - y / z };
}
/** Um rectângulo do documento inteiro na janela, ao centro. */
export function ajustada(v: Vista, [x0, y0, x1, y1]: Caixa, margem = 36): Vista {
  const zoom = dentro(Math.min((v.largura - margem * 2) / Math.max(x1 - x0, 1), (v.altura - margem * 2) / Math.max(y1 - y0, 1)));
  return { ...v, zoom, x: (x0 + x1) / 2 - v.largura / 2 / zoom, y: (y0 + y1) / 2 - v.altura / 2 / zoom };
}
/** A folha que está à frente: a que está mais perto do meio do ecrã. */
export function folhaAVista(folhas: Folha[], v: Vista): number {
  const [x, y] = aoDocumento(v, v.largura / 2, v.altura / 2);
  const longe = ([x0, y0, x1, y1]: Caixa) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));
  return folhas.reduce((melhor, f, i) => (longe(f.caixa) < longe(folhas[melhor].caixa) ? i : melhor), 0);
}
/** O ponto da mesa (onde as folhas estão umas por baixo das outras) nas medidas da própria folha. */
export const naFolha = (f: Folha, [x, y]: Ponto): Ponto => [x - f.origem[4], y - f.origem[5]];
