// O que o motor da Foto diz do documento (motor-foto/src/estado.rs).

/** x, y, largura, altura, em píxeis do documento. */
export type Limites = [number, number, number, number];

export type TipoDeCamada = "pixeis" | "grupo" | "ajuste" | "filtro" | "texto" | "forma" | "objecto" | "cor" | "outra";

export interface TextoDaCamada {
  texto: string;
  familia: string;
  peso: number | null;
  /** Em píxeis, como se vê: já com o que a camada foi esticada. */
  tamanho: number;
  /** Quanto vale na tela um ponto de letra desta camada. */
  escala: number;
  cor: string | null;
  espaco: number | null;
  entrelinha: number | null;
  alinhar: "left" | "center" | "right" | "justify" | null;
  vertical: boolean;
  italico: boolean;
  sublinhado: boolean;
  riscado: boolean;
  falsoNegrito: boolean;
  falsoItalico: boolean;
  /** Os nomes do motor: Normal, SmallCaps, AllCaps; Normal, Superscript, Subscript. */
  maiusculas: string;
  linhaDeBase: string;
  subida: number;
  /** 1 é o normal. */
  larguraDaLetra: number;
  alturaDaLetra: number;
  paragrafo: { alinhar: string; primeira: number; esquerda: number; direita: number; antes: number; depois: number; hifenizar: boolean };
  /** "Point", {Paragraph…} ou {Path…}. */
  caixa: unknown;
  /** Há linhas que não cabem na caixa: o motor não as desenha. */
  naoCabe: boolean;
  /** Onde o texto está e como foi esticado ou rodado: a, b, c, d, x, y. */
  matriz: number[];
  deformado: unknown;
}

export interface Trancas { transparencia: boolean; pixeis: boolean; posicao: boolean; tudo: boolean }
export interface FiltroDaCamada { nome?: string; comando?: string; valores?: Record<string, unknown>; ligado?: boolean }

export interface Camada {
  id: number;
  nome: string;
  tipo: TipoDeCamada;
  visivel: boolean;
  /** 0 a 1. */
  opacidade: number;
  mistura: string;
  recortada: boolean;
  trancada: boolean;
  fundo: boolean;
  /** Tem máscara: ligada ou desligada. `null`: não tem. */
  mascara: boolean | null;
  limites: Limites | null;
  /** Com máscara: o que ela deixa ver, em vez da camada inteira. */
  visto?: Limites;
  aberto?: boolean;
  filhas?: Camada[];
  ajuste?: { tipo: string; valores: Record<string, unknown>; semEfeito: boolean };
  filtro?: { comando: string; valores: Record<string, number> };
  texto?: TextoDaCamada;
  cor?: string;
  /** 0 a 1: a camada sem os efeitos. */
  enchimento: number;
  trancas: Trancas;
  etiqueta: string;
  mascaraPresa?: boolean;
  mascaraDensidade?: number;
  mascaraEsbater?: number;
  mascaraVectorial?: { ligada: boolean; presa: boolean };
  ligada?: unknown;
  moldura?: unknown;
  prancheta?: Limites;
  efeitos?: { ligados: boolean; lista: Record<string, Record<string, unknown>>[] };
  forma?: { viva: Record<string, unknown> | null; semCor: boolean; traco: { largura: number; cor: string | null; alinhar: string; tracejado: number[] } | null };
  /** O de baixo primeiro. */
  filtros?: { command: string; params: Record<string, unknown>; visible: boolean }[];
  preenchimento?: { tipo: "degrade" } | { tipo: "padrao"; nome: string; escala: number; angulo: number };
  filtrosLigados?: boolean;
  /** De um objecto: está rodado, enviesado ou deformado. */
  inclinada?: boolean;
}

export interface Documento {
  largura: number;
  altura: number;
  modo: string;
  bits: number;
  /** Pontos por polegada: o motor mede a letra em pontos. */
  ppp: number;
  activa: number | null;
  seleccionadas: number[];
  seleccao: Limites | null;
  alvoMascara: boolean;
  camadas: Camada[];
  podeDesfazer: boolean;
  podeRefazer: boolean;
  /** Recomeça em cada documento: que imagem é, só com a `abertura`. */
  revisao: number;
  abertura: string;
  /** `agora`: quantos dos `nomes` estão feitos; os seguintes podem refazer-se. */
  historico: { nomes: string[]; agora: number };
  mascaraRapida: boolean;
  canais: { colors: { name: string; visible: boolean }[]; alpha: { index: number; name: string; visible: boolean }[]; compositeVisible: boolean; target: { kind?: string; index?: number } | null } | null;
  caminhos: string[];
  caminhoDeTrabalho: boolean;
  guias: { h: number[]; v: number[] };
  zeroDaRegua: [number, number];
  simetria: { mode: string; center: [number, number]; rotation: number } | null;
  regua: { start: [number, number]; end: [number, number] } | null;
  notas: { position: [number, number]; text: string }[];
  contagem: [number, number][];
}

export interface Aviso {
  codigo: string;
  camada?: string;
  fonte?: string;
  detalhe: string;
}

export interface Resposta<T = unknown> {
  estado: Documento;
  /** x0, y0, x1, y1 do que mudou na imagem; `null` = não se sabe, refaz-se tudo. */
  dano: [number, number, number, number] | null;
  resultado: T;
}

export interface Passo {
  id: string;
  params?: Record<string, unknown>;
}

/** Da peça do Hub só se guarda com o trabalho o que faz falta para continuar. */
export interface PecaDaFoto {
  id: string;
  titulo: string;
  marca: string | null;
  destinos: string[];
}

export interface DadosDoTrabalho {
  titulo: string;
  peca: PecaDaFoto | null;
  /** O ficheiro que se abriu para começar, se houve: não se grava por cima dele sem perguntar. */
  origem: string | null;
  largura: number;
  altura: number;
  miniatura: string | null;
  /** A imagem que já subiu para a peça. */
  entrega?: { versao: string; extensao: string; ficheiro: string; em: string; paraAprovar: boolean } | null;
}

export interface Trabalho {
  caminho: string;
  mexido_ms: number;
  dados: DadosDoTrabalho | null;
}
