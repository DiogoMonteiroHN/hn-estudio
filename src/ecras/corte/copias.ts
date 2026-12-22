// F4 · Cópias leves dos brutos para o visor (src-tauri/src/corte/copias.rs). Uma de cada vez, para não prender o
// computador; o bruto que se quer ver passa à frente. Os originais só se lêem.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Bruto, Projecto } from "./projecto";

interface CopiaLeve {
  bruto_id: string;
  caminho: string;
  em_cache: boolean;
  demorou_ms: number;
}
export interface EstadoCache {
  pasta: string;
  bytes: number;
  copias: number;
}

export type EstadoCopia =
  | { tipo: "a_espera" }
  | { tipo: "a_fazer"; fraccao: number }
  | { tipo: "pronta"; url: string }
  /** `comprimido`: a cópia comprimida que havia quando falhou; se chegar outra, tenta-se de novo sozinho. */
  | { tipo: "erro"; mensagem: string; comprimido: string | null };

const copiaLeve = (bruto: Bruto) => invoke<CopiaLeve>("corte_copia_leve", { bruto });
const estadoDaCache = () => invoke<EstadoCache>("corte_copias_estado");
/** Mantém a cache abaixo do tecto (copias.rs), sem tocar no que este projecto usa. */
const arrumarCache = (projecto: Projecto) => invoke<unknown>("corte_copias_arrumar", { projecto });
const limparCache = () => invoke<number>("corte_copias_limpar");

/** O que muda a cópia: outro ficheiro, ou passar a (ou deixar de) ser S-Log3. */
const chaveDe = (b: Bruto) => {
  const cor = b.media.cor.curva === "s-log3" ? `s-log3 ${b.media.cor.gamut ?? ""}` : "";
  return [b.id, b.original.caminho, b.original.tamanho_bytes, b.original.modificado_em, cor].join("|");
};

const A_ESPERA: EstadoCopia = { tipo: "a_espera" };

export function useCopias(projecto: Projecto, primeiro: string | null) {
  const { brutos } = projecto;
  const [estados, setEstados] = useState<Record<string, EstadoCopia>>({});
  const [cache, setCache] = useState<EstadoCache | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const vivo = useRef(true);

  const lerCache = useCallback(() => {
    estadoDaCache()
      .then((c) => vivo.current && setCache(c))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    vivo.current = true;
    lerCache();
    return () => {
      vivo.current = false;
    };
  }, [lerCache]);

  // Uma cópia de cada vez.
  useEffect(() => {
    if (ocupado) return;
    const porFazer = brutos.filter((b) => {
      const e = estados[chaveDe(b)];
      return !e || (e.tipo === "erro" && e.comprimido !== (b.comprimido?.caminho ?? null));
    });
    const b = porFazer.find((x) => x.id === primeiro) ?? porFazer[0];
    if (!b) return;
    const k = chaveDe(b);
    const por = (e: EstadoCopia) => {
      if (vivo.current) setEstados((m) => ({ ...m, [k]: e }));
    };
    setOcupado(true);
    por({ tipo: "a_fazer", fraccao: 0 });
    const parar = listen<{ bruto_id: string; fraccao: number }>("copia-progresso", (e) => {
      if (e.payload.bruto_id === b.id) {
        setEstados((m) => (m[k]?.tipo === "a_fazer" ? { ...m, [k]: { tipo: "a_fazer", fraccao: e.payload.fraccao } } : m));
      }
    });
    copiaLeve(b)
      .then((c) => por({ tipo: "pronta", url: convertFileSrc(c.caminho) }))
      .catch((e) => por({ tipo: "erro", mensagem: String(e), comprimido: b.comprimido?.caminho ?? null }))
      .finally(() => {
        void parar.then((f) => f());
        if (!vivo.current) return;
        setOcupado(false);
        lerCache();
      });
  }, [brutos, estados, ocupado, primeiro, lerCache]);

  // Com tudo feito, arruma a cache: uma vez por conjunto de cópias, para as deste projecto contarem como usadas agora.
  const projectoAgora = useRef(projecto);
  projectoAgora.current = projecto;
  const feitas = brutos.length > 0 && !ocupado && brutos.every((b) => estados[chaveDe(b)]) ? brutos.map(chaveDe).join("\n") : null;
  useEffect(() => {
    if (!feitas) return;
    arrumarCache(projectoAgora.current)
      .then(lerCache)
      .catch(() => undefined); // não é urgente: tenta-se outra vez na próxima
  }, [feitas, lerCache]);

  const porBruto = useMemo(
    () => Object.fromEntries(brutos.map((b) => [b.id, estados[chaveDe(b)] ?? A_ESPERA])) as Record<string, EstadoCopia>,
    [brutos, estados],
  );

  const tentarOutraVez = useCallback((b: Bruto) => {
    setEstados((m) => {
      const { [chaveDe(b)]: _, ...resto } = m;
      return resto;
    });
  }, []);

  /** Apaga as cópias; as deste projecto voltam a fazer-se. */
  const limpar = useCallback(async () => {
    try {
      await limparCache();
    } finally {
      setEstados({});
      lerCache();
    }
  }, [lerCache]);

  return { porBruto, cache, ocupado, tentarOutraVez, limpar };
}
