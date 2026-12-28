// O trabalho do botão «Fazer o vídeo», fora do ecrã: continua ao mudar de separador ou de peça.
import { useSyncExternalStore } from "react";
import { FicouPorFazer, montarPeca, type PassoDaMontagem } from "../ia/montarPeca";
import { pararDeVer } from "../ia/VerBrutos";
import { PARADO } from "../ia/fila";
import { diaDeHoje } from "../ia/limite";
import { guardarRitmo } from "./tempoDeMontar";

export interface Montagem {
  /** Onde vai; `null` = parado. */
  passo: PassoDaMontagem | null;
  aParar: boolean;
  /** Parou a meio: porquê, em que dia, e se dá para montar sem o que falhou. */
  erro: string | null;
  dia: string;
  semOResto: boolean;
  notas: string[];
  /** O que se está a fazer dentro do passo. */
  texto: string | null;
  custou: number;
}
const NADA: Montagem = { passo: null, aParar: false, erro: null, dia: "", semOResto: false, notas: [], texto: null, custou: 0 };
const todas = new Map<string, Montagem>();
const ouvintes = new Set<() => void>();
const ler = (id: string) => todas.get(id) ?? NADA;
function mudar(id: string, m: Partial<Montagem>) {
  todas.set(id, { ...ler(id), ...m });
  ouvintes.forEach((f) => f());
}
export const useMontagem = (id: string) =>
  useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => void ouvintes.delete(f);
    },
    () => ler(id),
  );

/** `videoMs`: a duração do material, para se aprender quanto isto demora. `inteira`: nada estava feito quando se começou, nem noutra peça. `rever`: ver outra vez o que se viu antes das regras de agora. */
export async function montar(x: { id: string; caminho: string; dito: number; comIa: boolean; semOResto: boolean; videoMs: number; inteira: boolean; rever?: boolean }): Promise<void> {
  const { id } = x;
  if (ler(id).passo) return;
  // O que já se gastou nesta peça continua a contar quando se carrega em «Continuar».
  const antes = ler(id).erro ? ler(id).custou : 0;
  mudar(id, { ...NADA, passo: "a_ouvir", custou: antes });
  const comecou = Date.now();
  try {
    const r = await montarPeca(x.caminho, x.dito, x.comIa, {
      passo: (passo) => mudar(id, { passo, texto: null }),
      dizer: (texto) => mudar(id, { texto }),
      custou: (c) => mudar(id, { custou: antes + c }),
      parou: () => ler(id).aParar,
    }, x.semOResto ? "segue" : "para", x.rever);
    if (x.inteira && x.comIa) guardarRitmo(Date.now() - comecou, x.videoMs, r.visto !== null);
    mudar(id, { ...NADA, custou: antes + r.custou, notas: r.notas.filter((n) => !/^Tem \d+ perguntas? para ti$/.test(n)) });
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    mudar(id, { passo: null, aParar: false, erro: erro === PARADO ? "Paraste a meio." : erro, dia: diaDeHoje(), semOResto: e instanceof FicouPorFazer });
  }
}

export function pararMontagem(id: string) {
  if (!ler(id).passo) return;
  mudar(id, { aParar: true });
  pararDeVer(id);
}
