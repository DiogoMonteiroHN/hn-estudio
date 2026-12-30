// A janela por onde se vê o documento: aproximar, arrastar, ajustar e passar de píxeis a pontos. A mesma conta está em
// motor-vetor/src/vista.rs.
import type { Ponto, Vista } from "./tipos";

export const ZOOM_MIN = 0.01;
export const ZOOM_MAX = 640;
export const PT_POR_MM = 72 / 25.4;
export const emMm = (pt: number) => pt / PT_POR_MM;
export const emPt = (mm: number) => mm * PT_POR_MM;

export const VISTA: Vista = {
  x: 0, y: 0, zoom: 1, rotacao: 0, largura: 800, altura: 600, densidade: 1, fundo: [233, 233, 233],
  contornos: false, pranchetas: true, guias: true, guiasInteligentes: true, grelha: false, encaixarNaGrelha: false, encaixarNoPixel: false,
  encaixarNoPonto: true, encaixarNoTexto: false, previsaoEmPixeis: false, caixa: true, cantos: true, contornosDaSeleccao: true, soAPrancheta: false, prancheta: 0,
};

/** Um risco por centímetro, dividido em milímetros: o mesmo a que o motor encaixa (motor-vetor/src/motor.rs). */
export const GRELHA = { espaco: 10 * PT_POR_MM, partes: 10 };

const rodado = (v: Vista, x: number, y: number): Ponto => {
  const r = (-v.rotacao * Math.PI) / 180;
  return [(x * Math.cos(r) - y * Math.sin(r)) / v.zoom, (x * Math.sin(r) + y * Math.cos(r)) / v.zoom];
};
export const aoDocumento = (v: Vista, x: number, y: number): Ponto => {
  const [dx, dy] = rodado(v, x, y);
  return [v.x + dx, v.y + dy];
};
export const aoEcra = (v: Vista, x: number, y: number): Ponto => {
  const r = (v.rotacao * Math.PI) / 180;
  const [dx, dy] = [(x - v.x) * v.zoom, (y - v.y) * v.zoom];
  return [dx * Math.cos(r) - dy * Math.sin(r), dx * Math.sin(r) + dy * Math.cos(r)];
};
/** Arrasta a vista: o que está debaixo do rato vai com ele. */
export const arrastada = (v: Vista, dx: number, dy: number): Vista => {
  const [x, y] = rodado(v, dx, dy);
  return { ...v, x: v.x - x, y: v.y - y };
};
/** Roda a vista à volta do centro do ecrã. */
export function rodada(v: Vista, graus: number): Vista {
  const rotacao = ((((graus + 180) % 360) + 360) % 360) - 180;
  const [cx, cy] = [v.largura / 2, v.altura / 2];
  const [px, py] = aoDocumento(v, cx, cy);
  const [dx, dy] = rodado({ ...v, rotacao }, cx, cy);
  return { ...v, rotacao, x: px - dx, y: py - dy };
}
/** Aproxima ou afasta; o ponto do documento em (x, y) fica no mesmo sítio do ecrã. */
export function aproximada(v: Vista, zoom: number, x = v.largura / 2, y = v.altura / 2): Vista {
  const novo = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom));
  const [px, py] = aoDocumento(v, x, y);
  const [dx, dy] = rodado({ ...v, zoom: novo }, x, y);
  return { ...v, zoom: novo, x: px - dx, y: py - dy };
}
/** Um rectângulo do documento (x0, y0, x1, y1) inteiro na janela, ao centro. */
export function ajustada(v: Vista, [x0, y0, x1, y1]: [number, number, number, number], margem = 48): Vista {
  const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.min((v.largura - margem * 2) / Math.max(x1 - x0, 1), (v.altura - margem * 2) / Math.max(y1 - y0, 1))));
  const n = { ...v, zoom, rotacao: 0 };
  return { ...n, x: (x0 + x1) / 2 - v.largura / 2 / zoom, y: (y0 + y1) / 2 - v.altura / 2 / zoom };
}
