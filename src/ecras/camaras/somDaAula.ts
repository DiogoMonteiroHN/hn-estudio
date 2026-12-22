// Várias câmaras no visor: a imagem troca de ficheiro e o som é sempre o do microfone. Aqui manda o som: corre sem parar nem
// saltar, dá as horas ao leitor (`relogio`), e é a imagem que se acerta por ele. Dois <audio>: um toca e o outro já está
// parado no sítio para onde o som salta no corte seguinte.
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { Pedaco } from "../corte/visorTempo";
import { corridas, corridaEm, mesmoSom, type Corrida } from "./corridas";

/** Mais perto do que isto, o som já lá está. */
const SALTO_MS = 200;
const MARGEM_MS = 8;

interface Dados {
  lista: Corrida[];
  urlDe: (brutoId: string) => string | null;
  volume: (t: number) => number;
}

export function useSomDaAula(o: {
  /** Os pedaços do SOM, já partidos pelas partes da cópia que há. `null` = o som vem com a imagem, como sempre. */
  pedacos: Pedaco[] | null;
  urlDe: (brutoId: string) => string | null;
  volume: (t: number) => number;
}) {
  const a = useRef<HTMLAudioElement>(null);
  const b = useRef<HTMLAudioElement>(null);
  const lista = useMemo(() => (o.pedacos ? corridas(o.pedacos) : []), [o.pedacos]);
  const dados = useRef<Dados>({ lista, urlDe: o.urlDe, volume: o.volume });
  dados.current = { lista, urlDe: o.urlDe, volume: o.volume };
  /** A corrida que está a tocar, e em qual dos dois. */
  const agora = useRef<{ c: Corrida; k: 0 | 1 } | null>(null);
  const alvos = useRef<[number | null, number | null]>([null, null]);

  const el = (k: 0 | 1) => (k === 0 ? a.current : b.current);
  const assentar = useCallback((k: 0 | 1) => {
    const x = el(k);
    const alvo = alvos.current[k];
    if (!x || alvo === null || x.readyState < 1 || x.seeking) return;
    alvos.current[k] = null;
    if (Math.abs(x.currentTime - alvo) > 0.0005) x.currentTime = alvo;
  }, []);
  const por = useCallback((k: 0 | 1, brutoId: string, ms: number): boolean => {
    const x = el(k);
    const url = dados.current.urlDe(brutoId);
    if (!x || !url) return false;
    alvos.current[k] = ms / 1000;
    if (x.dataset.url !== url) {
      x.dataset.url = url;
      x.src = url;
      x.load();
    } else assentar(k);
    return true;
  }, [assentar]);

  /** As horas, na linha do tempo; `null` enquanto o som não estiver mesmo a correr. */
  const relogio = useCallback((): number | null => {
    const x = agora.current;
    const som = x && el(x.k);
    if (!x || !som || som.paused || som.seeking || som.readyState < 3 || alvos.current[x.k] !== null) return null;
    return x.c.inicio_ms + (som.currentTime * 1000 - x.c.entrada_ms) / x.c.velocidade;
  }, []);

  const parar = useCallback(() => {
    a.current?.pause();
    b.current?.pause();
    agora.current = null;
  }, []);

  const prepararSeguinte = useCallback((k: 0 | 1, i: number) => {
    const s = dados.current.lista[i + 1];
    if (s) por(k === 0 ? 1 : 0, s.bruto_id, s.entrada_ms);
  }, [por]);

  const tocarDe = useCallback((k: 0 | 1, i: number, t: number) => {
    const c = dados.current.lista[i];
    const som = el(k);
    if (!c || !som || !por(k, c.bruto_id, c.entrada_ms + (t - c.inicio_ms) * c.velocidade)) return parar();
    el(k === 0 ? 1 : 0)?.pause();
    agora.current = { c, k };
    som.playbackRate = c.velocidade;
    som.volume = Math.min(1, Math.max(0, dados.current.volume(t)));
    som.play().catch(() => undefined); // interrompido por outro pedido
    prepararSeguinte(k, i);
  }, [parar, por, prepararSeguinte]);

  /** Chama-se a cada mudança: começa, pára, e adapta-se quando a linha do tempo ou os ficheiros mudam. */
  const acompanhar = useCallback((t: number, aTocar: boolean) => {
    const { lista: v, volume, urlDe } = dados.current;
    const i = corridaEm(v, t);
    if (!aTocar || i < 0) {
      if (agora.current) parar();
      return;
    }
    const x = agora.current;
    const som = x && el(x.k);
    if (!x || !som) return tocarDe(0, i, t);
    som.volume = Math.min(1, Math.max(0, volume(t)));
    const url = urlDe(x.c.bruto_id);
    // Outra câmara, ou outro corte mais à frente: o som é o mesmo no mesmo sítio, e não se lhe toca.
    const mesma = v.findIndex((c) => mesmoSom(c, x.c));
    if (mesma < 0 || (url && som.dataset.url !== url)) return tocarDe(x.k, i, t);
    if (v[mesma] !== x.c) {
      agora.current = { c: v[mesma], k: x.k };
      prepararSeguinte(x.k, mesma);
    }
  }, [parar, prepararSeguinte, tocarDe]);

  /** Alguém foi para outro sítio a tocar. Faz-se logo, senão a imagem seguinte ainda punha as horas antigas. */
  const saltar = useCallback((t: number) => {
    const h = relogio();
    if (h !== null && Math.abs(h - t) < SALTO_MS) return;
    const i = corridaEm(dados.current.lista, t);
    if (i < 0) parar();
    else tocarDe(agora.current?.k ?? 0, i, t);
  }, [parar, relogio, tocarDe]);

  /** No fim de uma corrida passa-se à seguinte já aqui, sem esperar pelo ecrã. */
  const passar = useCallback(() => {
    const x = agora.current;
    const h = relogio();
    if (!x || h === null || h < x.c.fim_ms - MARGEM_MS) return;
    const i = dados.current.lista.indexOf(x.c);
    const s = dados.current.lista[i + 1];
    if (i >= 0 && s) tocarDe(x.k === 0 ? 1 : 0, i + 1, s.inicio_ms);
  }, [relogio, tocarDe]);

  useEffect(() => {
    if (!o.pedacos) parar();
  }, [o.pedacos, parar]);

  const props = ([0, 1] as const).map((k) => ({
    ref: k === 0 ? a : b,
    preload: "auto" as const,
    className: "visor-som-da-aula",
    onLoadedMetadata: () => assentar(k),
    onSeeked: () => assentar(k),
  }));
  return { props, relogio, acompanhar, passar, saltar };
}

/** O que o leitor precisa de saber do som quando é ele que manda. */
export type Mestre = Pick<ReturnType<typeof useSomDaAula>, "relogio" | "passar" | "saltar">;
