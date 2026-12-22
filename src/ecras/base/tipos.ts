// Tipos partilhados pelos ecrãs. A ligação ao Hub (inicio/paraOInicio.ts) preenche-os.

/** Estado da peça como o Hub o conhece. O editor só lê «aprovado» / «alterações pedidas». */
export type EstadoPeca =
  | "por_filmar"
  | "brutos_a_chegar"
  | "em_edicao"
  | "para_aprovar"
  | "alteracoes_pedidas"
  | "aprovado";

/** Um destino do vídeo. A tabela dos destinos vive no Hub (uma regra, um sítio). */
export interface Destino {
  id: string;
  nome: string;
  largura: number;
  altura: number;
  proporcao: string;
  imagensPorSegundo: string;
  video: string;
  audio: string;
  volume: string;
  /** Faixa de duração para planear (ex.: «7 a 60 s»). */
  duracaoMaxima: string;
  /** Formatos de saída quando há mais de um (anúncio Meta: 9:16 e 4:5). */
  formatos?: { largura: number; altura: number; proporcao: string }[];
  zonasSeguras: string;
}

/** Nota de quem aprova. `tempo` em segundos, se o Hub o guardar; sem tempo vem como texto. */
export interface NotaPorResolver {
  tempo?: number;
  texto: string;
  autor?: string;
}

export interface CenaEmFalta {
  cena: string;
  motivo: string;
}

/** Peça do Hub tal como aparece na fila do editor. */
export interface PecaNaFila {
  id: string;
  tipo: string;
  titulo: string;
  estado: EstadoPeca;
  /** Data do prazo, AAAA-MM-DD. */
  prazo: string;
  resumo: string;
  /** Ids dos destinos definidos no criativo («Para onde vai»). */
  destinos: string[];
  notas: NotaPorResolver[];
  faltaFilmar: CenaEmFalta[];
  /** Código da marca da peça no Hub (`marketing_marcas.codigo`), para a capa e as legendas. */
  marca?: string | null;
  /** Ficheiro `.hnestudio` do projecto da peça, quando já existe (formato da F1, docs/projecto.md). */
  projecto?: string;
}

/** Estado da ligação ao Hub, mostrado sempre no ecrã. */
export type LigacaoHub = "por_ligar" | "a_ligar" | "ligado" | "sem_rede";
