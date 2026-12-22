// F1 · A cor de cada clip por cima do vídeo do visor (o Visor é da F4). As cópias leves não mudam: é um filtro SVG com
// a mesma conta da exportação (corDoClip.ts).
import { useMemo, useSyncExternalStore } from "react";
import { eNeutra, valoresDoFiltro } from "./corDoClip";
import type { AjusteDeCor, Projecto } from "./projecto";

/** O que se vê: a cor ajustada, sem ela, ou metade de cada (antes à esquerda). */
export type VistaDaCor = "depois" | "antes" | "metade";

// Enquanto se arrasta um cursor, a cor vai directa ao visor sem mudar o projecto (que só muda ao largar).
let previa: { clip_id: string; cor: AjusteDeCor } | null = null;
const ouvintes = new Set<() => void>();
export function porPrevia(p: typeof previa) {
  previa = p;
  ouvintes.forEach((f) => f());
}
const ouvir = (f: () => void) => {
  ouvintes.add(f);
  return () => {
    ouvintes.delete(f);
  };
};

/** A cor que se está a arrastar agora, ou `null`. */
export const usePreviaDaCor = () => useSyncExternalStore(ouvir, () => previa);

const FILTRO = "hn-cor-do-clip";

/** A cor do clip que se está a ver, ou `null` se não há nada para mudar. */
export function useCorDoClip(projecto: Projecto, clipId: string | undefined, vista: VistaDaCor): AjusteDeCor | null {
  const p = usePreviaDaCor();
  if (!clipId || vista === "antes") return null;
  const cor =
    p?.clip_id === clipId
      ? p.cor
      : projecto.linha_do_tempo.faixas.find((f) => f.tipo === "video" && !f.mudo)?.clips.find((c) => c.id === clipId)?.cor;
  return cor && !eNeutra(cor) ? cor : null;
}

export const estiloDaCor = (cor: AjusteDeCor | null) => (cor ? { filter: `url(#${FILTRO})` } : undefined);

export function FiltroDaCor({ cor, vista }: { cor: AjusteDeCor | null; vista: VistaDaCor }) {
  const v = useMemo(() => (cor ? valoresDoFiltro(cor) : null), [cor]);
  const metade = vista === "metade";
  return (
    <>
      {v && (
        <svg width="0" height="0" aria-hidden="true" style={{ position: "absolute" }}>
          <filter id={FILTRO} x="0" y="0" width="1" height="1" primitiveUnits="objectBoundingBox" colorInterpolationFilters="sRGB">
            <feComponentTransfer in="SourceGraphic" result="curva">
              <feFuncR type="table" tableValues={v.tabelas[0]} />
              <feFuncG type="table" tableValues={v.tabelas[1]} />
              <feFuncB type="table" tableValues={v.tabelas[2]} />
            </feComponentTransfer>
            <feColorMatrix in="curva" type="matrix" values={v.matriz} result="cor" />
            {metade && <feOffset in="cor" dx="0" dy="0" x="0.5" y="0" width="0.5" height="1" result="direita" />}
            {metade && (
              <feMerge>
                <feMergeNode in="SourceGraphic" />
                <feMergeNode in="direita" />
              </feMerge>
            )}
          </filter>
        </svg>
      )}
      {metade && (
        <div className="cor-metade" aria-hidden="true">
          <span>Antes</span>
          <span>Depois</span>
        </div>
      )}
    </>
  );
}
