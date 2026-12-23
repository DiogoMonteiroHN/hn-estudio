// O que este computador está a fazer e o que aguenta (src-tauri/src/corte/pesado.rs e computador.rs).
import { invoke } from "@tauri-apps/api/core";
import type { Bruto } from "../corte/projecto";

export interface Trabalho {
  tipo: string;
  /** O bruto, se for de um só. */
  de: string;
  /** `false` = espera pela vez: só corre um pesado de cada vez. */
  a_correr: boolean;
  espera_da_ia: boolean;
  fraccao: number | null;
  segundos_restantes: number | null;
  /** Quem está a ler o vídeo, a placa ou o processador, e porquê. */
  nota: string;
}
export interface Linha {
  nome: string;
  /** Fotogramas por segundo; `null` = não deu, e a nota diz porquê. */
  por_segundo: number | null;
  nucleos: number | null;
  nota: string;
}
export interface Ensaio {
  placas: string[];
  nucleos: number;
  grava: string;
  le: string;
  grupos: { titulo: string; linhas: Linha[] }[];
  demorou_s: number;
  /** Sem nomes de ficheiros nem dados pessoais. */
  texto: string;
}
export const computadorAFazer = () => invoke<Trabalho[] | null>("computador_a_fazer");
/** Leva cerca de um minuto. Sem bruto, ensaia com um vídeo feito na altura. */
export const computadorEnsaiar = (bruto: Bruto | null) => invoke<Ensaio>("computador_ensaiar", { bruto });
