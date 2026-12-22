import { invoke } from "@tauri-apps/api/core";
import type { Projecto } from "../corte/projecto";

/** Neste trecho do SOM (`bruto_id`, `inicio_ms` e `fim_ms` como em `Clip`), vê-se esta câmara. */
export interface Troca {
  bruto_id: string;
  inicio_ms: number;
  fim_ms: number;
  camara: string;
}

/**
 * O projecto com as trocas feitas. Parte os planos nas pontas; o tempo e o som não mexem. Usar com o desfazer:
 * `edicao.transformar("Trocar de câmara", (p) => camarasTrocar(p, trocas))`.
 */
export const camarasTrocar = (projecto: Projecto, trocas: Troca[]) => invoke<Projecto>("camaras_trocar", { projecto, trocas });
