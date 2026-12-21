// DADOS DE EXEMPLO — inventados, nada da empresa (o repositório é público).
// Servem só até a F3 ligar a fila, os destinos e as notas ao Hub.

import type { BrutoImportado, Destino, PecaNaFila } from "./tipos";
import { PREDEFINICOES, textoDuracao } from "./destinos";

function diaMais(dias: number): string {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/**
 * Tabela de destinos montada a partir das predefinições da casa (destinos.ts). A verdadeira vive no Hub;
 * as durações são para planear (as redes mudam-nas).
 */
export const DESTINOS_EXEMPLO: Destino[] = PREDEFINICOES.map((p) => {
  const f = p.formatos[0];
  const vertical = f.proporcao === "9:16";
  return {
    id: p.id,
    nome: p.nome,
    largura: f.largura,
    altura: f.altura,
    proporcao: p.formatos.map((x) => x.proporcao).join(" e "),
    formatos: p.formatos,
    imagensPorSegundo: "as da filmagem",
    video: "H.264 · débito alto",
    audio: "AAC estéreo 48 kHz",
    volume: "−14 LUFS",
    duracaoMaxima: textoDuracao(p),
    zonasSeguras: vertical ? "topo (⅐), fundo (⅕) e direita (botões)" : "—",
  };
});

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
