// Ritmo · contas do som profissional no ecrã: a curva do equalizador, igual à dos filtros do ffmpeg que o Rust usa
// (src-tauri/src/corte/som.rs · `equalizador`). Sem React nem Tauri (testes/som.test.ts).
import type { Pista } from "../corte/projecto";

export const BANDAS = [
  { hz: 90, nome: "Graves" },
  { hz: 350, nome: "Corpo" },
  { hz: 2500, nome: "Presença" },
  { hz: 9000, nome: "Brilho" },
] as const;
export const GANHO_MAXIMO = 12;

export const PISTA_NEUTRA: Pista = { eq: [0, 0, 0, 0], comp: 0, ess: 0, eco: 0 };
export const neutra = (p?: Pista) => !p || (p.eq.every((g) => g === 0) && p.comp === 0 && p.ess === 0 && p.eco === 0);

const TAXA = 48_000;
const Q = 0.707;

/** Ganho (dB) de uma banda numa frequência: prateleira nas pontas, sino no meio (fórmulas de R. Bristow-Johnson). */
function ganhoDaBanda(i: number, g: number, hz: number): number {
  if (g === 0) return 0;
  const A = 10 ** (g / 40);
  const w0 = (2 * Math.PI * BANDAS[i].hz) / TAXA;
  const c = Math.cos(w0);
  const alfa = Math.sin(w0) / (2 * Q);
  const r = 2 * Math.sqrt(A) * alfa;
  // b0 b1 b2 a0 a1 a2. A prateleira do brilho é a dos graves ao espelho.
  const s = i === 0 ? 1 : -1;
  const f =
    i === 1 || i === 2
      ? [1 + alfa * A, -2 * c, 1 - alfa * A, 1 + alfa / A, -2 * c, 1 - alfa / A]
      : [
          A * (A + 1 - s * (A - 1) * c + r),
          s * 2 * A * (A - 1 - s * (A + 1) * c),
          A * (A + 1 - s * (A - 1) * c - r),
          A + 1 + s * (A - 1) * c + r,
          -s * 2 * (A - 1 + s * (A + 1) * c),
          A + 1 + s * (A - 1) * c - r,
        ];
  const w = (2 * Math.PI * hz) / TAXA;
  const modulo2 = (b0: number, b1: number, b2: number) =>
    (b0 + b1 * Math.cos(w) + b2 * Math.cos(2 * w)) ** 2 + (b1 * Math.sin(w) + b2 * Math.sin(2 * w)) ** 2;
  return 10 * Math.log10(modulo2(f[0], f[1], f[2]) / modulo2(f[3], f[4], f[5]));
}

export const ganhoEm = (eq: Pista["eq"], hz: number) => eq.reduce((t, g, i) => t + ganhoDaBanda(i, g, hz), 0);

const [HZ_MIN, HZ_MAX] = [30, 18_000];
/** Posição (0 a 1) de uma frequência no gráfico, em escala logarítmica, e o contrário. */
export const xDe = (hz: number) => Math.log(hz / HZ_MIN) / Math.log(HZ_MAX / HZ_MIN);
export const hzDe = (x: number) => HZ_MIN * (HZ_MAX / HZ_MIN) ** x;
