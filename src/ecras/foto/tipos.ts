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
}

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
  aberto?: boolean;
  filhas?: Camada[];
  ajuste?: { tipo: string; valores: Record<string, unknown>; semEfeito: boolean };
  filtro?: { comando: string; valores: Record<string, number> };
  texto?: TextoDaCamada;
  cor?: string;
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
