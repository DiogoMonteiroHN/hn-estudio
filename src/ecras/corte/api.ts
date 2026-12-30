// Chamadas à parte Rust do primeiro corte (src-tauri/src/corte).
import { invoke } from "@tauri-apps/api/core";
import type { Origem } from "./edicao";
import type { Bruto, Clip, LinhaDoTempo, Projecto, Sugestao } from "./projecto";

export interface Importado {
  caminho: string;
  bruto: Bruto | null;
  erro: string | null;
  /** F2: o QR do bruto é de outra peça — a cena/plano não foram usados (mostrar ao Davi). */
  aviso: string | null;
  /** Está numa pasta da rede (NAS). */
  na_rede: boolean;
}

type Resultado<T> = { Ok: T } | { Err: string };

export interface EstadoFerramentas {
  ffmpeg: Resultado<string>;
  ffprobe: Resultado<string>;
}

/** `pecaIdHub`: a peça do Hub deste projecto, para recusar a claquete de um QR de outra peça. */
export const brutosImportar = (caminhos: string[], pecaIdHub?: string | null, pedido?: string) =>
  invoke<Importado[]>("brutos_importar", { caminhos, pecaIdHub: pecaIdHub ?? null, pedido: pedido ?? null });
export const ferramentasEstado = () => invoke<EstadoFerramentas>("ferramentas_estado");
export const ficheirosExistem = (caminhos: string[]) => invoke<boolean[]>("ficheiros_existem", { caminhos });

export const EXTENSOES_VIDEO = ["mp4", "MP4", "mov", "MOV", "mxf", "MXF", "m4v", "M4V", "mts", "MTS"];
/** Um gravador à parte também entra: serve de microfone numa aula (ecras/camaras). */
export const EXTENSOES_GRAVADOR = ["wav", "WAV", "mp3", "MP3", "m4a", "M4A", "aac", "flac"];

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
  avisos: string[];
}
export interface Relatorio {
  ficheiro: string;
  /** Ex.: o nome pedido estava preso e o vídeo ficou com outro. */
  aviso: string | null;
  duracao_ms: number;
  codificador: string;
  /** «gravado: placa NVIDIA; lido pela placa …» (as exportações antigas não o têm). */
  feito_por?: string;
  volume_original_lufs: number | null;
  volume_alvo_lufs: number;
  legendas: number;
  /** Em quantas partes se fez e quantas foi preciso fazer agora; o resto já estava feito (as exportações antigas não o têm). */
  partes?: number;
  refeitas?: number;
}
export interface Progresso { etapa: string; texto: string; fraccao: number | null }

export const modelosEstado = () => invoke<EstadoModelo[]>("modelos_estado");
export const modeloDescarregar = (modelo: NomeModelo) => invoke<void>("modelo_descarregar", { modelo });
export type Motor = "scribe" | "whisper";
/** `novos`: brutos sem transcrição · `claude`: só o Claude, onde ainda não leu · `de_novo`: todos outra vez. */
export type ModoAnalise = "novos" | "ouvir" | "claude" | "reler" | "de_novo";
export const corteAnalisar = (projecto: Projecto, motor: Motor, modelo: NomeModelo, modo: ModoAnalise = "novos") =>
  invoke<Analise>("corte_analisar", { projecto, motor, modelo, modo });

/** O que uma análise interrompida já tinha transcrito e não chegou ao ficheiro do projecto (`null` se nada). */
export const corteRecuperar = (caminho: string, projecto: Projecto) =>
  invoke<Analise | null>("corte_recuperar", { caminho, projecto });


export interface GanchosDeTeste { importar: string | null; exportar: string | null; musica: string | null; pasta: string | null; foto?: string | null; vetor?: string | null; vetor_colocar?: string | null; pagina?: string | null; pagina_colocar?: string | null; envato: boolean }
let ganchos: Promise<GanchosDeTeste> | null = null;
/** Ganchos dos testes automáticos (HN_TESTE_IMPORTAR / HN_TESTE_EXPORTAR / HN_TESTE_MUSICA / HN_TESTE_PASTA / HN_TESTE_FOTO); null no uso normal. */
export const testeGanchos = () =>
  (ganchos ??= invoke<GanchosDeTeste>("teste_ganchos").catch((): GanchosDeTeste => ({ importar: null, exportar: null, musica: null, pasta: null, foto: null, envato: false })));
export const corteSugerir = (projecto: Projecto) => invoke<Sugestao[]>("corte_sugerir", { projecto });
export const corteMontar = (projecto: Projecto) => invoke<LinhaDoTempo>("corte_montar", { projecto });
/** Os clips depois de uma decisão (`mudadas`) ou de brutos novos, sem deitar fora o que se editou à mão. */
export const corteAcertar = (projecto: Projecto, mudadas: string[], novos: string[]) =>
  invoke<{ clips: Clip[]; avisos: string[] }>("corte_acertar", { projecto, mudadas, novos });
export const corteExportar = (projecto: Projecto, saida: string) =>
  invoke<Relatorio>("corte_exportar", { projecto, saida });

export function megabytes(b: number): string {
  return b >= 1e9 ? `${(b / 1e9).toFixed(1).replace(".", ",")} GB` : `${Math.round(b / 1e6)} MB`;
}
export const corteVerificar = (projecto: Projecto) => invoke<string[]>("corte_verificar", { projecto });

export interface Alteracao { inicio_ms: number; antes: string; depois: string }
export interface VerificacaoLegendas {
  blocos: Projecto["legendas"]["blocos"];
  /** De onde vem cada palavra dos blocos, pela mesma ordem. */
  origens: Origem[];
  diferencas: string[];
  alteracoes: [string, Alteracao][];
}
export const corteLegendasVerificar = (projecto: Projecto) =>
  invoke<VerificacaoLegendas>("corte_legendas_verificar", { projecto });
/** Bytes que a exportação ocupa. `temporario`: a mais, só enquanto exporta (0 num vídeo curto). */
export const corteExportarEspaco = (projecto: Projecto) =>
  invoke<{ video: number; temporario: number; livre: number | null }>("corte_exportar_espaco", { projecto });
/** Pára a exportação a correr (o `corteExportar` em curso falha com `EXPORTACAO_CANCELADA`). */
export const corteExportarCancelar = () => invoke<void>("corte_exportar_cancelar");
export const EXPORTACAO_CANCELADA = "exportação cancelada";

// ───────── Cópias comprimidas dos brutos, para o Drive (F2 · src-tauri/src/corte/arquivo.rs) ─────────

export interface ResultadoDoArquivo {
  copias: { bruto_id: string; comprimido: NonNullable<Bruto["comprimido"]>; em_cache: boolean; demorou_ms: number }[];
  /** os brutos que não deram; os outros ficam feitos na mesma */
  erros: { bruto_id: string; nome: string; mensagem: string }[];
}
/** Evento `arquivo-progresso`. */
export interface ProgressoDoArquivo { bruto_id: string; nome: string; numero: number; total: number; fraccao: number }

/** Faz as cópias dos brutos da linha do tempo; as já feitas reaproveitam-se. Gravar cada `comprimido` no projecto. */
export const arquivoFazer = (projecto: Projecto) => invoke<ResultadoDoArquivo>("arquivo_fazer", { projecto });
export const arquivoCancelar = () => invoke<void>("arquivo_cancelar");
/** De onde se lê cada bruto agora: o original, a cópia comprimida (sem o disco, ou com outro vídeo no lugar) ou nada. */
export interface FonteDoBruto {
  bruto_id: string;
  de: "original" | "copia" | "nenhuma";
  /** no caminho do original está outro vídeo */
  trocado: boolean;
  /** a cópia tem menos resolução do que o destino pede */
  curta: boolean;
}
/** O que não se encontra neste computador, e o que se achou agora noutro sítio (corte/sitios.rs). */
export interface Procura {
  fontes: FonteDoBruto[];
  /** brutos sem fonte nenhuma que nem cópia de ver têm */
  sem_nada: string[];
  /** os caminhos da música e dos sons */
  sons_em_falta: string[];
  ligados: number;
  /** nomes: há dois que servem e são diferentes */
  em_duvida: string[];
  /** não se viu tudo */
  parou: boolean;
}
/** Sem `pasta`, só nos sítios óbvios: a mesma pasta noutro disco, onde estavam os outros, ao pé do projecto. */
export const brutosProcurar = (projecto: Projecto, caminho: string, pasta: string | null) => invoke<Procura>("brutos_procurar", { projecto, caminho, pasta });
/** Pasta das cópias neste computador: também é para aqui que se descarregam as do Drive. */
export const arquivoPasta = () => invoke<string>("arquivo_pasta");
