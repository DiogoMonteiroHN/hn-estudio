// Chamadas à parte Rust que vê os brutos (src-tauri/src/ia/comandos.rs).
import { invoke } from "@tauri-apps/api/core";
import type { Bruto, PlanoVisto, Projecto } from "../corte/projecto";

export interface EstadoDoBruto {
  bruto_id: string;
  /** Já se dividiu em planos: o custo é uma conta, não um palpite. */
  preparado: boolean;
  por_ver: number;
  /** Quanto custa ver o que falta, em dólares. */
  custo: number;
  /** Quanto já se gastou com este bruto, em todas as peças. */
  gasto: number;
  planos: PlanoVisto[];
}

export interface ProgressoDaIa {
  bruto_id: string;
  texto: string;
  fraccao: number;
}

export const iaEstado = (projecto: Projecto) => invoke<EstadoDoBruto[]>("ia_estado", { projecto });
/** Divide e mede no computador. Não custa nada. */
export const iaPreparar = (projecto: Projecto, brutoId: string) => invoke<EstadoDoBruto>("ia_preparar", { projecto, brutoId });
/** Mostra à IA o que falta ver. PAGA-SE. */
export const iaVer = (projecto: Projecto, brutoId: string) =>
  invoke<{ estado: EstadoDoBruto; custou: number; aviso: string | null }>("ia_ver", { projecto, brutoId });
export const iaCancelar = () => invoke<void>("ia_cancelar");
export const iaImagem = (bruto: Bruto, ms: number) => invoke<string | null>("ia_imagem", { bruto, ms });
