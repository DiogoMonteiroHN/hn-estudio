// Chamadas à parte Rust que vê os brutos (src-tauri/src/ia/comandos.rs).
import { invoke } from "@tauri-apps/api/core";
import type { Motor } from "../corte/api";
import type { Bruto, Clip, Curto, Critica, Decisao, Defeito, Ia, Percebido, PlanoVisto, Projecto, Proposta, Sugestao, TrechoDoBruto } from "../corte/projecto";
import type { RecorteDoPlano, Saltos } from "./enquadrarPlanos";
import type { Pronta } from "./outras";

export interface EstadoDoBruto {
  bruto_id: string;
  /** Já se dividiu em planos: o custo é uma conta, não um palpite. */
  preparado: boolean;
  por_ver: number;
  /** Quanto custa ver o que falta, em dólares. */
  custo: number;
  /** Planos vistos com outro objectivo, e quanto custa voltar a vê-los. Só se o Davi quiser. */
  rever: number;
  custo_de_rever: number;
  /** Visto antes de a IA dar uma nota a cada imagem. */
  antigo?: boolean;
  /** Visto sem as regras de agora deste objectivo: só se vê outra vez se se pedir. */
  regras_antigas?: boolean;
  /** Quanto já se gastou com este bruto, em todas as peças. */
  gasto: number;
  planos: PlanoVisto[];
  /** O maior trecho seguido que não está preto nem desfocado; `null` se ainda não se mediu. */
  maior_bom_ms: number | null;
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
export const iaVer = (projecto: Projecto, brutoId: string, rever = false) =>
  invoke<{ estado: EstadoDoBruto; custou: number; aviso: string | null }>("ia_ver", { projecto, brutoId, rever });
export const iaCancelar = () => invoke<void>("ia_cancelar");
export const iaImagem = (bruto: Bruto, ms: number) => invoke<string | null>("ia_imagem", { bruto, ms });

/** Para que é o vídeo e como foi filmado. PAGA-SE uma vez: com o mesmo material devolve o que o projecto já tem. */
export const iaPerceber = (projecto: Projecto) => invoke<{ percebido: Percebido; custou: number }>("ia_perceber", { projecto });

export interface Montado {
  sugestoes: Sugestao[];
  decisoes: Decisao[];
  avisos: string[];
  capitulos: NonNullable<Ia["capitulos"]>;
  frases?: Ia["frases"];
  /** O que a IA viu de perto e não está bem filmado. */
  mal_filmado?: TrechoDoBruto[];
  /** Nada do que se escolheu estava bem filmado, e entrou este na mesma. */
  menos_mau?: { trecho: TrechoDoBruto; o_que: string };
  custou: number;
  /** Falso quando se montou só com as regras do corte. */
  com_ia: boolean;
}
/** Textos lidos com as regras de outro objectivo, e quanto custa lê-los outra vez. */
export const iaRelerCusto = (projecto: Projecto) => invoke<{ quantos: number; custo: number }>("ia_reler_custo", { projecto });
export interface CustoTotal {
  ouvir: number;
  /** A vista de olhos a tudo, para perceber para que é o vídeo. */
  perceber: number;
  ler: number;
  ver: number;
  montar: number;
  /** A IA a ver o vídeo já acabado. */
  ver_no_fim: number;
  total: number;
  /** Fora do total: ver outra vez os que se viram antes das regras de agora, e quantos são. */
  rever: number;
  por_rever: number;
  /** Fora do total: o que custa ver no fim se, depois de percebido, não for uma aula. */
  se_vir_no_fim: number;
  /** O que ainda se pode gastar hoje, de todos; `null` se não se sabe. */
  resta_hoje: number | null;
  /** Algum destes vídeos já se ouviu ou viu neste computador: isto demora menos do que com vídeos novos. */
  ja_guardado: boolean;
}
/** A conta toda do que falta, antes de começar. `motor`: com qual se vai ouvir. */
export const iaCustoTotal = (projecto: Projecto, motor: Motor) => invoke<CustoTotal>("ia_custo_total", { projecto, motor });
export const iaMontarCusto = (projecto: Projecto) => invoke<number>("ia_montar_custo", { projecto });
/** Com `comIa` PAGA-SE (poucos cêntimos). `duracaoS` é a faixa do destino, em segundos. */
export const iaMontar = (projecto: Projecto, duracaoS: [number, number] | null, comIa: boolean) =>
  invoke<Montado>("ia_montar", { projecto, duracaoS, comIa });

export interface Troca {
  pedido: string;
  resposta: string;
}
export const iaPedirCusto = (projecto: Projecto) => invoke<number>("ia_pedir_custo", { projecto });
const noCursor = (c: Clip) => ({ bruto_id: c.bruto_id, entrada_ms: c.entrada_ms, saida_ms: c.saida_ms, tapado: Boolean(c.por_cima) });
/** Tira o plano que está à frente, sem IA nem custo. */
export const iaTirarPlano = (projecto: Projecto, clip: Clip, pedido: string) =>
  invoke<{ projecto: Projecto | null; resposta: string }>("ia_tirar_plano", { projecto, cursor: noCursor(clip), pedido });
/** PAGA-SE (poucos cêntimos). `projecto` é o mudado nos planos, na cor e na voz, ou `null`; `outras`, o resto (`outras.ts`); `faltou`, o que não se fez. */
export const iaPedir = (projecto: Projecto, pedido: string, cursor: Clip | null, antes: Troca[]) =>
  invoke<{ projecto: Projecto | null; outras: Pronta[]; resposta: string; faltou: string; custou: number }>("ia_pedir", {
    projecto,
    pedido,
    cursor: cursor && noCursor(cursor),
    antes,
  });

/** Um plano já visto; `bruto.id` é o do guardado, não o de um projecto. */
export interface Achado {
  plano: PlanoVisto;
  bruto: Bruto;
  /** O ficheiro está ao alcance agora. */
  existe: boolean;
}
export interface Procura {
  /** Quantos brutos a IA já viu neste computador. */
  brutos: number;
  achados: Achado[];
  mais: number;
}
/** Procura no que já se viu. Não custa nada. */
export const iaProcurar = (texto: string) => invoke<Procura>("ia_procurar", { texto });

export interface Aprendido {
  perguntas: { chave: string; frase: string }[];
  regras: { chave: string; frase: string }[];
}
/** O que já se aprendeu; com um projecto, repara antes no que o Davi lá mudou. */
export const iaAprendido = (projecto: Projecto | null) => invoke<Aprendido>("ia_aprendido", { projecto });
export const iaAprender = (chave: string, sim: boolean) => invoke<Aprendido>("ia_aprender", { chave, sim });
export const iaEsquecer = (chave: string) => invoke<Aprendido>("ia_esquecer", { chave });

export const iaPropostasCusto = (projecto: Projecto) => invoke<number>("ia_propostas_custo", { projecto });
/** PAGA-SE. Versões diferentes do mesmo material; `nota` diz porque são menos. Não muda o projecto. */
export const iaPropostas = (projecto: Projecto, duracaoS: [number, number] | null) =>
  invoke<{ propostas: Proposta[]; nota: string; custou: number }>("ia_propostas", { projecto, duracaoS });

/** O que custa procurar os vídeos curtos de uma gravação: ouvir o que falta e lê-la. */
export const iaCurtosCusto = (projecto: Projecto) => invoke<{ ouvir: number; ler: number }>("ia_curtos_custo", { projecto });
/** PAGA-SE. Os trechos que davam um vídeo sozinhos, do mais forte para o mais fraco. Não muda o projecto. */
export const iaCurtos = (projecto: Projecto) => invoke<{ curtos: Curto[]; nota: string; custou: number }>("ia_curtos", { projecto });
export interface ContaDosCurtos {
  /** O que custa fazer cada um, em dólares, e o que ocupa no disco. `erro`: porque já não se pode fazer. */
  curtos: { id: string; dolares: number; bytes: number; erro: string | null }[];
  livre: number | null;
  resta_hoje: number | null;
}
export const iaCurtosConta = (projecto: Projecto) => invoke<ContaDosCurtos>("ia_curtos_conta", { projecto });
/** Corta o trecho do ficheiro original e devolve o projecto dele, por gravar. `projecto` tem de ter já o curto na lista. */
export const curtoCriar = (projecto: Projecto, caminho: string, curtoId: string) => invoke<Projecto>("curto_criar", { projecto, caminho, curtoId });

export const iaEspectadorCusto = (projecto: Projecto) => invoke<number>("ia_espectador_custo", { projecto });
/** Exporta o vídeo às escondidas e mostra-o à IA. PAGA-SE. */
export const iaEspectador = (projecto: Projecto) => invoke<{ critica: Critica; custou: number }>("ia_espectador", { projecto });
/** Faz a correcção de um ponto. Não custa nada; `projecto` é o mudado, ou `null` se já não encaixa. */
export const iaEspectadorCorrigir = (projecto: Projecto, ponto: string) =>
  invoke<{ projecto: Projecto | null; resposta: string }>("ia_espectador_corrigir", { projecto, ponto });

export interface VistoNoFim {
  defeitos: Defeito[];
  /** Os clips por que a IA não respondeu. */
  por_ver: string[];
  /** Porque não conta como visto, mesmo tendo-se pago. */
  porque: string | null;
  custou: number;
}
/** Quanto custa vê-lo todo, ou só os planos `so`. */
export const iaVerAcabadoCusto = (projecto: Projecto, so: string[] = []) => invoke<number>("ia_ver_acabado_custo", { projecto, so });
/** Exporta o vídeo às escondidas e pergunta à IA pelos defeitos dele. PAGA-SE. `so`: os clips que mudaram; vazio = todos. */
export const iaVerAcabado = (projecto: Projecto, so: string[] = []) => invoke<VistoNoFim>("ia_ver_acabado", { projecto, so });
/** Corrige o que tem correcção certa. Não custa nada; `projecto` é o mudado, ou `null` se não havia nada a fazer sozinho. */
export const iaCorrigirAcabado = (projecto: Projecto, defeitos: Defeito[]) =>
  invoke<{ projecto: Projecto | null; defeitos: Defeito[]; feito: string[] }>("ia_corrigir_acabado", { projecto, defeitos });

/** Um projecto que não se grava, para conferir vídeos em Filmar. E os que não se leram: [caminho, motivo]. */
export const iaConferir = (caminhos: string[]) => invoke<[Projecto, [string, string][]]>("ia_conferir", { caminhos });

/** Quanto custa escolher as transições; 0 = não há nada a escolher. */
export const iaPassagensCusto = (projecto: Projecto) => invoke<number>("ia_passagens_custo", { projecto });
/** PAGA-SE. As transições escolhidas e o que falta entre os planos. `projecto` é o mudado, ou `null` se não se perguntou. */
/** Que planos acertar para a unha ficar sempre no mesmo sítio (`ia/enquadrar.rs`). Não custa nada. */
export interface Enquadramento {
  tirar: string[];
  decisao: Decisao | null;
}
export const iaEnquadrar = (projecto: Projecto) => invoke<Enquadramento>("ia_enquadrar", { projecto });
export interface Alternativa {
  trecho: { bruto_id: string; inicio_ms: number; fim_ms: number };
  descricao: string;
  /** O que convém saber antes de o escolher; vazio = nada. */
  nota: string;
}
/**
 * Os que podem ir para o lugar deste plano, o melhor primeiro, ou a frase que diz porque não há nenhum (`ia/trocar.rs`). `tapa`: para ir por cima
 * de quem fala, entre estas durações. Não custa nada.
 */
export const iaAlternativas = (projecto: Projecto, clipId: string, tapa: [number, number] | null) =>
  invoke<{ planos: Alternativa[]; falta: string }>("ia_alternativas", { projecto, clipId, tapa });
/** Os planos em que muda a parte que se vê (`ia/recortar.rs`). Não custa nada. */
export const iaRecortar = (projecto: Projecto) => invoke<RecorteDoPlano[]>("ia_recortar", { projecto });
/** Os planos que se chegam um pouco nos cortes a meio da fala, e quantos cortes disfarçam (`ia/saltos.rs`). Não custa nada. */
export const iaSaltos = (projecto: Projecto) => invoke<Saltos>("ia_saltos", { projecto });
export const iaPassagens = (projecto: Projecto) => invoke<{ projecto: Projecto | null; transicoes: number; movimentos: number; faltas: number; custou: number }>("ia_passagens", { projecto });
export const iaCamarasCusto = (projecto: Projecto) => invoke<number>("ia_camaras_custo", { projecto });
/** PAGA-SE. A câmara de cada momento, numa aula com várias. */
export const iaCamaras = (projecto: Projecto) => invoke<{ projecto: Projecto | null; trocas: number; custou: number }>("ia_camaras", { projecto });
/** Os planos por cima de quem fala (`ia/por_cima.rs`): a linha do tempo e as escolhas como ficam. Nada disto custa. */
export interface Postos {
  clips: Clip[];
  decisoes: Decisao[];
  /** Quantos se puseram agora. */
  postos: number;
  avisos: string[];
}
/** Põe os que a montagem deixou por pôr, com os cortes já no sítio. */
export const iaPorCima = (projecto: Projecto) => invoke<Postos>("ia_por_cima", { projecto });
/** Tira o de uma escolha, ou volta a pô-lo. */
export const iaPorCimaDesfazer = (projecto: Projecto, id: string) => invoke<Postos>("ia_por_cima_desfazer", { projecto, id });
/** Põe este trecho por cima de quem fala neste clip, a partir de `aosMs` do vídeo; sem `postos`, o aviso diz porquê. Não custa nada. */
export const iaPorCimaPor = (projecto: Projecto, clipId: string, aosMs: number, de: TrechoDoBruto, viu: string) => invoke<Postos>("ia_por_cima_por", { projecto, clipId, aosMs, de, viu });
/** Tira o que se vê neste clip, de uma ponta à outra. */
export const iaPorCimaTirar = (projecto: Projecto, clipId: string) => invoke<Postos>("ia_por_cima_tirar", { projecto, clipId });
/** Desfaz uma escolha de câmara, ou volta a pô-la. Não custa nada. */
export const iaCamarasDesfazer = (projecto: Projecto, id: string) => invoke<Projecto>("ia_camaras_desfazer", { projecto, id });
