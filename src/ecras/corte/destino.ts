// O destino do projecto (formato do export) a partir dos destinos da peça (base/destinos.ts, da F4).
import { PREDEFINICOES, predefinicao } from "../base/destinos";
import type { Destino } from "./projecto";

export const DESTINO_POR_OMISSAO = "reels";

/** Um destino da tabela da casa → o destino do projecto. Formato: o 1.º (o anúncio Meta sai também em 4:5). */
export function destinoDoProjecto(id: string | null | undefined): { destino: Destino; reconhecido: boolean } {
  const p = (id && predefinicao(id)) || predefinicao(DESTINO_POR_OMISSAO)!;
  const f = p.formatos[0];
  return {
    reconhecido: !!id && p.id === id,
    destino: {
      codigo: p.id,
      nome: p.nome,
      largura: f.largura,
      altura: f.altura,
      fps: 30,
      codec_video: "h264",
      volume_lufs: -14,
      pico_real_dbtp: -1,
    },
  };
}

/** Os destinos que se podem escolher à mão no cabeçalho do Corte. */
export const DESTINOS_ESCOLHIVEIS = PREDEFINICOES.map((p) => ({ id: p.id, nome: p.nome }));
