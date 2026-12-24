// Imagem · O acabamento do vídeo todo e a cor igual entre planos. Só funções puras; as contas são de `imagem/pelicula.rs` e
// `imagem/igualar.rs`.
import { corDoPlano, imagemDoPlano, imagensSeguidas } from "../camaras/camaras.ts";
import { clipsDeVideo } from "../corte/edicao.ts";
import type { Acabamento, AjusteDeCor, Clip, Projecto } from "../corte/projecto";
import { dadosDe, proporAssunto } from "./assunto.ts";

export const SEM_ACABAMENTO: Acabamento = { grao: 0, halo: 0, profundidade: 0 };
export const ACABAMENTOS = [
  { id: "nenhum", nome: "Nenhum", valores: SEM_ACABAMENTO },
  { id: "discreto", nome: "Discreto", valores: { grao: 8, halo: 40, profundidade: 40 } },
  { id: "marcado", nome: "Marcado", valores: { grao: 16, halo: 80, profundidade: 80 } },
  { id: "publicidade", nome: "Publicidade", valores: { grao: 8, halo: 40, profundidade: 40, cena: 100 } },
] as const satisfies readonly { id: string; nome: string; valores: Acabamento }[];

const iguais = (a: Acabamento, b: Acabamento) => a.grao === b.grao && a.halo === b.halo && a.profundidade === b.profundidade && (a.cena ?? 0) === (b.cena ?? 0);
export const acabamentoDe = (p: Projecto): Acabamento => p.imagem.acabamento ?? SEM_ACABAMENTO;
/** Qual deles é, ou `null` se foi mexido em Profissional. */
export const nomeDoAcabamento = (a: Acabamento) => ACABAMENTOS.find((x) => iguais(x.valores, a))?.id ?? null;
/** Tudo a zero sai do projecto. */
export const comAcabamentoDoVideo = (p: Projecto, a: Acabamento): Projecto => ({ ...p, imagem: { ...p.imagem, acabamento: iguais(a, SEM_ACABAMENTO) ? undefined : a } });

/** Com a luz de publicidade, as frases e o cartão do fim também têm outro desenho. */
export const ePublicidade = (p: Projecto): boolean => (p.imagem.acabamento?.cena ?? 0) > 0;
/**
 * O acabamento desta montagem. Na primeira, o do objectivo; nas outras, só troca o «Discreto» que a montagem de antes punha sozinha.
 * Sem `id`, o objectivo não pede nenhum. O que alguém escolheu fica sempre, e «Nenhum» também: não se escreve, por isso numa peça já montada não se adivinha.
 */
export function acabamentoAoMontar(p: Projecto, id: string | undefined, primeira: boolean): Projecto {
  const ha = p.imagem.acabamento;
  // Mudou-se o objectivo de «Produto» para outro: a luz de publicidade não fica no vídeo de antes.
  if (ha && !ha.escolhido && nomeDoAcabamento(ha) === "publicidade" && id !== "publicidade") return comAcabamentoDoVideo(p, { ...(ACABAMENTOS.find((x) => x.id === id)?.valores ?? SEM_ACABAMENTO) });
  const valores = ACABAMENTOS.find((x) => x.id === id)?.valores;
  const daMontagem = ha && !ha.escolhido && nomeDoAcabamento(ha) === "discreto" && id !== "discreto";
  return valores && (daMontagem || (primeira && !ha)) ? comAcabamentoDoVideo(p, { ...valores }) : p;
}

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
  /** Mesmo depois disto, o branco deste plano ainda se vê de outra cor. */
  nota_se?: boolean;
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
  // Um plano por cima que atravessa um corte tem uma cor só.
  for (const { clips: [um, ...outros] } of imagensSeguidas(p)) if (cores.has(um.id)) outros.forEach((c) => cores.set(c.id, cores.get(um.id)!));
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
