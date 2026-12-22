// Imagem · Visuais prontos: conjuntos de rodas, curva e acabamento. São ajustes como os outros: em Profissional vê-se e
// muda-se cada um. Só funções puras.
import type { ImagemDoClip, Ponto, Rodas } from "../corte/projecto";

export type Zona = keyof Rodas;
const ANGULOS = [0, (2 * Math.PI) / 3, (4 * Math.PI) / 3];
const limpo = (x: number) => Math.round(Math.max(-1, Math.min(1, x)) * 1000) / 1000;

/** Uma roda guarda R, G e B; no ecrã é um ponto dentro de um círculo (vermelho à direita, verde e azul a 120°). */
export const daRoda = (x: number, y: number, brilho: number): [number, number, number, number] => {
  const [r, g, b] = ANGULOS.map((a) => limpo(x * Math.cos(a) + y * Math.sin(a)));
  return [r, g, b, limpo(brilho)];
};
export function naRoda(z: [number, number, number, number]): [number, number] {
  const soma = (f: (a: number) => number) => (2 / 3) * ANGULOS.reduce((s, a, i) => s + z[i] * f(a), 0);
  return [soma(Math.cos), soma(Math.sin)];
}

export const RODAS_NEUTRAS: Rodas = { sombras: [0, 0, 0, 0], meios: [0, 0, 0, 0], luzes: [0, 0, 0, 0] };

type Ajustes = Pick<ImagemDoClip, "rodas" | "curvas" | "nitidez" | "cantos" | "grao">;
const visual = (rodas: Partial<Rodas>, curva: Ponto[], acabamento: Partial<Ajustes>): Ajustes => ({
  rodas: { ...RODAS_NEUTRAS, ...rodas },
  curvas: [curva, [], [], []],
  nitidez: 0,
  cantos: 0,
  grao: 0,
  ...acabamento,
});

export interface Visual {
  id: string;
  nome: string;
  frase: string;
  ajustes: Ajustes;
}

export const VISUAIS: Visual[] = [
  { id: "natural", nome: "Natural", frase: "A cor da câmara", ajustes: { rodas: null, curvas: [[], [], [], []], nitidez: 0, cantos: 0, grao: 0 } },
  { id: "quente", nome: "Quente", frase: "Luz de fim de tarde", ajustes: visual({ meios: daRoda(0.16, 0.12, 0.06), luzes: daRoda(0.12, 0.1, 0) }, [], {}) },
  {
    id: "cinema",
    nome: "Cinema",
    frase: "Sombras frias, cantos escuros",
    ajustes: visual({ sombras: daRoda(-0.12, -0.2, -0.06), luzes: daRoda(0.2, 0.14, 0.08) }, [[0, 0.03], [0.25, 0.2], [0.5, 0.5], [0.75, 0.8], [1, 0.97]], { cantos: 22 }),
  },
  {
    id: "revista",
    nome: "Revista",
    frase: "Claro, vivo e nítido",
    ajustes: visual({ luzes: daRoda(0, 0, 0.16) }, [[0, 0], [0.25, 0.2], [0.5, 0.55], [0.75, 0.84], [1, 1]], { nitidez: 30 }),
  },
];

const chave = (a: Ajustes) =>
  JSON.stringify([
    a.rodas && Object.values(a.rodas).flat().some((x) => x !== 0) ? [a.rodas.sombras, a.rodas.meios, a.rodas.luzes] : null,
    a.curvas.map((c) => (c.every(([x, y]) => x === y) ? [] : c)),
    a.nitidez,
    a.cantos,
    a.grao,
  ]);

/** O visual que este clip tem, ou `null` se já foi mexido à mão. */
export const visualDe = (i: ImagemDoClip | null): string | null =>
  VISUAIS.find((v) => chave(v.ajustes) === (i ? chave(i) : chave(VISUAIS[0].ajustes)))?.id ?? null;

/** Troca as rodas, as curvas e o acabamento; «mudar só uma cor» e os efeitos ficam como estavam. */
export const comVisual = (i: ImagemDoClip, id: string): ImagemDoClip => ({ ...i, ...structuredClone(VISUAIS.find((v) => v.id === id)!.ajustes) });

/** Cores prontas para «mudar só uma cor». */
export const CORES_PRONTAS = [
  { id: "vermelho", nome: "Vermelho", centro: 352, largura: 16, minimo: 0.35 },
  { id: "rosa", nome: "Rosa", centro: 330, largura: 18, minimo: 0.2 },
  { id: "pele", nome: "Pele", centro: 20, largura: 14, minimo: 0.15 },
  { id: "verde", nome: "Verde", centro: 150, largura: 40, minimo: 0.15 },
] as const;

// ── Curvas ──
export const CANTOS_DA_CURVA: Ponto[] = [[0, 0], [0.25, 0.25], [0.5, 0.5], [0.75, 0.75], [1, 1]];

/** O valor da curva em `x`: só para a desenhar. A conta que vai para o vídeo é a de `imagem/tabelas.rs`, igual a esta. */
export function valorDaCurva(pontos: Ponto[], x: number): number {
  const p = [...pontos].sort((a, b) => a[0] - b[0]).filter((q, i, l) => i === 0 || q[0] - l[i - 1][0] >= 1e-6);
  const n = p.length;
  if (n < 2) return x;
  if (x <= p[0][0]) return p[0][1];
  if (x >= p[n - 1][0]) return p[n - 1][1];
  const h = (i: number) => p[i + 1][0] - p[i][0];
  const d = (i: number) => (p[i + 1][1] - p[i][1]) / h(i);
  const declive = (i: number) => {
    if (i === 0) return d(0);
    if (i === n - 1) return d(n - 2);
    if (d(i - 1) * d(i) <= 0) return 0;
    const [a, b] = [2 * h(i) + h(i - 1), h(i) + 2 * h(i - 1)];
    return (a + b) / (a / d(i - 1) + b / d(i));
  };
  const i = p.findIndex((q, k) => k < n - 1 && x < p[k + 1][0]);
  const t = (x - p[i][0]) / h(i);
  return (
    (2 * t ** 3 - 3 * t ** 2 + 1) * p[i][1] + (t ** 3 - 2 * t ** 2 + t) * h(i) * declive(i) +
    (3 * t ** 2 - 2 * t ** 3) * p[i + 1][1] + (t ** 3 - t ** 2) * h(i) * declive(i + 1)
  );
}
