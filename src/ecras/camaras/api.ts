import { invoke } from "@tauri-apps/api/core";
import type { Gravacao, Projecto } from "../corte/projecto";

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

/** Os brutos que foram gravados ao mesmo tempo, por confirmar, e o que não se conseguiu ouvir. Evento `camaras-progresso` (0 a 1). */
export const camarasProcurar = (projecto: Projecto) => invoke<{ gravacoes: Gravacao[]; erros: string[] }>("camaras_procurar", { projecto });
/** Confirma a gravação, ou grava o que se mudou nela (nome, microfone, acerto). */
export const camarasConfirmar = (projecto: Projecto, gravacao: Gravacao) => invoke<Projecto>("camaras_confirmar", { projecto, gravacao });
export const camarasJuntar = (projecto: Projecto, gravacao: string, bruto: string) => invoke<Projecto>("camaras_juntar", { projecto, gravacao, bruto });
export const camarasSeparar = (projecto: Projecto, id: string) => invoke<Projecto>("camaras_separar", { projecto, id });
