// O que cada componente do Montar recebe. O projecto abre-se UMA vez, no Montar, e é o mesmo em todos os separadores.
import { createContext, useContext, useLayoutEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { VistaDaCor } from "../corte/corNoVisor";
import type { Edicao } from "../corte/edicaoDoProjecto";
import type { Clip, Projecto } from "../corte/projecto";

export interface NoMontar {
  projecto: Projecto;
  /** Ficheiro `.hnestudio` deste projecto. */
  caminho: string;
  /** Muda o projecto e grava sozinho. Para entrar no «Desfazer», usar `edicao.editar(nome, f)`. */
  alterar: (f: (p: Projecto) => Projecto) => void;
  edicao: Edicao;
  /** O plano debaixo do cursor do visor (ou o primeiro); `null` se ainda não há planos. */
  clip: Clip | null;
  /** Id da peça no Hub, ou `null` para um projecto solto. */
  pecaId: string | null;
  /** O que o visor mostra da cor: antes, depois ou metade de cada. */
  vistaDaCor: VistaDaCor;
  mudarVistaDaCor: (v: VistaDaCor) => void;
}

interface Palco {
  meio: HTMLElement | null;
  ocupar: (sim: boolean) => void;
}
export const ContextoPalco = createContext<Palco>({ meio: null, ocupar: () => undefined });

/** Põe os filhos no meio do Montar, no lugar do visor, enquanto o separador estiver aberto (ex.: a Capa). */
export function NoPalco({ children }: { children: ReactNode }) {
  const { meio, ocupar } = useContext(ContextoPalco);
  useLayoutEffect(() => {
    ocupar(true);
    return () => ocupar(false);
  }, [ocupar]);
  return meio ? createPortal(children, meio) : null;
}
