// F4 · Que projecto recebe a capa. O Início não sabe onde está o projecto de uma peça; quem sabe é o Corte, que
// guarda neste computador o caminho do .hnestudio de cada peça (e o último projecto aberto).
import { useEffect, useState } from "react";
import { esperarGravacao, projectoAbrir } from "../corte/projecto";
import type { PecaNaFila } from "../base/tipos";

// As mesmas chaves do Corte.tsx.
const CHAVE_PECAS = "hn-estudio.corte.projectos-das-pecas";
const CHAVE_ULTIMO = "hn-estudio.corte.ultimo-projecto";

/** O projecto da peça; sem peça escolhida, o último aberto no Corte. Uma peça sem projecto não usa o de outra. */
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

/** Confirma que o ficheiro abre antes de o dar por certo (pode ter sido apagado ou mudado de sítio). */
export function useProjectoDaCapa(peca: PecaNaFila | null): ProjectoDaCapa | null {
  const [projecto, setProjecto] = useState<ProjectoDaCapa | null>(null);
  useEffect(() => {
    setProjecto(null);
    const caminho = caminhoDoProjecto(peca);
    if (!caminho) return;
    let vivo = true;
    esperarGravacao(caminho)
      .then(() => projectoAbrir(caminho))
      .then((p) => vivo && setProjecto({ id: p.id, caminho, titulo: p.peca.titulo }))
      .catch(() => undefined); // não abre: a capa vai para a pasta por omissão
    return () => {
      vivo = false;
    };
  }, [peca]);
  return projecto;
}
