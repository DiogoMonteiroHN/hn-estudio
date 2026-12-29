import { createContext, useContext } from "react";
import type { NomeTema } from "../../tema/tokens";
import { SEPARADORES, type Separador } from "./separadores";
import type { LigacaoHub, PecaNaFila } from "./tipos";

/**
 * Os nomes dos ecrãs antigos continuam a servir em `ir()`: levam ao sítio (e ao separador) onde isso está agora.
 * Também se pode ir directo a um separador: `ir("montar/cor")` abre as ferramentas nele; `ir("montar")` deixa a vista como estava.
 */
const NOMES_ANTIGOS: Record<string, string> = {
  planos: "filmar",
  corte: "montar/plano",
  cor: "montar/cor",
  audio: "montar/som",
  motion: "montar/texto",
  capa: "montar/capa",
};

export function paraOnde(destino: string): { ecra: string; separador?: Separador } {
  const [ecra, separador] = (NOMES_ANTIGOS[destino] ?? destino).split("/");
  return { ecra, separador: SEPARADORES.find((s) => s.id === separador)?.id };
}

/**
 * Navegação entre os ecrãs do Estúdio (em que módulo está cada um: modulos.ts).
 * `peca` é a peça aberta (vem da fila); os ecrãs da peça lêem-na daqui.
 */
export interface Navegacao {
  ecra: string;
  /** O separador do Montar; fica lembrado enquanto se anda pelos outros sítios. */
  separador: Separador;
  mudarSeparador: (s: Separador) => void;
  /** No Montar: as ferramentas todas à vista, ou só o vídeo e o passo de agora (montar/UmClique.tsx). Uma peça nova abre sem elas. */
  aEditar: boolean;
  mudarAEditar: (sim: boolean) => void;
  peca: PecaNaFila | null;
  ir: (ecra: string, peca?: PecaNaFila | null) => void;
  tema: NomeTema;
  mudarTema: (tema: NomeTema) => void;
  ligacaoHub: LigacaoHub;
  /** O vídeo aberto já não tem nada por decidir: «Entregar», no topo, passa a ser a acção principal. Di-lo o Montar. */
  prontoParaEntregar: boolean;
  mudarProntoParaEntregar: (sim: boolean) => void;
}

export const ContextoNavegacao = createContext<Navegacao | null>(null);

export function useNavegacao(): Navegacao {
  const nav = useContext(ContextoNavegacao);
  if (!nav) throw new Error("useNavegacao fora do App");
  return nav;
}
