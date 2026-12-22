// A tabela dos destinos no ecrã «Para onde vai», enquanto não se lê do Hub.

import type { Destino } from "./tipos";
import { PREDEFINICOES, textoDuracao } from "./destinos";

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
