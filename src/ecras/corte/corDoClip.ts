// F1 · A cor de um clip no visor: a MESMA conta de src-tauri/src/corte/cor.rs («Ajuste de cor de um clip»).
// Uma curva por canal e uma matriz de saturação, que é o que um filtro SVG faz sem se inventar nada. Só funções puras
// (testes/cor.test.ts compara os valores com os do Rust).
import type { AjusteDeCor } from "./projecto";

export const COR_NEUTRA: AjusteDeCor = { exposicao: 0, contraste: 1, temperatura: 0, tinta: 0, saturacao: 1 };

/** Os cursores do ecrã: limites (os do Rust), passo e o que não muda nada. */
export const CONTROLOS: { chave: keyof AjusteDeCor; nome: string; min: number; max: number; passo: number; pontas: [string, string] }[] = [
  { chave: "exposicao", nome: "Exposição", min: -2, max: 2, passo: 0.05, pontas: ["mais escuro", "mais claro"] },
  { chave: "contraste", nome: "Contraste", min: 0.5, max: 1.5, passo: 0.01, pontas: ["mais suave", "mais forte"] },
  { chave: "temperatura", nome: "Temperatura", min: -100, max: 100, passo: 1, pontas: ["mais fria", "mais quente"] },
  { chave: "tinta", nome: "Tinta", min: -100, max: 100, passo: 1, pontas: ["mais verde", "mais magenta"] },
  { chave: "saturacao", nome: "Saturação", min: 0, max: 2, passo: 0.01, pontas: ["sem cor", "mais cor"] },
];

export const eNeutra = (c: AjusteDeCor | null | undefined): boolean => !c || CONTROLOS.every(({ chave }) => c[chave] === COR_NEUTRA[chave]);

const LUMA = [0.2126, 0.7152, 0.0722];
const PIVO = 0.4090077289;
const TEMPERATURA_STOPS = 0.35;
const TINTA_STOPS = 0.25;
const JOELHO = 0.6;

const linear = (v: number) => (v < 0.081 ? v / 4.5 : ((v + 0.099) / 1.099) ** (1 / 0.45));
const sinal = (l: number) => {
  const x = Math.min(1, Math.max(0, l));
  return x < 0.018 ? 4.5 * x : 1.099 * x ** 0.45 - 0.099;
};

function ganhos(a: AjusteDeCor): number[] {
  const t = (a.temperatura / 100) * TEMPERATURA_STOPS;
  const g = [2 ** t, 2 ** ((-a.tinta / 100) * TINTA_STOPS), 2 ** -t];
  const luma = g.reduce((s, x, i) => s + x * LUMA[i], 0);
  return g.map((x) => (x * 2 ** a.exposicao) / luma);
}

function expor(l: number, g: number): number {
  const y = l * g;
  if (g <= 1 || y <= JOELHO) return y;
  const sobra = y - JOELHO;
  return JOELHO + sobra / (1 + sobra * (1 / (1 - JOELHO) - 1 / (g - JOELHO)));
}

const contrastar = (v: number, c: number) =>
  v <= PIVO ? PIVO * (v / PIVO) ** c : 1 - (1 - PIVO) * ((1 - v) / (1 - PIVO)) ** c;

/** A curva dos três canais, para um valor de sinal 0–1. */
export const curva = (a: AjusteDeCor, v: number): number[] =>
  ganhos(a).map((g) => contrastar(Math.min(1, Math.max(0, sinal(expor(linear(v), g)))), a.contraste));

/** Matriz da saturação (linhas = canal de saída). */
export const matriz = (a: AjusteDeCor): number[][] =>
  [0, 1, 2].map((i) => LUMA.map((l, j) => (1 - a.saturacao) * l + (i === j ? a.saturacao : 0)));

/** Os valores para o filtro SVG: `tableValues` de cada canal (256 pontos) e os `values` da feColorMatrix. */
export function valoresDoFiltro(a: AjusteDeCor): { tabelas: string[]; matriz: string } {
  const pontos = Array.from({ length: 256 }, (_, i) => curva(a, i / 255));
  return {
    tabelas: [0, 1, 2].map((k) => pontos.map((p) => p[k].toFixed(5)).join(" ")),
    matriz: [...matriz(a).map((l) => `${l.map((x) => x.toFixed(6)).join(" ")} 0 0`), "0 0 0 1 0"].join(" "),
  };
}
