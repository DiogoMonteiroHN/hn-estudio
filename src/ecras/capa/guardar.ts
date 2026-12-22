import { invoke } from "@tauri-apps/api/core";
import { gravarPorFora } from "../corte/projecto";

export interface CapaGuardada {
  caminho: string;
  pasta: string;
  versao: number;
  /** O campo `capa` do projecto ficou escrito. */
  projecto_actualizado: boolean;
  aviso: string | null;
}

export interface DadosCapa {
  /** Nome da peça (pasta por omissão quando não há projecto). */
  peca: string;
  /** Ficheiro `.hnestudio` da peça (formato da F1). */
  projecto?: string;
  /** Fotograma escolhido, em milissegundos; sem valor se a capa vier de uma imagem carregada. */
  tempoMs?: number;
  titulo?: string;
}

const naApp = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/**
 * Guarda o PNG pela parte Rust (src-tauri/src/capa): valida 1080×1920 e grava sem apagar
 * capas anteriores (capa-v1.png, capa-v2.png…). Os bytes vão crus, sem JSON.
 * Com o projecto da peça, grava ao lado dele e escreve o campo `capa` do projecto;
 * sem ele, Documentos\HN Estúdio\<peça>\capa.
 */
export async function guardarCapa(png: Blob, dados: DadosCapa): Promise<CapaGuardada> {
  const bytes = new Uint8Array(await png.arrayBuffer());
  if (!naApp()) {
    // Fora da aplicação (npm run dev no browser): descarrega o ficheiro.
    const url = URL.createObjectURL(png);
    const a = document.createElement("a");
    a.href = url;
    a.download = "capa.png";
    a.click();
    URL.revokeObjectURL(url);
    return { caminho: "capa.png (descarregada)", pasta: "", versao: 0, projecto_actualizado: false, aviso: null };
  }
  const headers: Record<string, string> = { "x-peca": encodeURIComponent(dados.peca) };
  if (dados.projecto) headers["x-projecto"] = encodeURIComponent(dados.projecto);
  if (dados.tempoMs !== undefined) headers["x-tempo-ms"] = String(Math.round(dados.tempoMs));
  if (dados.titulo) headers["x-titulo"] = encodeURIComponent(dados.titulo);
  const guardar = () => invoke<CapaGuardada>("capa_guardar", bytes, { headers });
  // O Rust escreve a capa no ficheiro do projecto, que está aberto no Montar: vai na fila das gravações e o que está
  // aberto fica com a capa e com a revisão nova.
  return dados.projecto ? gravarPorFora(dados.projecto, guardar, (p, noDisco) => ({ ...p, capa: noDisco.capa })) : guardar();
}

export async function abrirPasta(pasta: string): Promise<void> {
  if (!naApp() || !pasta) return;
  await invoke("capa_abrir_pasta", { pasta });
}
