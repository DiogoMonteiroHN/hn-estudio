// Ritmo · O som dos cortes no visor: a sala que continua de um plano para o outro, os sons das transições e os da publicidade. O Rust
// (ritmo/desenho.rs) faz um ficheiro do tamanho do vídeo, com as mesmas regras da exportação; aqui só se toca a par.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { seguirOVisor } from "../corte/musicaNoVisor";
import type { Projecto } from "../corte/projecto";
import { chaveDosMomentos } from "./momentos";

interface Desenho {
  url: string;
  /** Trechos (ms) em que se cala o resto, antes de um corte. */
  silencios: [number, number][];
}
/** Os tempos são os da exportação (ritmo/desenho.rs). */
const SILENCIO_DB = -30;
const CALAR_MS = 30;
const VOLTAR_MS = 5;

/** Volume (0 a 1) da câmara e da música em `t`: 1, menos nos silêncios antes de certos cortes. */
export function volumeNoSilencio(silencios: [number, number][], t: number): number {
  const x = silencios.reduce((m, [i, f]) => Math.max(m, Math.min(1, (t - i) / CALAR_MS, (f - t) / VOLTAR_MS)), 0);
  return 10 ** ((SILENCIO_DB / 20) * x);
}

/** Pede o ficheiro ao Rust. À parte de o tocar, porque o leitor precisa de `resto` antes de haver relógio. */
export function useDesenhoNoVisor(o: { projecto: Projecto; ligada: boolean; prontas: boolean }) {
  const { projecto, ligada, prontas } = o;
  const audio = useRef<HTMLAudioElement>(null);
  const [desenho, setDesenho] = useState<Desenho | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const { brutos, linha_do_tempo } = projecto;
  const { transcricoes } = projecto.corte;
  const som = JSON.stringify([projecto.som, projecto.imagem.transicoes, projecto.sons, chaveDosMomentos(projecto)]);

  const largar = useCallback(() => {
    audio.current?.pause();
    setDesenho(null);
  }, []);

  useEffect(() => {
    setErro(null);
    if (!prontas) {
      largar();
      return;
    }
    let vivo = true;
    // Ao arrastar um corte vêm muitas mudanças: espera-se pela última.
    const espera = setTimeout(() => {
      invoke<{ caminho: string; silencios: [number, number][] } | null>("desenho_no_visor", { projecto })
        .then((d) => vivo && setDesenho(d && { url: convertFileSrc(d.caminho), silencios: d.silencios }))
        .catch((e) => {
          if (!vivo) return;
          largar();
          setErro(String(e));
        });
    }, 500);
    return () => {
      vivo = false;
      clearTimeout(espera);
    };
  }, [prontas, brutos, transcricoes, linha_do_tempo, som, projecto.objectivo.codigo, projecto.legendas.textos, largar]); // eslint-disable-line react-hooks/exhaustive-deps

  const url = desenho?.url;
  const silencios = ligada ? desenho?.silencios : undefined;
  const resto = useCallback((t: number) => (silencios?.length ? volumeNoSilencio(silencios, t) : 1), [silencios]);
  const props = useMemo(
    () => ({ ref: audio, src: url, preload: "auto" as const, className: "visor-desenho", onError: () => url && setErro("o ficheiro não abre") }),
    [url],
  );
  return { props, nota: erro ? `O som dos cortes não se ouve no visor: ${erro}.` : null, largar, resto, tocador: { audio, url, ligada } };
}

export function useTocarDesenho({ audio, url, ligada }: ReturnType<typeof useDesenhoNoVisor>["tocador"], t: number, agora: () => number, aTocar: boolean) {
  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    if (!aTocar || !ligada || !url) {
      a.pause();
      return;
    }
    return seguirOVisor(a, agora() / 1000);
  }, [audio, t, agora, aTocar, ligada, url]);
}
