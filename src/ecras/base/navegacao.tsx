import { createContext, useContext } from "react";
import type { NomeTema } from "../../tema/tokens";
import type { LigacaoHub, PecaNaFila } from "./tipos";

/**
 * Navegação entre ecrãs. Cada ecrã tem um nome (o id registado em App.tsx).
 * `peca` é a peça aberta (vem da fila); os ecrãs da peça lêem-na daqui.
 */
export interface Navegacao {
  ecra: string;
  peca: PecaNaFila | null;
  ir: (ecra: string, peca?: PecaNaFila | null) => void;
  tema: NomeTema;
  mudarTema: (tema: NomeTema) => void;
  ligacaoHub: LigacaoHub;
}

export const ContextoNavegacao = createContext<Navegacao | null>(null);

export function useNavegacao(): Navegacao {
  const nav = useContext(ContextoNavegacao);
  if (!nav) throw new Error("useNavegacao fora do App");
  return nav;
}
