// O que se ouve no vídeo é a voz dele, ou conversa de quem filma? Só funções puras. O mesmo que `conversa_de_fundo`, em `corte/legendas.rs`: é ele que
// manda nas legendas e na música; isto é para o ecrã dizer o mesmo.
import { clipsDeVideo, duracaoDoClip } from "../corte/edicao.ts";
import type { Clip, Palavra, Projecto } from "../corte/projecto";

/** Com esta parte do ficheiro a ser falada, é uma explicação. */
export const E_A_VOZ = 0.25;
/** Os que também se fazem sem voz (com `publicidade` ou `sem_voz`, em `ia/objectivos.json`). Nos outros, tudo o que se diz conta. */
export const TAMBEM_SEM_VOZ = ["produto", "promocao", "evento", "aviso", "outro"];
const SO_MOSTRA = ["maos", "produto", "ambiente"];

/** A parte deste ficheiro em que se ouve alguém. */
export function parteFalada(p: Projecto, bruto_id: string): number {
  const palavras = p.corte.transcricoes.find((t) => t.bruto_id === bruto_id)?.palavras ?? [];
  const dura = p.brutos.find((b) => b.id === bruto_id)?.media.duracao_ms ?? 0;
  return palavras.reduce((s, w) => s + w.fim_ms - w.inicio_ms, 0) / Math.max(1, dura);
}

function eDeFundo(p: Projecto, c: Clip): boolean {
  const como = p.ia.percebido?.brutos.find((b) => b.bruto_id === c.bruto_id)?.como ?? "";
  return (
    TAMBEM_SEM_VOZ.includes(p.objectivo.codigo || "outro") &&
    SO_MOSTRA.includes(como) &&
    parteFalada(p, c.bruto_id) < E_A_VOZ &&
    !p.ia.planos.some((x) => x.bruto_id === c.bruto_id && x.papel === "fala" && x.inicio_ms < c.saida_ms && x.fim_ms > c.entrada_ms) &&
    !(p.legendas.textos ?? []).some((x) => x.bruto_id === c.bruto_id && x.inicio_ms >= c.entrada_ms && x.inicio_ms < c.saida_ms)
  );
}

/** O que se diz no vídeo a quem o vê: é o que sai nas legendas. */
export function ditasNoVideo(p: Projecto): Palavra[] {
  return clipsDeVideo(p).flatMap((c) => {
    const ditas = (p.corte.transcricoes.find((t) => t.bruto_id === c.bruto_id)?.palavras ?? []).filter((w) => (w.inicio_ms + w.fim_ms) / 2 >= c.entrada_ms && (w.inicio_ms + w.fim_ms) / 2 < c.saida_ms);
    return ditas.length > 0 && !eDeFundo(p, c) ? ditas : [];
  });
}

/** Onde o vídeo cala a câmara (ms, `[de, até]`): com música, os planos em que se ouvia conversa de quem filma. O mesmo que `calados`, em
 *  `corte/legendas.rs`. */
export function calados(p: Projecto): [number, number][] {
  if (!p.linha_do_tempo.faixas.some((f) => f.tipo === "audio" && !f.mudo && f.musica)) return [];
  const dita = (c: Clip) => p.corte.transcricoes.some((t) => t.bruto_id === c.bruto_id && t.palavras.some((w) => w.inicio_ms < c.saida_ms && w.fim_ms > c.entrada_ms));
  let ms = 0;
  return clipsDeVideo(p).flatMap((c): [number, number][] => {
    const de = ms;
    ms += duracaoDoClip(c);
    return dita(c) && eDeFundo(p, c) ? [[de, ms]] : [];
  });
}
