// F4 · Contas do visor: que bruto e que instante se vê em cada momento. Sem DOM, para se poder testar sozinho.
import type { Bruto, Projecto } from "./projecto";
import type { TrechoAVer } from "./visorEventos";
import { calados } from "../camaras/camaras.ts";

/** Um pedaço que o visor toca: um intervalo de um bruto (saída exclusiva). */
export interface Pedaco {
  bruto_id: string;
  entrada_ms: number;
  saida_ms: number;
  velocidade: number;
  /** O clip da linha do tempo (para a cor dele, F1); não há num trecho de sugestão nem antes do corte. */
  clip_id?: string;
  /** Quando muda de velocidade a meio: o caminho, feito em `imagem/tempo.rs`. */
  tempo?: Tempo;
  /** A imagem é a do pedaço de antes a andar: um plano por cima de quem fala que atravessa um corte. */
  continua?: boolean;
}

/** Marca os que continuam a imagem do de antes, como `imagens_de` em `camaras/mod.rs`. `ps`: os que se vêem. */
export const continuaDe = (ps: Pedaco[], porCima: (p: Pedaco) => boolean): Pedaco[] =>
  ps.map((p, i) => (i > 0 && porCima(p) && porCima(ps[i - 1]) && ps[i - 1].bruto_id === p.bruto_id && ps[i - 1].saida_ms === p.entrada_ms ? { ...p, continua: true } : p));

/** Espelho de `Tempo` em `imagem/tempo.rs`: [instante no plano, instante que se mostra], ligados por rectas. */
export type Tempo = [number, number][];
function em(t: Tempo, x: number, de: 0 | 1): number {
  const para = de === 0 ? 1 : 0;
  const [a, z] = [t[0], t[t.length - 1]];
  if (x <= a[de]) return a[para] + x - a[de];
  if (x >= z[de]) return z[para] + x - z[de];
  const i = t.findIndex((q) => q[de] > x);
  const [p, q] = [t[i - 1], t[i]];
  return p[para] + ((q[para] - p[para]) * (x - p[de])) / (q[de] - p[de]);
}
type NoBruto = Pick<Pedaco, "entrada_ms" | "saida_ms" | "velocidade" | "tempo">;
/** O instante do bruto que se vê `ms` depois de o pedaço começar. */
export const noBrutoEm = (p: NoBruto, ms: number) => p.entrada_ms + (p.tempo ? em(p.tempo, ms, 0) : ms) * p.velocidade;
/** O contrário: há quanto tempo começou o pedaço, quando se vê este instante do bruto. */
export const noPedacoEm = (p: NoBruto, bruto_ms: number) => {
  const x = (bruto_ms - p.entrada_ms) / p.velocidade;
  return p.tempo ? em(p.tempo, x, 1) : x;
};
/** Onde o pedaço acaba no bruto: com a velocidade mudada não é na saída. */
export const fimNoBruto = (p: NoBruto) => (p.tempo ? noBrutoEm(p, (p.saida_ms - p.entrada_ms) / p.velocidade) : p.saida_ms);
/** A que velocidade anda o bruto neste instante do pedaço. */
export const andamento = (p: NoBruto, ms: number) => (p.tempo ? (noBrutoEm(p, ms + 10) - noBrutoEm(p, ms - 10)) / 20 : p.velocidade);
/**
 * O mesmo, para o vídeo a tocar: só a velocidade do plano ou a do trecho, sem a rampa, para não pedir oito mudanças seguidas ao
 * navegador. A imagem e o relógio continuam certos: vêm do instante do bruto.
 */
export function andamentoAoTocar(p: NoBruto, ms: number): number {
  if (!p.tempo) return p.velocidade;
  const passos = p.tempo.slice(1).map((q, i) => ((q[1] - p.tempo![i][1]) / (q[0] - p.tempo![i][0])) * p.velocidade);
  const trecho = passos.reduce((m, v) => (Math.abs(v - p.velocidade) > Math.abs(m - p.velocidade) ? v : m), p.velocidade);
  const agora = andamento(p, ms);
  return Math.abs(agora - trecho) < Math.abs(agora - p.velocidade) ? trecho : p.velocidade;
}

/** Quanto se mostra antes e depois do trecho de uma sugestão. */
export const FOLGA_DO_TRECHO_MS = 1000;

export const duracaoDoPedaco = (p: Pedaco) => (p.saida_ms - p.entrada_ms) / p.velocidade;
export const duracaoTotal = (ps: Pedaco[]) => ps.reduce((t, p) => t + duracaoDoPedaco(p), 0);

/** Onde começa cada pedaço, em ms da linha do tempo. */
export function inicios(ps: Pedaco[]): number[] {
  let t = 0;
  return ps.map((p) => {
    const i = t;
    t += duracaoDoPedaco(p);
    return i;
  });
}

/**
 * Os pedaços da linha do tempo, pela mesma regra do exportar: a primeira faixa de vídeo que não está muda, por
 * ordem e encostados (sem buracos). Antes da análise ainda não há linha do tempo: tocam-se os brutos inteiros.
 */
export function pedacosDoProjecto(p: Projecto): Pedaco[] {
  const conhecidos = new Set(p.brutos.map((b) => b.id));
  const faixa = p.linha_do_tempo.faixas.find((f) => f.tipo === "video" && !f.mudo);
  const clips = [...(faixa?.clips ?? [])]
    .filter((c) => conhecidos.has(c.bruto_id) && c.saida_ms > c.entrada_ms)
    .sort((a, b) => a.posicao_ms - b.posicao_ms);
  if (clips.length > 0) {
    return clips.map((c) => ({
      bruto_id: c.bruto_id,
      entrada_ms: c.entrada_ms,
      saida_ms: c.saida_ms,
      velocidade: c.velocidade > 0 ? c.velocidade : 1,
      clip_id: c.id,
    }));
  }
  const soImagem = calados(p);
  return p.brutos
    .filter((b) => b.media.duracao_ms > 0 && !soImagem.has(b.id))
    .map((b) => ({ bruto_id: b.id, entrada_ms: 0, saida_ms: b.media.duracao_ms, velocidade: 1 }));
}

/** O trecho de uma sugestão com a folga de cada lado, sem sair do bruto. */
export function pedacoDoTrecho(t: TrechoAVer, duracaoDoBruto: number): Pedaco {
  const folga = t.excerto ? 0 : FOLGA_DO_TRECHO_MS;
  return {
    bruto_id: t.bruto_id,
    entrada_ms: Math.max(0, t.inicio_ms - folga),
    saida_ms: Math.min(duracaoDoBruto, t.fim_ms + folga),
    velocidade: 1,
  };
}

/** Um bocado já pronto da cópia de um bruto comprido (`copias.rs`). Tempos no bruto. */
export interface Parte {
  inicio_ms: number;
  fim_ms: number;
  url: string;
}

const daParte = (brutoId: string, n: number) => `${brutoId}#${n}`;
/** O bruto e a parte de um pedaço feito por `emPartes`; `null` se é o bruto inteiro. */
export function parteDe(id: string): { bruto_id: string; n: number } | null {
  const m = /^(.*)#(\d+)$/.exec(id);
  return m && { bruto_id: m[1], n: Number(m[2]) };
}

/**
 * Enquanto a cópia de um bruto comprido se faz, os pedaços dele partem-se pelas partes que já há: cada uma é um ficheiro que
 * começa em zero. O que ainda não há fica com o id do bruto, que não tem cópia: aí o visor espera. `de` diz de que pedaço
 * vem cada um.
 */
export function emPartes(ps: Pedaco[], partesDe: (brutoId: string) => Parte[]): { pedacos: Pedaco[]; de: number[] } {
  const de: number[] = [];
  const pedacos = ps.flatMap((p, i) => {
    const r: Pedaco[] = [];
    let a = p.entrada_ms;
    partesDe(p.bruto_id).forEach((x, n) => {
      const [ini, fim] = [Math.max(a, x.inicio_ms), Math.min(p.saida_ms, x.fim_ms)];
      if (fim <= ini || ini !== a) return;
      r.push({ ...p, bruto_id: daParte(p.bruto_id, n), entrada_ms: ini - x.inicio_ms, saida_ms: fim - x.inicio_ms });
      a = fim;
    });
    if (a < p.saida_ms || r.length === 0) r.push({ ...p, entrada_ms: a });
    // Partido, o caminho já não serve: até a cópia acabar, anda sempre igual.
    if (r.length > 1) r.forEach((x) => delete x.tempo);
    de.push(...r.map(() => i));
    return r;
  });
  return { pedacos, de };
}

/** Que pedaço e que instante do bruto correspondem a `t` ms da linha do tempo. No fim, fica no último instante. */
export function ondeEsta(ps: Pedaco[], t: number): { indice: number; no_bruto_ms: number } | null {
  if (ps.length === 0) return null;
  const alvo = Math.max(0, t);
  let i0 = 0;
  for (let i = 0; i < ps.length; i++) {
    const d = duracaoDoPedaco(ps[i]);
    if (alvo < i0 + d) return { indice: i, no_bruto_ms: noBrutoEm(ps[i], alvo - i0) };
    i0 += d;
  }
  const u = ps[ps.length - 1];
  return { indice: ps.length - 1, no_bruto_ms: Math.max(u.entrada_ms, fimNoBruto(u) - 1) };
}

/** Folga nas contas dos instantes, como `FOLGA_DO_INSTANTE_MS` em `corte/exportar.rs`. */
export const FOLGA_DO_INSTANTE_MS = 0.5;

/** Que imagem do vídeo final é a do instante `t`. */
export const numeroDaImagem = (t: number, fps: number) => Math.floor((t * fps) / 1000 + 0.01);

/**
 * O que o vídeo final mostra na imagem do instante `t`: a mesma regra da exportação (`contas`, em `corte/exportar.rs`). Um
 * plano começa na imagem mais próxima do início dele, e do bruto vê-se o último fotograma que já passou. A primeira imagem nunca é de
 * antes da entrada, a não ser que o plano continue a do de antes (`no_bruto`).
 */
export function imagemEm(ps: Pedaco[], t: number, fps: number): { indice: number; no_bruto_ms: number } | null {
  if (ps.length === 0) return null;
  const n = numeroDaImagem(Math.max(0, t), fps);
  const comecos = inicios(ps);
  let indice = 0;
  while (indice + 1 < ps.length && Math.round((comecos[indice + 1] * fps) / 1000) <= n) indice++;
  const p = ps[indice];
  const ms = (n * 1000) / fps - comecos[indice];
  return { indice, no_bruto_ms: Math.min(fimNoBruto(p) - 1, noBrutoEm(p, p.continua ? ms : Math.max(0, ms))) + FOLGA_DO_INSTANTE_MS };
}

/** Uma imagem do vídeo final para a frente ou para trás: o que se vê muda sempre como lá vai sair. */
export function andarUmaImagem(ps: Pedaco[], t: number, sentido: 1 | -1, fps: number): number {
  const ultima = Math.max(0, Math.ceil((duracaoTotal(ps) * fps) / 1000) - 1);
  return (Math.max(0, Math.min(ultima, numeroDaImagem(t, fps) + sentido)) * 1000) / fps;
}

/** «0:07,48»: minutos, segundos e centésimos. */
export function relogio(ms: number): string {
  const c = Math.max(0, Math.floor(ms / 10));
  const dois = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(c / 6000)}:${dois(Math.floor(c / 100) % 60)},${dois(c % 100)}`;
}

/** Mais do que isto entre ler o vídeo e acertar o som não é demora a desenhar: é o visor parado. */
const DEMORA_MAXIMA_MS = 200;

/**
 * Onde vai o vídeo agora, sabendo que ia em `t` quando se leu (`lidoEm`, no mesmo relógio que `agora`). O som acerta-se depois de o ecrã se
 * desenhar, e nesse tempo os dois andaram: sem contar com ele, a música parecia adiantada e ficava sempre atrasada, mais num computador lento.
 */
export const instanteAgora = (t: number, lidoEm: number, agora: number): number => t + Math.min(DEMORA_MAXIMA_MS, Math.max(0, agora - lidoEm));
