// F4 · Que projecto recebe a capa. O Início não sabe onde está o projecto de uma peça; quem sabe é o Montar, que
// guarda neste computador o caminho do .hnestudio de cada peça (e o último projecto aberto).
import type { PecaNaFila } from "../base/tipos";

// As mesmas chaves de montar/abrirProjecto.ts e inicio/guardado.ts.
const CHAVE_PECAS = "hn-estudio.corte.projectos-das-pecas";
const CHAVE_ULTIMO = "hn-estudio.corte.ultimo-projecto";

/** O projecto da peça; sem peça escolhida, o último aberto no Montar. Uma peça sem projecto não usa o de outra. */
export function caminhoDoProjecto(peca: PecaNaFila | null): string | null {
  if (peca?.projecto) return peca.projecto;
  try {
    if (!peca) return localStorage.getItem(CHAVE_ULTIMO);
    const mapa = JSON.parse(localStorage.getItem(CHAVE_PECAS) ?? "{}") as Record<string, unknown>;
    const caminho = mapa[peca.id];
    return typeof caminho === "string" && caminho ? caminho : null;
  } catch {
    return null;
  }
}

export interface ProjectoDaCapa {
  id: string;
  caminho: string;
  titulo: string;
}
