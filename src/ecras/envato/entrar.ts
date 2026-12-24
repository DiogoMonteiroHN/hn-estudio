// Envato · Pôr no vídeo o que se escolheu, com a origem, a licença, o certificado e «feito com IA». Só funções puras.
import { clipEm, clipsDeVideo, duracaoDoClip } from "../corte/edicao.ts";
import type { Bruto, Clip, Projecto, SomSolto } from "../corte/projecto";
import type { Guardado, Uso } from "./api";

export interface Direitos {
  licenca: string | null;
  certificado: string | null;
  feito_com_ia: boolean;
}

/** Com menos vídeo do que isto à frente do cursor, um som não se chegava a ouvir. */
const OUVE_SE_MS = 300;
/**
 * O plano e o instante dele onde um som de `duracao_ms` começa: debaixo do cursor ou, sem cursor, no princípio de `clip`. No
 * fim do vídeo recua, para acabar com ele. `null` sem vídeo montado.
 */
export function ondeCai(p: Projecto, cursor_ms: number | null, clip: Clip | null, duracao_ms: number): { clip_id: string; no_bruto_ms: number } | null {
  const clips = clipsDeVideo(p);
  const fim = clips.reduce((x, c) => Math.max(x, c.posicao_ms + duracaoDoClip(c)), 0);
  const noFim = cursor_ms !== null && fim - cursor_ms < Math.min(duracao_ms, OUVE_SE_MS);
  const t_ms = noFim ? Math.max(0, fim - duracao_ms) : cursor_ms;
  const c = (t_ms === null ? undefined : clipEm(clips, t_ms)) ?? clips.find((x) => x.id === clip?.id) ?? clips[clips.length - 1];
  if (!c) return null;
  const dentro = t_ms === null ? 0 : Math.max(0, t_ms - c.posicao_ms);
  // Com um plano por cima, o som fica preso a quem fala: tirado o de cima, continua lá.
  return { clip_id: c.por_cima?.plano || c.id, no_bruto_ms: Math.min(c.saida_ms, c.entrada_ms + Math.round(dentro * c.velocidade)) };
}

/** Onde o som começa na linha do tempo; `null` se o plano dele já não está no vídeo (`corte/sons.rs` faz a mesma conta). */
export function ondeToca(p: Projecto, s: Pick<SomSolto, "clip_id" | "no_bruto_ms">): number | null {
  const c = clipsDeVideo(p).find((x) => x.id === s.clip_id || x.por_cima?.plano === s.clip_id);
  return c ? c.posicao_ms + Math.round(Math.max(0, s.no_bruto_ms - c.entrada_ms) / c.velocidade) : null;
}

export const somSolto = (id: string, uso: Uso, g: Pick<Guardado, "caminho" | "nome" | "duracao_ms">, onde: { clip_id: string; no_bruto_ms: number }, d: Direitos): SomSolto => ({
  id, tipo: uso === "voz" ? "voz" : "efeito", caminho: g.caminho, nome: g.nome, duracao_ms: g.duracao_ms, ...onde, volume_db: 0, origem: "envato", ...d,
});

/** O material deles vem pronto para ecrã: sem etiqueta de cor no ficheiro, é Rec.709 (senão a exportação ficava à espera). */
export const comCorDeEcra = (b: Bruto): Bruto =>
  b.media.cor.curva ? b : { ...b, media: { ...b.media, cor: { curva: "rec709", gamut: "rec709", fonte: "envato" } } };

/** Um plano de ambiente entra com 4 s, e apara-se. */
export const trechoDeAmbiente = (duracao_ms: number) => ({ inicio_ms: 0, fim_ms: Math.min(duracao_ms, 4000) });
