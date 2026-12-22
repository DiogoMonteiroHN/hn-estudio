// Envato · O que já se pediu e ainda não está no vídeo. Fica neste computador: sair do ecrã ou fechar o editor não perde
// um pedido que já se pagou.
import { useSyncExternalStore } from "react";
import type { FicheiroDaEnvato, Guardado, Uso } from "./api";

export interface Pendente {
  /** O número do pedido no Hub. */
  pedido: string;
  projecto_id: string;
  uso: Uso;
  /** O que se pediu, para o Davi saber qual é. */
  nome: string;
  em: string;
  /** Não se sabe se a Envato o fez: a ligação caiu. */
  incerto?: boolean;
  /** Correu mal com o separador fechado: diz-se quando o Davi voltar. */
  erro?: string;
  /** Pronto na Envato, por descarregar. */
  ficheiro?: FicheiroDaEnvato;
  /** Descarregado, à espera de se escolher. */
  guardado?: Guardado;
}

const CHAVE = "hn-estudio.envato.pendentes";
const ler = (): Pendente[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(CHAVE) ?? "[]");
    return Array.isArray(v) ? (v as Pendente[]) : [];
  } catch {
    return [];
  }
};
let lista: Pendente[] | null = null;
const agora = () => (lista ??= ler());
const ouvintes = new Set<() => void>();
function mudar(nova: Pendente[]) {
  lista = nova;
  try {
    localStorage.setItem(CHAVE, JSON.stringify(nova));
  } catch {
    /* sem armazenamento: lembra-se até fechar */
  }
  ouvintes.forEach((f) => f());
}
export const porPendente = (p: Pendente) => mudar([...agora().filter((x) => x.pedido !== p.pedido), p]);
export const tirarPendente = (pedido: string) => mudar(agora().filter((x) => x.pedido !== pedido));
export const pendente = (pedido: string) => agora().find((x) => x.pedido === pedido);
export const usePendentes = () =>
  useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => void ouvintes.delete(f);
    },
    agora,
  );
