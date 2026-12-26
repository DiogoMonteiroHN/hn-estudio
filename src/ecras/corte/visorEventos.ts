// F4 · Pedir ao visor do Corte que mostre um trecho de um bruto (ex.: o botão «Ver» de uma sugestão).
// Um evento da janela em vez de um contexto: quem pede não precisa de estar dentro do visor.
import { useSyncExternalStore } from "react";

export interface TrechoAVer {
  bruto_id: string;
  /** O trecho que a sugestão tira, em ms do bruto. O visor mostra ~1 s de cada lado. */
  inicio_ms: number;
  fim_ms: number;
  motivo?: string;
  /** É para se ver sozinho, e não um bocado a tirar: sem o que está de cada lado. */
  excerto?: boolean;
}

const EVENTO = "hn-visor-trecho";

export function mostrarTrecho(trecho: TrechoAVer) {
  window.dispatchEvent(new CustomEvent<TrechoAVer>(EVENTO, { detail: trecho }));
}

export function ouvirTrechos(fn: (trecho: TrechoAVer) => void): () => void {
  const ouvir = (e: Event) => fn((e as CustomEvent<TrechoAVer>).detail);
  window.addEventListener(EVENTO, ouvir);
  return () => window.removeEventListener(EVENTO, ouvir);
}

// ── O cursor do visor, para quem edita a linha do tempo ──

export interface CursorDoVisor {
  projecto_id: string;
  /** Onde está na linha do tempo. A ver o trecho de uma sugestão, é onde ficou antes de o abrir. */
  t_ms: number;
  total_ms: number;
  /** O bruto e o instante dele que correspondem a `t_ms`. */
  bruto_id: string;
  no_bruto_ms: number;
  a_tocar: boolean;
  /** Falso enquanto se vê o trecho de uma sugestão. */
  na_linha: boolean;
}

let cursor: CursorDoVisor | null = null;
const aOuvirOCursor = new Set<() => void>();
const EVENTO_MOVER = "hn-visor-mover";

/** Só o visor chama isto; `null` quando não há visor à vista. */
export function publicarCursor(c: CursorDoVisor | null) {
  cursor = c;
  aOuvirOCursor.forEach((f) => f());
}

/** O cursor neste momento, para usar dentro de um clique ou de uma tecla (não faz redesenhar nada). */
export const cursorDoVisor = () => cursor;

function ouvirCursor(fn: () => void): () => void {
  aOuvirOCursor.add(fn);
  return () => {
    aOuvirOCursor.delete(fn);
  };
}

/** O cursor, a acompanhar. A tocar muda a cada imagem: usar só num componente pequeno. */
export const useCursorDoVisor = () => useSyncExternalStore(ouvirCursor, cursorDoVisor);

/** Leva o visor para este instante da linha do tempo (sai do trecho de uma sugestão, se estiver a vê-lo). */
export function moverCursorDoVisor(ms: number) {
  window.dispatchEvent(new CustomEvent<number>(EVENTO_MOVER, { detail: ms }));
}

export function ouvirMover(fn: (ms: number) => void): () => void {
  const ouvir = (e: Event) => fn((e as CustomEvent<number>).detail);
  window.addEventListener(EVENTO_MOVER, ouvir);
  return () => window.removeEventListener(EVENTO_MOVER, ouvir);
}

// ── As cópias leves prontas, para quem precisa de uma imagem do vídeo (as miniaturas da linha do tempo) ──

let prontas: Record<string, string> = {};
const aOuvirAsCopias = new Set<() => void>();

/** Só o visor chama isto: bruto → endereço da cópia. */
export function publicarCopias(c: Record<string, string>) {
  if (JSON.stringify(c) === JSON.stringify(prontas)) return;
  prontas = c;
  aOuvirAsCopias.forEach((f) => f());
}

/** Junta às que já lá estão, sem tirar nenhuma: para quando o visor não está no ecrã. */
export const juntarCopias = (c: Record<string, string>) => publicarCopias({ ...prontas, ...c });

export const useCopiasProntas = () =>
  useSyncExternalStore(
    (f) => {
      aOuvirAsCopias.add(f);
      return () => void aOuvirAsCopias.delete(f);
    },
    () => prontas,
  );

// ── Quantas cópias leves já há, para o cartão dos brutos mostrar o que falta ──

export interface Preparacao {
  prontos: number;
  total: number;
  fraccao: number;
}
let preparacao: Preparacao | null = null;
const aOuvirAPreparacao = new Set<() => void>();

/** Só o visor chama isto; `null` quando não há nada a fazer. */
export function publicarPreparacao(p: Preparacao | null) {
  if (JSON.stringify(p) === JSON.stringify(preparacao)) return;
  preparacao = p;
  aOuvirAPreparacao.forEach((f) => f());
}

export const usePreparacao = () =>
  useSyncExternalStore(
    (f) => {
      aOuvirAPreparacao.add(f);
      return () => void aOuvirAPreparacao.delete(f);
    },
    () => preparacao,
  );
