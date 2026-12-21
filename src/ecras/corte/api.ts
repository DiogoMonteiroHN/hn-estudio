// Chamadas à parte Rust do primeiro corte (src-tauri/src/corte).
import { invoke } from "@tauri-apps/api/core";
import type { Bruto, LinhaDoTempo, Projecto, Sugestao } from "./projecto";

export interface Importado {
  caminho: string;
  bruto: Bruto | null;
  erro: string | null;
}

type Resultado<T> = { Ok: T } | { Err: string };

export interface EstadoFerramentas {
  ffmpeg: Resultado<string>;
  ffprobe: Resultado<string>;
}

export const brutosImportar = (caminhos: string[]) => invoke<Importado[]>("brutos_importar", { caminhos });
export const ferramentasEstado = () => invoke<EstadoFerramentas>("ferramentas_estado");
export const ficheirosExistem = (caminhos: string[]) => invoke<boolean[]>("ficheiros_existem", { caminhos });

export const EXTENSOES_VIDEO = ["mp4", "MP4", "mov", "MOV", "mxf", "MXF", "m4v", "M4V", "mts", "MTS"];

/** 48040 → «0:48». */
export function duracao(ms: number): string {
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

export function fps(b: Bruto): string | null {
  const { fps_num: n, fps_den: d } = b.media;
  if (!n || !d) return null;
  const v = n / d;
  return Number.isInteger(v) ? `${v} fps` : `${v.toFixed(2).replace(".", ",")} fps`;
}

export function nomeDaCurva(curva: string | null): string {
  switch (curva) {
    case "s-log3": return "S-Log3";
    case "s-log2": return "S-Log2";
    case "rec709": return "Rec.709";
    case "hlg": return "HLG";
    case "s-cinetone": return "S-Cinetone";
    case null: return "Cor por saber";
    default: return curva;
  }
}

// ── Análise, montagem e exportação ──

export type NomeModelo = "small" | "medium";
export interface EstadoModelo { modelo: NomeModelo; presente: boolean; tamanho: number }
export interface Analise {
  transcricoes: Projecto["corte"]["transcricoes"];
  sugestoes: Sugestao[];
  erros: [string, string][];
}
export interface Relatorio {
  ficheiro: string;
  duracao_ms: number;
  codificador: string;
  volume_original_lufs: number | null;
  volume_alvo_lufs: number;
  legendas: number;
}
export interface Progresso { etapa: string; texto: string; fraccao: number | null }

export const modelosEstado = () => invoke<EstadoModelo[]>("modelos_estado");
export const modeloDescarregar = (modelo: NomeModelo) => invoke<void>("modelo_descarregar", { modelo });
export const corteAnalisar = (projecto: Projecto, modelo: NomeModelo) =>
  invoke<Analise>("corte_analisar", { projecto, modelo });
export const corteSugerir = (projecto: Projecto) => invoke<Sugestao[]>("corte_sugerir", { projecto });
export const corteMontar = (projecto: Projecto) => invoke<LinhaDoTempo>("corte_montar", { projecto });
export const corteExportar = (projecto: Projecto, saida: string) =>
  invoke<Relatorio>("corte_exportar", { projecto, saida });

export function megabytes(b: number): string {
  return b >= 1e9 ? `${(b / 1e9).toFixed(1).replace(".", ",")} GB` : `${Math.round(b / 1e6)} MB`;
}
export const corteVerificar = (projecto: Projecto) => invoke<string[]>("corte_verificar", { projecto });
