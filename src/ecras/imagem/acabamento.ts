// Imagem · O acabamento do vídeo todo e a cor igual entre planos. Só funções puras; as contas são de `imagem/pelicula.rs` e
// `imagem/igualar.rs`.
import { corDoPlano, imagemDoPlano } from "../camaras/camaras.ts";
import { clipsDeVideo } from "../corte/edicao.ts";
import type { Acabamento, AjusteDeCor, Clip, Projecto } from "../corte/projecto";
import { dadosDe, proporAssunto } from "./assunto.ts";

export const SEM_ACABAMENTO: Acabamento = { grao: 0, halo: 0, profundidade: 0 };
export const ACABAMENTOS = [
  { id: "nenhum", nome: "Nenhum", valores: SEM_ACABAMENTO },
  { id: "discreto", nome: "Discreto", valores: { grao: 8, halo: 40, profundidade: 40 } },
  { id: "marcado", nome: "Marcado", valores: { grao: 16, halo: 80, profundidade: 80 } },
] as const;

const iguais = (a: Acabamento, b: Acabamento) => a.grao === b.grao && a.halo === b.halo && a.profundidade === b.profundidade;
export const acabamentoDe = (p: Projecto): Acabamento => p.imagem.acabamento ?? SEM_ACABAMENTO;
/** Qual dos três é, ou `null` se foi mexido em Profissional. */
export const nomeDoAcabamento = (a: Acabamento) => ACABAMENTOS.find((x) => iguais(x.valores, a))?.id ?? null;
/** Tudo a zero sai do projecto. */
export const comAcabamentoDoVideo = (p: Projecto, a: Acabamento): Projecto => ({ ...p, imagem: { ...p.imagem, acabamento: iguais(a, SEM_ACABAMENTO) ? undefined : a } });

// ── A cor igual em todos os planos ──

/** Espelho de `PlanoAIgualar` em `imagem/igualar.rs`. */
export interface PlanoAIgualar {
  clip_id: string;
  bruto_id: string;
  de_ms: number;
  ate_ms: number;
  cor: AjusteDeCor | null;
  fora: [number, number, number, number] | null;
}
export interface Acerto {
  clip_id: string;
  estado: "acertar" | "igual" | "sem_pele" | "longe";
  cor: AjusteDeCor | null;
  /** Stops e temperatura. */
  muda: [number, number];
}

/** O que se mede deste plano, como se VÊ. O sítio do verniz ou do produto não conta. */
export function planoAIgualar(p: Projecto, clip: Clip): PlanoAIgualar {
  const visto = imagemDoPlano(p, clip);
  const a = proporAssunto(p, visto);
  const comPele = ["pele", "nenhuma"].includes(dadosDe(a.assunto).trava);
  return { clip_id: clip.id, bruto_id: visto.bruto_id, de_ms: visto.entrada_ms, ate_ms: visto.saida_ms, cor: corDoPlano(p, clip), fora: comPele ? null : (a.onde?.caixa ?? null) };
}

const quanto = (v: number, pouco: number) => (Math.abs(v) < pouco ? "um pouco " : "");
/** O que muda num plano, em palavras: «um pouco mais claro e mais quente». */
export function emPalavras([luz, temperatura]: Acerto["muda"]): string {
  const v = [
    Math.abs(luz) >= 0.05 && `${quanto(luz, 0.35)}mais ${luz > 0 ? "claro" : "escuro"}`,
    Math.abs(temperatura) >= 4 && `${quanto(temperatura, 40)}mais ${temperatura > 0 ? "quente" : "frio"}`,
  ].filter(Boolean) as string[];
  return v.join(" e ") || "com o mesmo contraste";
}

/** Os planos com os ajustes propostos. Os outros ficam como estavam. */
export function comAcertos(p: Projecto, acertos: Acerto[]): Projecto {
  const cores = new Map(acertos.flatMap((a) => (a.cor ? [[a.clip_id, a.cor] as const] : [])));
  const faixas = p.linha_do_tempo.faixas.map((f) => (f.tipo === "video" ? { ...f, clips: f.clips.map((c) => (cores.has(c.id) ? { ...c, cor: cores.get(c.id)! } : c)) } : f));
  return { ...p, linha_do_tempo: { ...p.linha_do_tempo, faixas } };
}
/** O mesmo, quando ninguém está a ver: só os planos a que ainda não se escolheu cor. */
export function comAcertosNosLivres(p: Projecto, acertos: Acerto[]): Projecto {
  const livres = new Set(clipsDeVideo(p).filter((c) => !corDoPlano(p, c)).map((c) => c.id));
  return comAcertos(p, acertos.filter((a) => livres.has(a.clip_id)));
}
/** O que a proposta viu: se isto mudar, já não serve. */
export const chaveDosPlanos = (p: Projecto) => JSON.stringify(clipsDeVideo(p).map((c) => planoAIgualar(p, c)));
