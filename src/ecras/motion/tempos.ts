// F4 · Quando e como se vê cada elemento do Motion. As mesmas contas de src-tauri/src/motion/mod.rs: quem mudar aqui
// muda lá, senão o visor deixa de mostrar o que sai.
import type { ElementoMotion, Projecto } from "../corte/projecto";

export const TRANSICAO_MS = 400;
/** Quanto sobe ao entrar, em parte da altura do quadro. */
const SUBIDA = 40 / 1920;
export const MINIMO_MS = 2 * TRANSICAO_MS;

export interface Camada {
  imagem: string;
  inicio_ms: number;
  fim_ms: number;
  fecho: boolean;
}

export const fechoMs = (p: Projecto) => (p.motion?.fecho.ligado ? Math.max(0, p.motion.fecho.duracao_ms) : 0);

export function camadasDoMotion(p: Projecto, clipsMs: number): Camada[] {
  if (!p.motion || clipsMs <= 0) return [];
  const { abertura, nome, fecho } = p.motion;
  const doVideo = [abertura, nome].flatMap((e: ElementoMotion) => {
    const inicio_ms = Math.max(0, e.inicio_ms);
    const fim_ms = Math.min(clipsMs, inicio_ms + e.duracao_ms);
    return e.ligado && e.imagem && fim_ms - inicio_ms >= MINIMO_MS ? [{ imagem: e.imagem, inicio_ms, fim_ms, fecho: false }] : [];
  });
  const noFim = fechoMs(p) > 0 && fecho.imagem
    ? [{ imagem: fecho.imagem, inicio_ms: clipsMs, fim_ms: clipsMs + fechoMs(p), fecho: true }]
    : [];
  return [...doVideo, ...noFim];
}

/** Opacidade e subida (em % da altura) neste instante; `null` = não se vê. */
export function aparencia(c: Camada, t: number): { opacidade: number; subida: number } | null {
  if (t < c.inicio_ms || t > c.fim_ms) return null;
  const entrada = Math.min(1, (t - c.inicio_ms) / TRANSICAO_MS);
  const saida = c.fecho ? 1 : Math.min(1, (c.fim_ms - t) / TRANSICAO_MS);
  return { opacidade: Math.min(entrada, saida), subida: c.fecho ? 0 : 100 * SUBIDA * (1 - entrada) ** 3 };
}
