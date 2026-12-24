// F4 · Quando e como se vê cada elemento do Motion. As mesmas contas de src-tauri/src/motion/mod.rs: quem mudar aqui
// muda lá, senão o visor deixa de mostrar o que sai.
import type { ElementoMotion, PecaDoMotion, Projecto } from "../corte/projecto";
import { duracaoDoClip, soTapa } from "../corte/edicao.ts";
import { clipQueAbre } from "../ia/publicidade.ts";
import { ePublicidade } from "../imagem/acabamento.ts";

export const TRANSICAO_MS = 400;
/** Quanto sobe ao entrar, em parte da altura do quadro. */
const SUBIDA = 40 / 1920;
export const MINIMO_MS = 2 * TRANSICAO_MS;
/** O cartão escuro da publicidade: quanto demora a tapar a última imagem, e a apagar-se tudo no fim. */
const ENTRADA_ESCURA_MS = 700;
const APAGAR_MS = 350;

export interface Camada {
  imagem: string;
  inicio_ms: number;
  fim_ms: number;
  fecho: boolean;
  /** Só no fecho: o cartão da publicidade, que entra devagar e acaba em preto. */
  escuro?: boolean;
  /** A marca pequena: parada, e só não se vê em `salta`. */
  fixa?: boolean;
  salta?: [number, number][];
}

export const fechoMs = (p: Projecto) => (p.motion?.fecho.ligado ? Math.max(0, p.motion.fecho.duracao_ms) : 0);

/** Até quanto o corte pode ter tirado ao princípio de uma parte (`CORTADO_MS`, em `motion/mod.rs`). */
const CORTADO_MS = 1500;

/**
 * Onde fica cada peça no vídeo montado, por ordem. A de um trecho que saiu não vem; cada uma acaba antes da seguinte (o nome de quem
 * fala é em baixo, e só acaba por causa de outro nome).
 */
export function ondeFicamAsPecas(p: Projecto, clipsMs: number): { peca: PecaDoMotion; inicio_ms: number; fim_ms: number }[] {
  const clips = p.linha_do_tempo.faixas.find((f) => f.tipo === "video" && !f.mudo)?.clips ?? [];
  const abre = clipQueAbre(p);
  const v = (p.motion?.pecas ?? []).filter((x) => x.ligado && (x.tipo === "capitulo" || x.tipo === "passo" || x.tipo === "frase" || x.tipo === "nome")).flatMap((peca) => {
    let pos = 0;
    const todos = [...clips].sort((a, b) => a.posicao_ms - b.posicao_ms);
    const dela = clips.filter((c) => c.bruto_id === peca.bruto_id && peca.no_bruto_ms < c.saida_ms && peca.no_bruto_ms >= c.entrada_ms - CORTADO_MS);
    // O recorte que abre o vídeo repete um bocado de um dos planos: a peça é do plano.
    const serve = dela.some((c) => c.id !== abre) ? dela.filter((c) => c.id !== abre) : dela;
    for (const [k, c] of todos.entries()) {
      if (serve.includes(c)) {
        const inicio_ms = pos + Math.round(Math.max(0, peca.no_bruto_ms - c.entrada_ms) / c.velocidade);
        // Uma frase fala do plano em que está: sai com ele, e um plano por cima só lhe tapa a imagem. O nome é de quem se vê: sai quando o vídeo
        // passa a outro ficheiro, ou lhe põe outra imagem por cima.
        const segue = (i: number) => (peca.tipo === "frase" ? soTapa(todos[i - 1], todos[i]) : todos[i].bruto_id === c.bruto_id && !todos[i].por_cima);
        let ate = pos + duracaoDoClip(c);
        for (let i = k + 1; i < todos.length && segue(i); i++) ate += duracaoDoClip(todos[i]);
        if (peca.tipo !== "frase" && peca.tipo !== "nome") ate = clipsMs;
        return [{ peca, inicio_ms, fim_ms: Math.min(clipsMs, ate, inicio_ms + peca.duracao_ms) }];
      }
      pos += duracaoDoClip(c);
    }
    return [];
  });
  v.sort((a, b) => a.inicio_ms - b.inicio_ms);
  const emBaixo = (x: (typeof v)[number]) => x.peca.tipo === "nome";
  return v.map((x, i) => {
    const seguinte = v.slice(i + 1).find((y) => emBaixo(y) === emBaixo(x));
    return seguinte ? { ...x, fim_ms: Math.min(x.fim_ms, seguinte.inicio_ms) } : x;
  });
}

export function camadasDoMotion(p: Projecto, clipsMs: number): Camada[] {
  if (!p.motion || clipsMs <= 0) return [];
  const { abertura, nome, fecho, marca } = p.motion;
  const doVideo = (e: ElementoMotion): Camada[] => {
    const inicio_ms = Math.max(0, e.inicio_ms);
    const fim_ms = Math.min(clipsMs, inicio_ms + e.duracao_ms);
    return e.ligado && e.imagem && fim_ms - inicio_ms >= MINIMO_MS ? [{ imagem: e.imagem, inicio_ms, fim_ms, fecho: false }] : [];
  };
  const doNome = doVideo(nome);
  const postas = ondeFicamAsPecas(p, clipsMs).filter((x) => x.peca.imagem && x.fim_ms - x.inicio_ms >= MINIMO_MS);
  const nomes = [...doNome, ...postas.filter((x) => x.peca.tipo === "nome")];
  // Por baixo de tudo: o nome de quem fala fica no mesmo canto, e o cartão do fecho tapa-a.
  const fixa: Camada[] = marca?.ligado && marca.imagem
    ? [{ imagem: marca.imagem, inicio_ms: 0, fim_ms: Infinity, fecho: false, fixa: true, salta: nomes.map((x): [number, number] => [x.inicio_ms, x.fim_ms]) }]
    : [];
  const pecas = postas.map(({ peca, inicio_ms, fim_ms }) => ({ imagem: peca.imagem!, inicio_ms, fim_ms, fecho: false }));
  const noFim = fechoMs(p) > 0 && fecho.imagem
    ? [{ imagem: fecho.imagem, inicio_ms: clipsMs, fim_ms: clipsMs + fechoMs(p), fecho: true, escuro: ePublicidade(p) }]
    : [];
  return [...fixa, ...doVideo(abertura), ...doNome, ...pecas, ...noFim];
}

/** Opacidade e subida (em % da altura) neste instante; `null` = não se vê. */
export function aparencia(c: Camada, t: number): { opacidade: number; subida: number } | null {
  if (t < c.inicio_ms || t > c.fim_ms) return null;
  if (c.fixa) return c.salta?.some(([de, ate]) => t >= de && t <= ate) ? null : { opacidade: 1, subida: 0 };
  // O que abre o vídeo já lá está inteiro na primeira imagem, que é a que fica de capa.
  const entrada = c.inicio_ms === 0 && !c.fecho ? 1 : Math.min(1, (t - c.inicio_ms) / (c.escuro ? Math.min(ENTRADA_ESCURA_MS, ((c.fim_ms - c.inicio_ms) * 2) / 5) : TRANSICAO_MS));
  const saida = c.fecho ? 1 : Math.min(1, (c.fim_ms - t) / TRANSICAO_MS);
  return { opacidade: Math.min(entrada, saida), subida: c.fecho ? 0 : 100 * SUBIDA * (1 - entrada) ** 3 };
}

/** Quanto de preto está por cima de tudo, no fim do cartão escuro (0 a 1). */
export function apagado(c: Camada, t: number): number {
  const dura = Math.min(APAGAR_MS, (c.fim_ms - c.inicio_ms) / 4); // num cartão curto, para o logótipo se chegar a ver inteiro
  return c.escuro ? Math.max(0, Math.min(1, (t - (c.fim_ms - dura)) / dura)) : 0;
}
