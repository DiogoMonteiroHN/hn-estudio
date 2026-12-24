// As versões do mesmo material: escolher uma, ou trazer um plano de outra. Só funções puras.
import { clipsDeVideo } from "../corte/edicao.ts";
import type { Projecto } from "../corte/projecto";
import { semOCorrigido } from "./decisoes.ts";
import { comPlanoNoVideo } from "./juntar.ts";
import { comORecorteDeAntes } from "./publicidade.ts";

/** O material de que as versões saíram. Se mudar (outro vídeo, outra transcrição), as versões já não servem. */
export const baseDasPropostas = (p: Projecto) =>
  JSON.stringify([p.objectivo.codigo, p.brutos.map((b) => b.id), p.corte.transcricoes.map((t) => [t.bruto_id, t.palavras.length])]);

export const aindaServem = (p: Projecto) => (p.ia.propostas ?? []).length > 0 && p.ia.propostas_base === baseDasPropostas(p);

/** Põe esta versão na linha do tempo (com `edicao.mudarCorte`, que a monta). Substitui a montagem toda, também o que se mexeu à mão. */
export function usar(p: Projecto, id: string): Projecto {
  const x = p.ia.propostas?.find((y) => y.id === id);
  if (!x || !aindaServem(p)) return p;
  return {
    ...p,
    corte: { ...p.corte, sugestoes: x.sugestoes },
    // O enquadramento igual vale para qualquer versão: se ele o desfez, continua desfeito.
    ia: { ...p.ia, visto: semOCorrigido(p), decisoes: comORecorteDeAntes(p, [...p.ia.decisoes.filter((d) => d.area === "enquadramento"), ...x.decisoes.filter((d) => d.area !== "enquadramento")]), capitulos: x.capitulos, frases: x.frases ?? [], em_uso: id },
    linha_do_tempo: { ...p.linha_do_tempo, editada_a_mao: false },
  };
}

type Trecho = { bruto_id: string; inicio_ms: number; fim_ms: number };
const comum = (a: Trecho, b: Trecho) => (a.bruto_id === b.bruto_id ? Math.min(a.fim_ms, b.fim_ms) - Math.max(a.inicio_ms, b.inicio_ms) : 0);
const doClip = (c: { bruto_id: string; entrada_ms: number; saida_ms: number }): Trecho => ({ bruto_id: c.bruto_id, inicio_ms: c.entrada_ms, fim_ms: c.saida_ms });

/** O plano `n` desta versão já está no vídeo (quase todo). */
export function jaLaEsta(p: Projecto, id: string, n: number): boolean {
  const t = p.ia.propostas?.find((x) => x.id === id)?.clips[n];
  return Boolean(t) && clipsDeVideo(p).reduce((s, c) => s + Math.max(0, comum(doClip(c), t!)), 0) >= 0.8 * (t!.fim_ms - t!.inicio_ms);
}

/** Traz o plano `n` de outra versão para o vídeo, a seguir ao que lá vinha antes dele. Conta como mexida à mão. */
export function trazer(p: Projecto, id: string, n: number, novoId: string): Projecto {
  const x = p.ia.propostas?.find((y) => y.id === id);
  const t = x?.clips[n];
  if (!x || !t || jaLaEsta(p, id, n)) return p;
  const meus = clipsDeVideo(p);
  let antes: string | null = null;
  for (let i = n - 1; i >= 0 && !antes; i--) antes = meus.filter((c) => comum(doClip(c), x.clips[i]) > 0).pop()?.id ?? null;
  return comPlanoNoVideo(p, t.bruto_id, t, antes ?? "no-inicio", novoId);
}
