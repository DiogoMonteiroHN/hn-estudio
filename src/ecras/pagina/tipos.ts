// O que o motor da Página diz (motor-pagina/src/motor.rs, guias.rs e estado.rs). Medidas do documento em pontos; o que vem
// nos quadros já vem em píxeis de ecrã.
import type { Aviso, Ponto } from "../vetor/tipos";

export type { Aviso, DadosDoTrabalho, Evento, Ponto, TipoDeEvento, Trabalho } from "../vetor/tipos";
export type Caixa = [number, number, number, number];

/** A janela por onde se vê o documento (motor-pagina/src/vista.rs). */
export interface Vista {
  x: number; y: number; zoom: number;
  largura: number; altura: number; densidade: number;
  fundo: [number, number, number];
  modo: "normal" | "previsao" | "sangria";
  guias: boolean; molduras: boolean; ligacoes: boolean; ocultos: boolean; linhasDeBase: boolean; grelha: boolean;
  guiasInteligentes: boolean; encaixarNasGuias: boolean; encaixarNaGrelha: boolean; guiasTrancadas: boolean;
}

/** Uma marca ou uma guia, pela ordem em que se desenha. */
export interface Marca {
  k: string;
  que?: string; d?: string; p?: Ponto | Ponto[]; a?: Ponto; b?: Ponto; c?: string; w?: number; t?: boolean; cheia?: boolean;
  chave?: boolean; texto?: string; estado?: "excede" | "ligada" | "vazia"; id?: number; centro?: Ponto;
}
export type PedidoDoMotor = { dialogo: string; p: Record<string, any> } | { vista: Record<string, any> } | { escolher: string; p: unknown };

export interface Quadro<T = unknown> {
  tela: [number, number] | null;
  marcas: Marca[];
  guias: Marca[];
  cursor: unknown;
  ferramenta: string;
  /** A meio de um gesto. */
  ocupada: boolean;
  /** Ainda há imagens por ler: pede-se outro quadro. */
  tiques: boolean;
  escreve: boolean;
  mestras: boolean;
  seleccao: number[];
  revisao: number;
  mudou: boolean;
  pedidos: PedidoDoMotor[];
  resultado: T;
  pixeis: Uint8ClampedArray<ArrayBuffer>;
}

export interface PaginaDaFolha { indice: number | null; nome: string; caixa: Caixa; mestra: string | null; margens: { top: number; bottom: number; inside: number; outside: number }; colunas: number; intervalo: number }
export interface Folha { caixa: Caixa; origem: number[]; paginas: PaginaDaFolha[] }
export interface Mestra { id: number; label: string; basedOn: string | null; items: number }
export interface Camada { id: number; name: string; color: [number, number, number]; visible: boolean; locked: boolean; printable: boolean }
export interface TintaDaPagina { swatch: string; tint: number }
export interface Objecto {
  id: number; nome: string; tipo: "texto" | "imagem" | "grupo" | "moldura"; caixa: Caixa;
  cheio: TintaDaPagina; traco: TintaDaPagina & { weight: number; align: string; type: { kind: string } };
  trancado: boolean; cantos: { corners: { shape: string; size: number }[] }; opacidade: number;
  contorno: { mode: string; offsets: [number, number, number, number] };
  sombra: { on: boolean; distance: number; size: number; opacity: number; angle: number; color: string };
  estilo: string;
  caixaDeTexto?: { columns: number; gutter: number; inset: [number, number, number, number]; verticalJustification: string; autoSize: string };
  historia?: number; ligadas?: number; ultima?: boolean;
  imagem?: { medida: [number, number]; xf: number[] };
}
export interface TextoEscolhido {
  letra: {
    fontFamily: string; fontStyle: string; size: number; leading: { kind: "auto" } | { kind: "points"; value: number };
    tracking: number; hScale: number; vScale: number; baselineShift: number; fill: string; capitalization: string; position: string;
    underline: boolean; strikethrough: boolean; language: string;
  };
  paragrafo: {
    align: string; autoLeading: number; leftIndent: number; rightIndent: number; firstLineIndent: number; spaceBefore: number; spaceAfter: number;
    dropCapLines: number; dropCapChars: number; hyphenate: boolean; listType: string; keepWithNext: number;
  };
  estilo: string; estiloLetra: string; marcado: boolean; tabela: { tabela: number; linha: number; coluna: number } | null;
}

/** O que os painéis mostram. */
export interface Estado {
  titulo: string;
  paginas: number;
  medida: { pageWidth: number; pageHeight: number; facingPages: boolean };
  sangria: [number, number, number, number];
  folhas: Folha[];
  mestras: Mestra[];
  aEditarMestras: boolean;
  camadas: Camada[];
  camada: number;
  estilos: { paragraph: string[]; character: string[]; object: string[] };
  /** `lisa`: nem tom, nem degradê, nem «nenhuma». */
  amostras: { nome: string; hex: string | null; lisa: boolean }[];
  objecto: Objecto | null;
  lugar: { caixa: Caixa; pagina: Ponto; regua: Ponto; indice: number | null; roda: number } | null;
  quantos: number;
  conteudo: boolean;
  texto: TextoEscolhido | null;
  celulas: boolean;
  /** O fundo e o traço das células escolhidas; nulo onde não são todas iguais. */
  celula: { fundo: string | null; traco: string | null } | null;
  desfazer: string | null;
  refazer: string | null;
  ferramenta: string;
  revisao: number;
  abertura: number;
}

/** O que está mal no documento. Os graves não deixam exportar sem alguém dizer que sim, um a um. */
export interface Problema { codigo: string; chave: string; detalhe: string; quantas: number; pagina: string | null; mestra?: string | null; objecto: number | null; grave: boolean }
export interface Verificacao { problemas: Problema[]; avisos: Problema[]; idml: Record<string, number | boolean> }
/** Um ficheiro do InDesign já lido, à espera de se aceitar o que muda. */
export interface EmEspera { espera: true; avisos: Aviso[]; problemas: Problema[]; imagens: string[]; justificados: number }
export interface Letra { familia: string; estilos: string[] }
