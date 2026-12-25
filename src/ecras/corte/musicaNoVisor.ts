// F2 · A música a tocar com o visor (F4). O volume final é o da exportação: aqui é uma aproximação com as mesmas
// regras, que vêm feitas do Rust (`musica_no_visor`): cópia na cache, ganho em relação à voz e trechos com fala.
// O relógio é o do visor (`t`); a música segue-o e só salta quando se afasta dele.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { chaveDosMomentos } from "../ritmo/momentos";
import type { Musica, Projecto } from "./projecto";

export interface MusicaNoVisor {
  caminho: string;
  ganho_db: number;
  /** Junta-se ao ganho enquanto se ouve o som de origem, em vez do tratado. */
  antes_db: number;
  /** Onde a música fica em baixo por causa de quem fala, [início, fim] em ms (`curva`, em corte/musica.rs). */
  fala: [number, number][];
  baixar_db: number;
  /** Onde ninguém fala e a música sobe `subir_db`, [de, até] em ms com a subida e a descida lá dentro (`onde_sobe`, em corte/musica.rs). */
  sobe: [number, number][];
  subir_db: number;
  /** De quando a quando (ms) desce para acabar no logótipo, num vídeo de publicidade. Quem o decide é ritmo/momentos.rs. */
  acaba?: [number, number] | null;
}

/** A descida e a subida do resto do som à volta de uma voz solta (`DESCER_S` e `SUBIR_S`, em corte/sons.rs). */
const DESCER_MS = 80;
const SUBIR_MS = 400;
/** Afastamento do relógio a partir do qual se salta (saltar ouve-se). Abaixo disso, anda-se um pouco mais depressa ou mais
 *  devagar até acertar: com os cortes nas batidas, 0,1 s de atraso já se vê. */
const DESVIO_S = 0.2;
const DESVIO_ACEITE_S = 0.02;
/** Quanto maior o atraso, mais depressa se recupera: o de arrancar (à volta de 0,1 s) fica resolvido no primeiro segundo. */
const ACERTO_POR_SEGUNDO = 2;
const ACERTO_MAXIMO = 0.15;
/** A velocidade a que a música toca para voltar ao sítio, com `falta` segundos de atraso (negativo = adiantada). */
export function velocidadeDaMusica(falta: number): number {
  if (Math.abs(falta) < DESVIO_ACEITE_S) return 1;
  return 1 + Math.max(-ACERTO_MAXIMO, Math.min(ACERTO_MAXIMO, falta * ACERTO_POR_SEGUNDO));
}
/** O relógio parou de andar (à espera de uma cópia): a música espera também. */
const RELOGIO_PARADO_MS = 250;

export const deDb = (db: number) => 10 ** (db / 20);

/** Quanto do trecho da música toca, em ms: até ao fim da linha do tempo ou do ficheiro, ou até ao logótipo. */
const quantoToca = (m: Musica, total: number, acaba: MusicaNoVisor["acaba"]) => Math.min(total, m.duracao_ms - m.inicio_no_ficheiro_ms, acaba?.[1] ?? Infinity);

/** Põe um <audio> a tocar no instante `alvo` (s) do ficheiro, atrás do relógio do visor. Devolve como parar de esperar. */
export function seguirOVisor(a: HTMLAudioElement, alvo: number): () => void {
  const falta = alvo - a.currentTime;
  // A começar, salta-se logo para o sítio certo: ainda não se ouve nada.
  const salta = Math.abs(falta) > (a.paused ? DESVIO_ACEITE_S : DESVIO_S);
  if (a.readyState >= 1 && !a.seeking) {
    if (salta) a.currentTime = alvo;
    a.playbackRate = salta ? 1 : velocidadeDaMusica(falta);
  }
  if (a.paused) a.play().catch(() => undefined); // interrompido por uma pausa, ou ainda sem gesto: o visor segue
  // O relógio só anda quando o ecrã desenha. Num computador lento passa-se mais tempo do que isto entre duas imagens sem o vídeo
  // ter parado: só se desenhar duas vezes sem o relógio andar é que está mesmo à espera. Senão a música parava e recomeçava.
  let imagem = 0;
  const parado = setTimeout(() => {
    imagem = requestAnimationFrame(() => {
      imagem = requestAnimationFrame(() => a.pause());
    });
  }, RELOGIO_PARADO_MS);
  return () => {
    clearTimeout(parado);
    cancelAnimationFrame(imagem);
  };
}

/** 1 com uma voz solta por cima, 0 longe dela. */
export function haFala(fala: [number, number][], t: number): number {
  let x = 0;
  for (const [i, f] of fala) {
    if (t < i - DESCER_MS) break;
    if (t < i) x = Math.max(x, (t - (i - DESCER_MS)) / DESCER_MS);
    else if (t < f) return 1;
    else x = Math.max(x, 1 - (t - f) / SUBIR_MS);
  }
  return Math.max(0, x);
}

/** Os tempos de `corte/musica.rs`. */
const SOBE_EM_MS = 600;
const DESCE_EM_MS = 400;
const ANTES_DA_FALA_MS = 200;
/** 1 com a música em baixo: já lá está quando a palavra começa, e só volta a subir depois de se acabar de falar. */
export const quantoDesce = (fala: [number, number][], t: number): number =>
  fala.reduce((x, [i, f]) => Math.max(x, Math.min(1, (t - i + ANTES_DA_FALA_MS + DESCE_EM_MS) / DESCE_EM_MS, (f + SOBE_EM_MS - t) / SOBE_EM_MS)), 0);
/** 1 com a música toda em cima, 0 onde se fala. */
export const quantoSobe = (sobe: [number, number][], t: number): number =>
  sobe.reduce((x, [i, f]) => Math.max(x, Math.min(1, (t - i) / SOBE_EM_MS, (f - t) / DESCE_EM_MS)), 0);

/** Volume do <audio> (0 a 1) em `t` ms da linha do tempo; 0 fora do que a música toca. */
export function volumeEm(m: Musica, v: Pick<MusicaNoVisor, "ganho_db" | "fala" | "baixar_db" | "sobe" | "subir_db" | "acaba">, t: number, total: number): number {
  const toca = quantoToca(m, total, v.acaba);
  if (t < 0 || t >= toca) return 0;
  const entrada = Math.min(m.entrada_ms, toca / 2);
  const saida = Math.min(v.acaba ? toca - v.acaba[0] : m.saida_ms, toca / 2);
  const suave = Math.min(1, entrada > 0 ? t / entrada : 1, saida > 0 ? (toca - t) / saida : 1);
  return Math.min(1, Math.max(0, suave * deDb(v.ganho_db - v.baixar_db * quantoDesce(v.fala, t) + v.subir_db * quantoSobe(v.sobe, t))));
}

export function useMusicaNoVisor(o: {
  projecto: Projecto;
  t: number;
  /** O instante a tocar neste momento: `t` é o do último desenho. */
  agora: () => number;
  total: number;
  aTocar: boolean;
  /** Falso ao ver o trecho de uma sugestão: aí não há música. */
  ligada: boolean;
  /** As cópias dos brutos da linha do tempo estão todas feitas. */
  prontas: boolean;
  /** Quanto baixa debaixo de uma voz solta (0 a 1). */
  volume?: (t: number) => number;
  /** Ouve-se a câmara como foi gravada («Som antes», ou ainda a tratar). */
  deOrigem?: boolean;
}) {
  const { projecto, t, agora, total, aTocar, ligada, prontas, volume, deOrigem } = o;
  const { brutos, linha_do_tempo } = projecto;
  const { transcricoes } = projecto.corte;
  const { voz_db } = projecto.som;
  const { limpar, realcar, voz } = projecto.som;
  const pista = JSON.stringify([projecto.som.musica, limpar, realcar, voz, chaveDosMomentos(projecto)]);
  const musica = linha_do_tempo.faixas.find((f) => f.tipo === "audio" && !f.mudo && f.musica)?.musica ?? null;
  const comClips = linha_do_tempo.faixas.some((f) => f.tipo === "video" && !f.mudo && f.clips.length > 0);
  const audio = useRef<HTMLAudioElement>(null);
  const [dados, setDados] = useState<(MusicaNoVisor & { de: string }) | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const largar = useCallback(() => {
    const a = audio.current;
    a?.pause();
    a?.removeAttribute("src");
    a?.load();
    setDados(null);
  }, []);

  // Pede ao Rust a cópia, o ganho e os trechos com fala. Espera um pouco: ao arrastar o volume vêm muitas mudanças.
  const pedir = Boolean(musica && comClips && prontas);
  useEffect(() => {
    setErro(null);
    if (!pedir) {
      largar();
      return;
    }
    let vivo = true;
    const espera = setTimeout(() => {
      invoke<MusicaNoVisor | null>("musica_no_visor", { projecto })
        .then((d) => vivo && setDados(d && { ...d, de: musica?.caminho ?? "" }))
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
  }, [pedir, brutos, transcricoes, linha_do_tempo, voz_db, pista, projecto.objectivo.codigo, projecto.legendas.textos, largar]); // eslint-disable-line react-hooks/exhaustive-deps

  const url = useMemo(() => (dados ? convertFileSrc(dados.caminho) : undefined), [dados?.caminho]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    if (!aTocar || !ligada || !musica || !dados || t >= quantoToca(musica, total, dados.acaba)) {
      a.pause();
      return;
    }
    const v = deOrigem ? { ...dados, ganho_db: dados.ganho_db + dados.antes_db } : dados;
    a.volume = volumeEm(musica, v, t, total) * (volume?.(t) ?? 1);
    return seguirOVisor(a, (musica.inicio_no_ficheiro_ms + agora()) / 1000);
  }, [t, agora, total, aTocar, ligada, musica, dados, deOrigem, url]);

  const props = {
    ref: audio,
    src: url,
    preload: "auto" as const,
    className: "visor-musica",
    onError: () => url && setErro("a música não abre no visor"),
  };
  const nota = !musica || !ligada
    ? null
    : erro
      ? `Sem música no visor: ${erro}.`
      : !comClips
        ? "A música ouve-se no visor depois de analisares os brutos."
        : dados
          ? "Volume da música aproximado: o final é o da exportação."
          : "A preparar a música para o visor…";
  /** O que toca já é a música do projecto que se deu (e não a anterior). */
  const pronta = Boolean(musica && dados?.de === musica.caminho);
  return { props, nota, largar, pronta };
}
