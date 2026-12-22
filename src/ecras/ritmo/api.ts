// Ritmo · chamadas ao Rust (src-tauri/src/ritmo/).
import { invoke } from "@tauri-apps/api/core";
import type { Clip, Projecto, Ritmo } from "../corte/projecto";

export interface Contagem {
  ficheiro: string;
  bpm: number;
  batidas_ms: number[];
  fortes_ms: number[];
}
/** Conta as batidas do ficheiro; `null` se não tem batida que se siga. */
export const ritmoContar = (caminho: string) => invoke<Contagem | null>("ritmo_contar", { caminho });

export interface Encaixe {
  clips: Clip[];
  acertos: Ritmo["acertos"];
  pedidos: number;
  na_batida: number;
  /** Porque é que os outros cortes ficaram onde estavam. */
  ficaram: string[];
}
/** Leva os cortes às batidas. Sem `aPedido`, uma linha do tempo editada à mão fica como está. */
export const ritmoEncaixar = (projecto: Projecto, aPedido: boolean) => invoke<Encaixe>("ritmo_encaixar", { projecto, aPedido });
