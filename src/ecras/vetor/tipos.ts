// O que o motor do Vetor diz (motor-vetor/src/motor.rs, guias.rs e estado.rs). Medidas do documento em pontos; o que vem
// nos quadros já vem em píxeis de ecrã.

export type Ponto = [number, number];

/** A janela por onde se vê o documento (motor-vetor/src/vista.rs). */
export interface Vista {
  x: number; y: number; zoom: number; rotacao: number;
  largura: number; altura: number; densidade: number;
  fundo: [number, number, number];
  contornos: boolean; pranchetas: boolean; guias: boolean; guiasInteligentes: boolean; grelha: boolean;
  encaixarNaGrelha: boolean; encaixarNoPixel: boolean; encaixarNoPonto: boolean; encaixarNoTexto: boolean;
  previsaoEmPixeis: boolean; caixa: boolean; cantos: boolean; contornosDaSeleccao: boolean; soAPrancheta: boolean; prancheta: number;
}

export type Cor = [number, number, number] | [number, number, number, number];
export interface Celula { nome: string; texto: string; escrito: boolean; activa: boolean; escolhida: boolean; errada: boolean }
/** Uma marca ou uma guia, pela ordem em que se desenha. */
export interface Marca {
  k: string;
  d?: string; p?: Ponto | Ponto[]; a?: Ponto; b?: Ponto; c?: Cor | null; w?: number; t?: boolean; cheia?: boolean; suave?: boolean;
  forma?: "bola" | "quadrado" | "losango"; passar?: boolean; chave?: boolean; dentro?: boolean; texto?: string; angulo?: number; celulas?: Celula[]; espaco?: [Ponto, number] | null;
}
export type PedidoDoMotor = { dialogo: string; p: unknown } | { painel: string } | { recado: string };

export interface Quadro<T = unknown> {
  tela: [number, number] | null;
  marcas: Marca[];
  guias: Marca[];
  cursor: unknown;
  anel: number | null;
  ferramenta: string;
  ocupada: boolean;
  tiques: boolean;
  escreve: boolean;
  seleccao: number[];
  revisao: number;
  mudou: boolean;
  pedidos: PedidoDoMotor[];
  resultado: T;
  /** Milissegundos no motor: a tela, e tudo. */
  ms: [number, number];
  pixeis: Uint8ClampedArray<ArrayBuffer>;
}

export type TipoDeEvento = "baixo" | "arrasta" | "cima" | "passa" | "duplo" | "triplo";
/** `m`: as teclas em baixo, `s` Shift, `a` Alt, `c` Ctrl, `e` espaço. `p`: a pressão da caneta. */
export interface Evento { t: TipoDeEvento; x: number; y: number; m: string; p?: number }

export interface Aviso { codigo: string; detalhe: string }

export interface DadosDoTrabalho {
  titulo: string;
  /** O ficheiro que se abriu para começar, se houve: não se grava por cima dele sem perguntar. */
  origem: string | null;
  largura: number;
  altura: number;
  miniatura: string | null;
  /** O pedido de placa do Hub, se é de um. */
  placa?: { id: string } | null;
}
export interface Trabalho { caminho: string; mexido_ms: number; dados: DadosDoTrabalho | null }
