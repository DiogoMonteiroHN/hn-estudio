// DADOS DE EXEMPLO — inventados, nada da empresa (o repositório é público).
// Servem só até a F3 ligar a fila, os destinos e as notas ao Hub.

import type { BrutoImportado, Destino, PecaNaFila } from "./tipos";

function diaMais(dias: number): string {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

const vertical = {
  largura: 1080,
  altura: 1920,
  proporcao: "9:16",
  imagensPorSegundo: "as da filmagem",
  video: "H.264 · débito alto",
  audio: "AAC estéreo 48 kHz",
  volume: "−14 LUFS",
};

/** Exemplo da tabela de destinos. A verdadeira vive no Hub; valores por confirmar nos guias das redes. */
export const DESTINOS_EXEMPLO: Destino[] = [
  { id: "reels", nome: "Instagram Reels", ...vertical, duracaoMaxima: "3 min", zonasSeguras: "topo, fundo e lado direito" },
  { id: "tiktok", nome: "TikTok", ...vertical, duracaoMaxima: "[a confirmar]", zonasSeguras: "fundo e lado direito" },
  { id: "shorts", nome: "YouTube Shorts", ...vertical, duracaoMaxima: "3 min", zonasSeguras: "fundo" },
  { id: "stories", nome: "Instagram Stories", ...vertical, duracaoMaxima: "60 s por story", zonasSeguras: "topo e fundo" },
  {
    id: "feed",
    nome: "Feed Instagram / Facebook",
    ...vertical,
    altura: 1350,
    proporcao: "4:5",
    duracaoMaxima: "[a confirmar]",
    zonasSeguras: "—",
  },
  {
    id: "youtube",
    nome: "YouTube",
    ...vertical,
    largura: 1920,
    altura: 1080,
    proporcao: "16:9",
    duracaoMaxima: "—",
    zonasSeguras: "—",
  },
];

export const FILA_EXEMPLO: PecaNaFila[] = [
  {
    id: "exemplo-1",
    tipo: "Reel",
    titulo: "Exemplo A · técnica",
    estado: "em_edicao",
    prazo: diaMais(0),
    resumo: "3 de 4 cenas filmadas",
    destinos: ["reels", "tiktok", "shorts"],
    notas: [],
    faltaFilmar: [{ cena: "cena 4 · chamada final", motivo: "sem bruto" }],
  },
  {
    id: "exemplo-2",
    tipo: "Story",
    titulo: "Exemplo B · lançamento",
    estado: "brutos_a_chegar",
    prazo: diaMais(1),
    resumo: "9 brutos importados",
    destinos: ["stories"],
    notas: [],
    faltaFilmar: [],
  },
  {
    id: "exemplo-3",
    tipo: "Reel",
    titulo: "Exemplo C · inscrições",
    estado: "alteracoes_pedidas",
    prazo: diaMais(2),
    resumo: "2 notas por resolver",
    destinos: ["reels"],
    notas: [
      { tempo: 5, texto: "a legenda tapa o produto", autor: "aprovação" },
      { tempo: 31, texto: "música alta no fim", autor: "aprovação" },
    ],
    faltaFilmar: [],
  },
  {
    id: "exemplo-4",
    tipo: "Reel",
    titulo: "Exemplo D · coleção",
    estado: "por_filmar",
    prazo: diaMais(6),
    resumo: "lista de planos pronta",
    destinos: ["reels", "feed"],
    notas: [],
    faltaFilmar: [{ cena: "cena 2 · grande plano do frasco", motivo: "take desfocado · regravar" }],
  },
];

export const BRUTOS_EXEMPLO: BrutoImportado[] = [
  { descricao: "Exemplo B · 9 brutos do disco externo", detalhe: "arrumados pelo QR" },
  { descricao: "Exemplo A · C0017", detalhe: "cena 1 · take 4" },
];
