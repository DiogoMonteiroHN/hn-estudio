// Ritmo · O som dos cortes no visor: a sala que continua de um plano para o outro e os sons das transições. O Rust
// (ritmo/desenho.rs) faz um ficheiro do tamanho do vídeo, com as mesmas regras da exportação; aqui só se toca a par.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { seguirOVisor } from "../corte/musicaNoVisor";
import type { Projecto } from "../corte/projecto";

export function useDesenhoNoVisor(o: { projecto: Projecto; t: number; aTocar: boolean; ligada: boolean; prontas: boolean }) {
  const { projecto, t, aTocar, ligada, prontas } = o;
  const audio = useRef<HTMLAudioElement>(null);
  const [url, setUrl] = useState<string | undefined>();
  const [erro, setErro] = useState<string | null>(null);
  const { brutos, linha_do_tempo } = projecto;
  const { transcricoes } = projecto.corte;
  const som = JSON.stringify(projecto.som);

  const largar = useCallback(() => {
    audio.current?.pause();
    setUrl(undefined);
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
      invoke<string | null>("desenho_no_visor", { projecto })
        .then((f) => vivo && setUrl(f ? convertFileSrc(f) : undefined))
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
  }, [prontas, brutos, transcricoes, linha_do_tempo, som, largar]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    if (!aTocar || !ligada || !url) {
      a.pause();
      return;
    }
    return seguirOVisor(a, t / 1000);
  }, [t, aTocar, ligada, url]);

  const props = useMemo(
    () => ({ ref: audio, src: url, preload: "auto" as const, className: "visor-desenho", onError: () => url && setErro("o ficheiro não abre") }),
    [url],
  );
  return { props, nota: erro ? `O som dos cortes não se ouve no visor: ${erro}.` : null, largar };
}
