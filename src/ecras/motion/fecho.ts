// O cartão com a marca no fim do vídeo, quando é a montagem que o põe: em que vídeos, e com que logótipo. Só funções puras.
import type { Projecto } from "../corte/projecto";

/**
 * Ainda ninguém lhe tocou. Posto pela montagem e desligado pelo Davi, já tem desenho: não volta sozinho.
 */
export function fechoPorTocar(p: Projecto): boolean {
  const f = p.motion.fecho;
  return !f.ligado && f.desenho === null && f.imagem === null && f.logo_id === null && f.texto.trim() === "" && f.texto_2.trim() === "";
}

/** O cartão é branco: o logótipo tem de se ver em cima dele, e sem trazer um quadrado de outra cor atrás. `dados` é RGBA. */
export function serveNoCartao(dados: ArrayLike<number>, largura: number, altura: number): boolean {
  /** A luz do ponto já em cima do branco, 0 a 255. */
  const luz = (x: number, y: number) => {
    const i = (y * largura + x) * 4;
    const alfa = dados[i + 3] / 255;
    return (0.2126 * dados[i] + 0.7152 * dados[i + 1] + 0.0722 * dados[i + 2]) * alfa + 255 * (1 - alfa);
  };
  const cantos = [[0, 0], [largura - 1, 0], [0, altura - 1], [largura - 1, altura - 1]] as const;
  if (cantos.some(([x, y]) => luz(x, y) < 248)) return false;
  let tinta = 0;
  for (let y = 0; y < altura; y++) for (let x = 0; x < largura; x++) if (luz(x, y) < 200) tinta++;
  return tinta >= 0.01 * largura * altura;
}
