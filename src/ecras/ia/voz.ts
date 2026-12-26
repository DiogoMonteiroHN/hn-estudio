// O que se ouve no vídeo é a voz dele, ou conversa de quem filma? Só funções puras. O mesmo que `conversa_de_fundo`, em `corte/legendas.rs`: é ele que
// manda nas legendas e na música; isto é para o ecrã dizer o mesmo.
import { clipsDeVideo, comoSeOuve, duracaoDoClip } from "../corte/edicao.ts";
import type { Bruto, Clip, Palavra, Projecto } from "../corte/projecto";

/** Com esta parte do ficheiro a ser falada, é uma explicação. */
const E_A_VOZ = 0.25;
/** Os que também se fazem sem voz (com `publicidade` ou `sem_voz`, em `ia/objectivos.json`). Nos outros, tudo o que se diz conta. */
export const TAMBEM_SEM_VOZ = ["produto", "promocao", "evento", "aviso", "outro"];
/** Ou com isto dito de seguida: num bruto de mãos com um minuto, dezoito segundos de explicação são menos do que aquela parte. */
const DE_SEGUIDA = { ms: 6000, palavras: 15, pausa_ms: 1000 };
const SO_MOSTRA = ["maos", "produto", "ambiente"];

/** A parte deste ficheiro em que se ouve alguém. */
export function parteFalada(p: Projecto, bruto_id: string): number {
  const palavras = p.corte.transcricoes.find((t) => t.bruto_id === bruto_id)?.palavras ?? [];
  const dura = p.brutos.find((b) => b.id === bruto_id)?.media.duracao_ms ?? 0;
  return palavras.reduce((s, w) => s + w.fim_ms - w.inicio_ms, 0) / Math.max(1, dura);
}

/** Alguém explica alguma coisa neste ficheiro. O mesmo que `explica`, em `corte/legendas.rs`. */
export function explica(p: Projecto, bruto_id: string): boolean {
  if (parteFalada(p, bruto_id) >= E_A_VOZ) return true;
  const v = p.corte.transcricoes.find((t) => t.bruto_id === bruto_id)?.palavras ?? [];
  let de = 0;
  return v.some((w, i) => {
    if (i > 0 && w.inicio_ms - v[i - 1].fim_ms > DE_SEGUIDA.pausa_ms) de = i;
    return i - de + 1 >= DE_SEGUIDA.palavras && w.fim_ms - v[de].inicio_ms >= DE_SEGUIDA.ms;
  });
}

function eDeFundo(p: Projecto, c: Pick<Clip, "bruto_id" | "entrada_ms" | "saida_ms">): boolean {
  const como = p.ia.percebido?.brutos.find((b) => b.bruto_id === c.bruto_id)?.como ?? "";
  return (
    TAMBEM_SEM_VOZ.includes(p.objectivo.codigo || "outro") &&
    SO_MOSTRA.includes(como) &&
    !explica(p, c.bruto_id) &&
    !p.ia.planos.some((x) => x.bruto_id === c.bruto_id && x.papel === "fala" && x.inicio_ms < c.saida_ms && x.fim_ms > c.entrada_ms) &&
    !(p.legendas.textos ?? []).some((x) => x.bruto_id === c.bruto_id && x.inicio_ms >= c.entrada_ms && x.inicio_ms < c.saida_ms)
  );
}

/** Este ficheiro só tem conversa de quem filma: a voz dele não se leva à altura das outras. O mesmo que `voz_de`, em `corte/som.rs`. */
export const soConversa = (p: Projecto, b: Bruto): boolean => eDeFundo(p, { bruto_id: b.id, entrada_ms: 0, saida_ms: b.media.duracao_ms });

/** Decide-se pela fala inteira, e não por cada bocado dela: um plano por cima não muda o que se ouve. */
const falas = (p: Projecto): Clip[] => comoSeOuve(clipsDeVideo(p));

/** O que se diz no vídeo a quem o vê: é o que sai nas legendas, menos os «hum» (`palavras_das_legendas`, em `corte/legendas.rs`). */
export function ditasNoVideo(p: Projecto): Palavra[] {
  return falas(p).flatMap((c) => {
    const ditas = (p.corte.transcricoes.find((t) => t.bruto_id === c.bruto_id)?.palavras ?? []).filter((w) => (w.inicio_ms + w.fim_ms) / 2 >= c.entrada_ms && (w.inicio_ms + w.fim_ms) / 2 < c.saida_ms);
    return ditas.length > 0 && !eDeFundo(p, c) ? ditas : [];
  });
}

const conversaDeFundo = (p: Projecto, c: Clip): boolean =>
  p.corte.transcricoes.some((t) => t.bruto_id === c.bruto_id && t.palavras.some((w) => w.inicio_ms < c.saida_ms && w.fim_ms > c.entrada_ms)) && eDeFundo(p, c);

/** Neste plano ouve-se alguém a falar para quem vê: mudar-lhe a imagem não lhe pode tirar a voz. */
export const seOuveFalar = (p: Projecto, c: Clip): boolean => !c.por_cima && p.corte.transcricoes.some((t) => t.bruto_id === c.bruto_id && t.palavras.some((w) => (w.inicio_ms + w.fim_ms) / 2 >= c.entrada_ms && (w.inicio_ms + w.fim_ms) / 2 < c.saida_ms)) && !eDeFundo(p, c);

/** Os planos do vídeo em que se achou que só se ouvia conversa de quem filma. */
export const comConversaDeFundo = (p: Projecto): Clip[] => falas(p).filter((c) => conversaDeFundo(p, c));

/**
 * Afinal era para se ouvir: o que se diz nesses ficheiros passa a legendar-se, e a música baixa. Fica escrito como as legendas corrigidas à mão, com
 * a palavra que se ouviu, e por isso vale também quando se montar outra vez.
 */
export function paraSeOuvir(p: Projecto): Projecto {
  const quais = new Set(comConversaDeFundo(p).map((c) => c.bruto_id));
  const ha = new Set(p.legendas.textos.map((x) => `${x.bruto_id} ${x.inicio_ms}`));
  const novos = p.corte.transcricoes.filter((t) => quais.has(t.bruto_id)).flatMap((t) =>
    t.palavras.filter((w) => !ha.has(`${t.bruto_id} ${w.inicio_ms}`)).map((w) => ({ bruto_id: t.bruto_id, inicio_ms: w.inicio_ms, ouvido: w.texto, texto: w.texto })));
  return { ...p, legendas: { ...p.legendas, textos: [...p.legendas.textos, ...novos] } };
}

/** Onde o vídeo cala a câmara (ms, `[de, até]`): com música, os planos em que se ouvia conversa de quem filma. O mesmo que `calados`, em
 *  `corte/legendas.rs`. */
export function calados(p: Projecto): [number, number][] {
  if (!p.linha_do_tempo.faixas.some((f) => f.tipo === "audio" && !f.mudo && f.musica)) return [];
  let ms = 0;
  return falas(p).flatMap((c): [number, number][] => {
    const de = ms;
    ms += duracaoDoClip(c);
    return conversaDeFundo(p, c) ? [[de, ms]] : [];
  });
}
