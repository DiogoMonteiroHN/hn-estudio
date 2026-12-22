// Predefinições de formato e duração por destino — regras de formato da casa (Diogo, 21/12/2026).
// ⚠️ ESTES LIMITES SÃO PARA PLANEAR, NÃO SÃO REGRAS DAS REDES: as redes mudam-nos sem aviso.
// Quando a tabela dos destinos do Hub tiver estes campos, é ela que manda (uma regra, um sítio).

export interface Formato {
  largura: number;
  altura: number;
  proporcao: string;
}

export interface Predefinicao {
  id: string;
  nome: string;
  /** Um ou mais formatos: o anúncio Meta sai em 9:16 E em 4:5. */
  formatos: Formato[];
  /** Faixa de duração para planear, em segundos (null = sem limite). */
  duracaoMinS: number | null;
  duracaoMaxS: number | null;
  /**
   * A documentação oficial diz que aceita 25 imagens por segundo (vista a 22/12/2026): API do Instagram, Reels e Stories, 23 a 60;
   * API do TikTok, 23 a 60; YouTube, a mesma do que se filmou. Do feed e dos anúncios da Meta não se encontrou nada escrito:
   * ficam a 30. A aula sai só para ficheiro, e nada a obriga a 30.
   */
  aceita25: boolean;
}

const V916: Formato = { largura: 1080, altura: 1920, proporcao: "9:16" };
const F45: Formato = { largura: 1080, altura: 1350, proporcao: "4:5" };
const H169: Formato = { largura: 1920, altura: 1080, proporcao: "16:9" };

export const PREDEFINICOES: Predefinicao[] = [
  { id: "reels", nome: "Instagram Reels", formatos: [V916], duracaoMinS: 7, duracaoMaxS: 60, aceita25: true },
  { id: "stories", nome: "Instagram Stories", formatos: [V916], duracaoMinS: null, duracaoMaxS: 60, aceita25: true },
  { id: "feed", nome: "Feed Instagram / Facebook", formatos: [F45], duracaoMinS: 15, duracaoMaxS: 60, aceita25: false },
  { id: "tiktok", nome: "TikTok", formatos: [V916], duracaoMinS: 15, duracaoMaxS: 60, aceita25: true },
  { id: "shorts", nome: "YouTube Shorts", formatos: [V916], duracaoMinS: null, duracaoMaxS: 60, aceita25: true },
  { id: "youtube", nome: "YouTube", formatos: [H169], duracaoMinS: null, duracaoMaxS: null, aceita25: true },
  // Ainda sem entrega ligada: para onde vão as aulas está por decidir (Diogo, 22/12/2026).
  { id: "aula", nome: "Aula", formatos: [H169], duracaoMinS: null, duracaoMaxS: null, aceita25: true },
  { id: "meta", nome: "Anúncio Meta", formatos: [V916, F45], duracaoMinS: 15, duracaoMaxS: 30, aceita25: false },
];

export function predefinicao(id: string): Predefinicao | undefined {
  return PREDEFINICOES.find((p) => p.id === id);
}

/** «7 a 60 s», «até 60 s», «—». Stories: «até 60 s por story». */
export function textoDuracao(p: Predefinicao): string {
  const sufixo = p.id === "stories" ? " por story" : "";
  if (p.duracaoMinS != null && p.duracaoMaxS != null) return `${p.duracaoMinS} a ${p.duracaoMaxS} s${sufixo}`;
  if (p.duracaoMaxS != null) return `até ${p.duracaoMaxS} s${sufixo}`;
  if (p.duracaoMinS != null) return `mais de ${p.duracaoMinS} s${sufixo}`;
  return "—";
}

/**
 * Aviso quando a duração sai da faixa do destino (para planear; não impede exportar).
 * Ex.: «O vídeo tem 75 s; para Instagram Reels planeia-se 7 a 60 s.»
 */
export function avisoDeDuracao(destinoId: string, segundos: number): string | null {
  const p = predefinicao(destinoId);
  if (!p || !Number.isFinite(segundos)) return null;
  const s = Math.round(segundos);
  const curto = p.duracaoMinS != null && segundos < p.duracaoMinS;
  const longo = p.duracaoMaxS != null && segundos > p.duracaoMaxS;
  if (!curto && !longo) return null;
  return `O vídeo tem ${s} s; para ${p.nome} planeia-se ${textoDuracao(p)}.`;
}

/** Todos os formatos de saída de um conjunto de destinos, sem repetir (ex.: Reels + Meta → 9:16 e 4:5). */
export function formatosDeSaida(destinoIds: string[]): Formato[] {
  const vistos = new Map<string, Formato>();
  for (const id of destinoIds) {
    for (const f of predefinicao(id)?.formatos ?? []) vistos.set(`${f.largura}x${f.altura}`, f);
  }
  return [...vistos.values()];
}
