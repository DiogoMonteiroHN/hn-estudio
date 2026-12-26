// Ritmo · chamadas ao Rust (src-tauri/src/ritmo/).
import { invoke } from "@tauri-apps/api/core";
import type { Clip, EstiloLegendas, Momentos, Musica, Projecto, QuemManda, Ritmo, Som, Traducao } from "../corte/projecto";

export interface Contagem {
  ficheiro: string;
  bpm: number | null;
  /** Vazio = não tem batida que se siga. */
  batidas_ms: number[];
  fortes_ms: number[];
  compassos: NonNullable<Ritmo["compassos"]>;
  pausas_ms: NonNullable<Ritmo["pausas_ms"]>;
  remate: NonNullable<Ritmo["remate"]> | null;
  entradas: NonNullable<Ritmo["entradas"]>;
  versao: number;
  /** O desenho do som, 0 a 1. */
  onda: number[];
}
export const ritmoContar = (caminho: string) => invoke<Contagem>("ritmo_contar", { caminho });

/** Um ficheiro que o editor conhece neste computador (espelho de `ritmo/biblioteca.rs`). */
export interface ItemDaBiblioteca {
  id: string;
  caminho: string;
  nome: string;
  tipo: "musica" | "video";
  duracao_ms: number;
  /** `envato`, `hub`, `outra` (ou `artlist`, só em coisas antigas), ou `null` se ainda não se disse. */
  origem: string | null;
  licenca: string | null;
  /** O ficheiro do certificado da licença, se veio com ela. */
  certificado?: string | null;
  feito_com_ia: boolean;
  entrou_em: string;
  contagem: Contagem | null;
  /** Chegou pela pasta vigiada e falta dizer de onde veio. */
  por_perguntar: boolean;
  /** De onde parece ter vindo. */
  palpite: string | null;
  existe: boolean;
  /** Onde está agora, se mudou de sítio. */
  mudou_para?: string | null;
}
export type RespostaDaOrigem = Pick<ItemDaBiblioteca, "origem" | "licenca" | "feito_com_ia">;
export const bibliotecaLer = () => invoke<ItemDaBiblioteca[]>("biblioteca_ler");
/** Junta uma música do computador e conta-lhe as batidas. */
export const bibliotecaJuntar = (caminho: string) => invoke<ItemDaBiblioteca[]>("biblioteca_juntar", { caminho });
export const bibliotecaResponder = (id: string, { origem, licenca, feito_com_ia }: RespostaDaOrigem) =>
  invoke<ItemDaBiblioteca[]>("biblioteca_responder", { id, resposta: { origem, licenca, feito_com_ia } });
export const bibliotecaTirar = (id: string) => invoke<ItemDaBiblioteca[]>("biblioteca_tirar", { id });
/** Caminho de uma cópia que o ecrã pode tocar. */
export const bibliotecaOuvir = (caminho: string) => invoke<string>("biblioteca_ouvir", { caminho });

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
/**
 * Onde a música deve começar para entrar com força na gama ou no logótipo de um anúncio, ou para acabar com o vídeo nos outros
 * (`ritmo/entrada.rs`), com os cortes acertados a ela, ou porque fica como está.
 */
export interface Comeco {
  inicio_ms: number;
  entrada_ms: number;
  saida_ms: number;
  /** `fim`: o último golpe. `principio`: já não dava, e voltou a começar do princípio. */
  cai_em: "gama" | "logotipo" | "fim" | "principio";
  ms: number;
}
export const ritmoEntrada = (projecto: Projecto, aPedido: boolean) => invoke<{ comeco: Comeco | null; encaixe: Encaixe | null; porque: string | null }>("ritmo_entrada", { projecto, aPedido });
/** Quando soa cada som próprio de um vídeo de publicidade, ou porque não se ouve (`ritmo/momentos.rs`). */
export type OndeSoa = Record<keyof Momentos, { ms: number | null; porque: string | null }>;
export const ritmoMomentos = (projecto: Projecto) => invoke<OndeSoa>("ritmo_momentos", { projecto });
/** A pasta onde o Davi descarrega (espelho de `ritmo/vigia.rs`). */
export interface PastaVigiada {
  pasta: string | null;
  /** A pasta de transferências do computador. */
  sugestao: string | null;
  existe: boolean;
}
export const vigiaLer = () => invoke<PastaVigiada>("vigia_ler");
/** Só conta o que chegar a partir de agora. `null` deixa de vigiar. */
export const vigiaMudar = (pasta: string | null) => invoke<PastaVigiada>("vigia_mudar", { pasta });
/** O que chegou e falta perguntar. */
export const vigiaVer = () => invoke<ItemDaBiblioteca[]>("vigia_ver");

/** Clips acabados de montar do zero: dá-lhes a cor e os efeitos da receita e leva-os às batidas. */
export const ritmoAcabar = (projecto: Projecto) => invoke<Projecto>("ritmo_acabar", { projecto });

/** Espelho de `ritmo/receitas.rs`. */
export interface Receita {
  id: string;
  nome: string;
  resumo: string;
  da_casa: boolean;
  marca: string | null;
  musica: Musica | null;
  origem: string | null;
  licenca: string | null;
  manda: QuemManda;
  /** Cortar nas batidas; `null` = sim. */
  encaixar: boolean | null;
  volume_db: number | null;
  estilo: EstiloLegendas | null;
  som: Som | null;
  visual: Ritmo["visual"];
}
export const receitasLer = () => invoke<Receita[]>("receitas_ler");
export const receitaGuardar = (projecto: Projecto, nome: string) => invoke<Receita>("receita_guardar", { projecto, nome });
export const receitaApagar = (id: string) => invoke<void>("receita_apagar", { id });
export const receitaAplicar = (projecto: Projecto, receita: Receita) => invoke<Projecto>("receita_aplicar", { projecto, receita });

/** Uma versão a exportar (espelho de `ritmo/versoes.rs`). */
export interface Versao {
  /** Id do clip do início; `null` = o vídeo como está. */
  abertura: string | null;
  lingua: string;
  duracao_ms: number;
  /** Toma o lugar do primeiro plano ou entra antes dele. */
  troca: boolean | null;
  /** O que impede de a exportar. */
  falta: string | null;
  por_ler: boolean;
}
export const versoesPlanear = (projecto: Projecto) => invoke<Versao[]>("versoes_planear", { projecto });
export const versoesProjecto = (projecto: Projecto, v: Pick<Versao, "abertura" | "lingua">) =>
  invoke<Projecto>("versoes_projecto", { projecto, abertura: v.abertura, lingua: v.lingua });
/** Traduz o que falta (ou tudo) pelo Hub, com a sessão de quem entrou. */
export const versoesTraduzir = (projecto: Projecto, lingua: string, deNovo: boolean) =>
  invoke<{ traducao: Traducao; novas: number; dolares: number }>("versoes_traduzir", { projecto, lingua, deNovo });
