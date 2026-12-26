// Envato · Ouvir com o vídeo a tocar, antes de escolher: o visor toca a música ou o efeito como se já lá estivesse, e o
// projecto não muda.
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { porMusica, semOrigem } from "../corte/musicaDaPeca";
import type { Musica, Projecto, SomSolto } from "../corte/projecto";

export interface AExperimentar {
  /** Que item ou resultado é. */
  id: string;
  projecto_id: string;
  /** De onde começa a tocar, na linha do tempo. */
  desde_ms: number;
  musica?: Musica;
  som?: SomSolto;
}

let agora: AExperimentar | null = null;
const ouvintes = new Set<() => void>();
export function experimentar(x: AExperimentar | null) {
  if (x === agora) return;
  agora = x;
  ouvintes.forEach((f) => f());
}
const ouvir = (f: () => void) => {
  ouvintes.add(f);
  return () => void ouvintes.delete(f);
};
export const useAExperimentar = () => useSyncExternalStore(ouvir, () => agora);

/** Para o visor: o projecto com o que se está a experimentar lá dentro. */
export function useProjectoAOuvir(projecto: Projecto): { projecto: Projecto; x: AExperimentar | null } {
  const tudo = useAExperimentar();
  const x = tudo?.projecto_id === projecto.id ? tudo : null;
  return {
    x,
    projecto: useMemo(() => {
      if (x?.musica) return porMusica(semOrigem(projecto), x.musica);
      if (x?.som) return { ...projecto, sons: [...(projecto.sons ?? []), x.som] };
      return projecto;
    }, [projecto, x]),
  };
}

/** Começa a tocar quando o som estiver pronto; pára quando se deixa de experimentar ou se pára o visor. */
export function useTocarOQueSeExperimenta(x: AExperimentar | null, pronto: boolean, v: { aTocar: boolean; irPara: (ms: number) => void; tocar: () => void; parar: () => void }) {
  const tocou = useRef<string | null>(null);
  const { aTocar, irPara, tocar, parar } = v;
  useEffect(() => {
    if (x && pronto && tocou.current !== x.id) {
      tocou.current = x.id;
      irPara(x.desde_ms);
      tocar();
    } else if (!x && tocou.current) {
      tocou.current = null;
      parar();
    }
  }, [x, pronto, irPara, tocar, parar]);
  const tocava = useRef(false);
  useEffect(() => {
    // Chegou ao fim ou carregou-se em «Parar».
    if (tocava.current && !aTocar && x && tocou.current === x.id) experimentar(null);
    tocava.current = aTocar;
  }, [aTocar, x]);
  useEffect(() => () => experimentar(null), []);
}
