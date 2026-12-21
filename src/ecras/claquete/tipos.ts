// Tipos da F2 (lista de planos e claquete QR). Espelham src-tauri/src/claquete/*.rs —
// quem mudar um muda o outro no mesmo commit.

export interface RefClaquete {
  peca_id: string;
  cena: number;
  plano: number;
  take: number;
}

export interface Take {
  numero: number;
  /** segundos desde 1970 em que o Davi carregou «Gravei este take» */
  gravado_em: number | null;
  /** caminho do bruto original, quando já foi importado e arrumado */
  bruto: string | null;
}

export interface Plano {
  numero: number;
  descricao: string;
  takes: Take[];
}

export interface Cena {
  numero: number;
  titulo: string;
  planos: Plano[];
}

export interface ListaDePlanos {
  peca_id: string;
  peca_titulo: string;
  cenas: Cena[];
  /** roteiro do Hub de onde saíram as cenas (null = exemplo ou mexida à mão) */
  roteiro_usado: string | null;
  /** prazo da peça no Hub (AAAA-MM-DD) */
  prazo: string | null;
  /** a peça saiu da fila do Davi: a lista guarda-se mas não aparece */
  fora_da_fila: boolean;
  /** os 5 planos de apoio por omissão já foram acrescentados (apagados, não voltam) */
  apoio_acrescentado: boolean;
}

/** Título da cena com os planos de apoio por omissão (igual a modelo.rs). */
export const TITULO_APOIO = "Planos de apoio";

export interface BrutoPorArrumar {
  caminho: string;
  motivo: string;
  /** o nome segue `AAAAMMDD_rubrica_peça_take` */
  nome: { data: string; rubrica: string; peca: string; take: number } | null;
  /** peça e take propostos pelo nome (uma só peça da fila corresponde) */
  proposta: { peca_id: string; peca_titulo: string; take: number } | null;
}

export interface Dados {
  listas: ListaDePlanos[];
  por_arrumar: BrutoPorArrumar[];
  /** brutos que começam com silêncio da sala → trecho (amostra de ruído) */
  amostras_de_ruido: Record<string, Trecho>;
}

export interface Trecho {
  inicio_ms: number;
  fim_ms: number;
}

/** «0,0–5,5 s» */
export const trechoEmTexto = (t: Trecho) =>
  `${(t.inicio_ms / 1000).toFixed(1).replace(".", ",")}–${(t.fim_ms / 1000).toFixed(1).replace(".", ",")} s`;

export interface FaltaFilmar {
  peca_id: string;
  peca_titulo: string;
  cena: number;
  cena_titulo: string;
  plano: number;
  descricao: string;
  estado: "por filmar" | "gravado, bruto por importar";
  prazo: string | null;
}

export interface InfoTelemovel {
  ligado: boolean;
  endereco: string | null;
  codigo: string;
  qr_svg: string | null;
  emparelhados: number;
  aviso: string | null;
}

export interface ResultadoBruto {
  caminho: string;
  estado: "arrumado" | "sem_qr" | "erro";
  claquete: RefClaquete | null;
  mensagem: string;
  amostra_ruido: Trecho | null;
}

export const nomeDoFicheiro = (caminho: string) => caminho.split(/[\\/]/).pop() ?? caminho;
