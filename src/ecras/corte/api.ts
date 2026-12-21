// Chamadas à parte Rust do primeiro corte (src-tauri/src/corte).
import { invoke } from "@tauri-apps/api/core";
import type { Bruto } from "./projecto";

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
