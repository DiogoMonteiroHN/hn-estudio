// Os efeitos e as vozes soltas a tocar com o visor: a pista que a exportação também usa (src-tauri/src/corte/sons.rs).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { deDb, haFala, seguirOVisor } from "./musicaNoVisor";
import type { Projecto } from "./projecto";

interface SonsNoVisor {
  caminho: string;
  ganho_db: number;
  /** Junta-se ao ganho enquanto se ouve a câmara como foi gravada. */
  antes_db: number;
  /** Trechos com voz por cima, [início, fim] em ms: o resto baixa `baixar_db`. */
  vozes: [number, number][];
  baixar_db: number;
}

export function useSonsNoVisor(o: { projecto: Projecto; ligada: boolean; prontas: boolean; deOrigem: boolean }) {
  const { projecto, ligada, prontas, deOrigem } = o;
  const { brutos, linha_do_tempo, sons } = projecto;
  const audio = useRef<HTMLAudioElement>(null);
  const [dados, setDados] = useState<(SonsNoVisor & { de: string }) | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const chave = useMemo(() => JSON.stringify(sons ?? []), [sons]);
  const { limpar, realcar, voz } = projecto.som;
  const tratamento = JSON.stringify([limpar, realcar, voz]);
  const pedir = prontas && (sons?.length ?? 0) > 0;

  const largar = useCallback(() => {
    const a = audio.current;
    a?.pause();
    a?.removeAttribute("src");
    a?.load();
    setDados(null);
  }, []);

  useEffect(() => {
    setErro(null);
    if (!pedir) {
      largar();
      return;
    }
    let vivo = true;
    // Ao arrastar o volume vêm muitas mudanças: espera um pouco.
    const espera = setTimeout(() => {
      invoke<SonsNoVisor | null>("sons_no_visor", { projecto })
        .then((d) => {
          if (vivo) d ? setDados({ ...d, de: chave }) : largar();
        })
        .catch((e) => {
          if (!vivo) return;
          largar();
          setErro(String(e));
        });
    }, 300);
    return () => {
      vivo = false;
      clearTimeout(espera);
    };
  }, [pedir, brutos, linha_do_tempo, projecto.corte.transcricoes, chave, tratamento, projecto.objectivo.codigo, projecto.legendas.textos, largar]); // eslint-disable-line react-hooks/exhaustive-deps

  const url = useMemo(() => (dados ? convertFileSrc(dados.caminho) : undefined), [dados?.caminho]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Quanto fica do resto do som em `t`: 1 longe de uma voz solta. */
  const resto = useCallback((t: number) => (ligada && dados?.vozes.length ? deDb(-dados.baixar_db * haFala(dados.vozes, t)) : 1), [ligada, dados]);

  return {
    resto,
    nota: erro ? `Sem os efeitos no visor: ${erro}.` : null,
    largar,
    pronta: dados?.de === chave,
    tocador: { audio, url, ganho: dados ? Math.min(1, deDb(dados.ganho_db + (deOrigem ? dados.antes_db : 0))) : 0 },
  };
}

/** Acompanha o relógio do visor. À parte, porque o leitor precisa primeiro de saber quanto baixa debaixo de uma voz. */
export function useTocarSons({ audio, url, ganho }: ReturnType<typeof useSonsNoVisor>["tocador"], t: number, agora: () => number, aTocar: boolean, ligada: boolean) {
  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    if (!aTocar || !ligada || !url || (a.duration > 0 && t / 1000 >= a.duration)) {
      a.pause();
      return;
    }
    a.volume = ganho;
    return seguirOVisor(a, agora() / 1000);
  }, [audio, url, ganho, t, agora, aTocar, ligada]);
  return { ref: audio, src: url, preload: "auto" as const, className: "visor-sons" };
}
