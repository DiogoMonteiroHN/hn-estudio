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
  return {
    bruto_id: t.bruto_id,
    entrada_ms: Math.max(0, t.inicio_ms - FOLGA_DO_TRECHO_MS),
    saida_ms: Math.min(duracaoDoBruto, t.fim_ms + FOLGA_DO_TRECHO_MS),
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
    if (alvo < i0 + d) return { indice: i, no_bruto_ms: ps[i].entrada_ms + (alvo - i0) * ps[i].velocidade };
    i0 += d;
  }
  const u = ps[ps.length - 1];
  return { indice: ps.length - 1, no_bruto_ms: Math.max(u.entrada_ms, u.saida_ms - 1) };
}

/** Folga nas contas dos instantes, como `FOLGA_DO_INSTANTE_MS` em `corte/exportar.rs`. */
export const FOLGA_DO_INSTANTE_MS = 0.5;

/** Que imagem do vídeo final é a do instante `t`. */
export const numeroDaImagem = (t: number, fps: number) => Math.floor((t * fps) / 1000 + 0.01);

/**
 * O que o vídeo final mostra na imagem do instante `t`: a mesma regra da exportação (`contas`, em `corte/exportar.rs`). Um
 * plano começa na imagem mais próxima do início dele, e do bruto vê-se o último fotograma que já passou.
 */
export function imagemEm(ps: Pedaco[], t: number, fps: number): { indice: number; no_bruto_ms: number } | null {
  if (ps.length === 0) return null;
  const n = numeroDaImagem(Math.max(0, t), fps);
  const comecos = inicios(ps);
  let indice = 0;
  while (indice + 1 < ps.length && Math.round((comecos[indice + 1] * fps) / 1000) <= n) indice++;
  const p = ps[indice];
  const passou = Math.max(0, (n * 1000) / fps - comecos[indice]) * p.velocidade;
  return { indice, no_bruto_ms: Math.min(p.saida_ms - 1, p.entrada_ms + passou) + FOLGA_DO_INSTANTE_MS };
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
