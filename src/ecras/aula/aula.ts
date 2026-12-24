// Vídeos longos (aulas): o que se diz no vídeo montado, por secções, e cortar pelo texto. Só funções puras.
import { clipEm, clipsDeVideo, comClips, comoSeOuve, comTrecho, duracaoDoClip, encostar, PEDACO_MINIMO_MS, soTapa } from "../corte/edicao.ts";
import type { Clip, Projecto } from "../corte/projecto";
import { ondeFicamOsCapitulos } from "../ia/objectivos.ts";

/** A partir daqui o vídeo precisa de vista geral, capítulos e procura; um vídeo curto nunca os mostra. */
export const LONGO_MS = 10 * 60_000;
/** Sem capítulos, o texto parte-se de tanto em tanto tempo. */
const SECCAO_MS = 5 * 60_000;

export const duracaoDoVideo = (clips: Clip[]) => clips.reduce((t, c) => t + duracaoDoClip(c), 0);
export const eLongo = (p: Projecto) => duracaoDoVideo(clipsDeVideo(p)) >= LONGO_MS;

/** Uma palavra que se ouve no vídeo montado. */
export interface Dita {
  texto: string;
  aos_ms: number;
  bruto_id: string;
  inicio_ms: number;
  fim_ms: number;
}

/** O que se diz, pela ordem do vídeo, com as correcções das legendas. */
export function ditas(p: Projecto): Dita[] {
  const corrigidas = new Map(p.legendas.textos.map((t) => [`${t.bruto_id} ${t.inicio_ms}`, t.texto]));
  const palavras = new Map(p.corte.transcricoes.map((t) => [t.bruto_id, t.palavras]));
  return comoSeOuve(clipsDeVideo(p)).flatMap((c) => {
    const v = palavras.get(c.bruto_id) ?? [];
    const r: Dita[] = [];
    for (let i = primeira(v, c.entrada_ms); i < v.length && v[i].inicio_ms < c.saida_ms; i++) {
      const w = v[i];
      const meio = (w.inicio_ms + w.fim_ms) / 2;
      if (meio < c.entrada_ms || meio >= c.saida_ms) continue;
      const texto = corrigidas.get(`${c.bruto_id} ${w.inicio_ms}`) ?? w.texto;
      if (texto) r.push({ texto, aos_ms: Math.round(c.posicao_ms + Math.max(0, w.inicio_ms - c.entrada_ms) / c.velocidade), bruto_id: c.bruto_id, inicio_ms: w.inicio_ms, fim_ms: w.fim_ms });
    }
    return r;
  });
}

/** A primeira palavra que pode tocar em `ms` (as palavras vêm por ordem). */
function primeira(v: { fim_ms: number }[], ms: number): number {
  let [a, b] = [0, v.length];
  while (a < b) {
    const m = (a + b) >> 1;
    if (v[m].fim_ms <= ms) a = m + 1;
    else b = m;
  }
  return a;
}

export const normal = (t: string) => t.toLocaleLowerCase("pt-PT").normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "");

export interface Encontrada {
  aos_ms: number;
  antes: string;
  achado: string;
  depois: string;
}

/** Onde se diz `procura` (várias palavras seguidas; a última pode estar a meio de se escrever). */
export function procurar(v: Dita[], procura: string, contexto = 5): Encontrada[] {
  const q = procura.split(/\s+/).map(normal).filter(Boolean);
  if (q.length === 0 || q.join("").length < 2) return [];
  const n = v.map((w) => normal(w.texto));
  const texto = (a: number, b: number) => v.slice(Math.max(0, a), b).map((w) => w.texto).join(" ");
  const r: Encontrada[] = [];
  for (let i = 0; i + q.length <= v.length; i++) {
    if (!q.every((x, k) => (k === q.length - 1 ? n[i + k].startsWith(x) : n[i + k] === x))) continue;
    r.push({ aos_ms: v[i].aos_ms, antes: texto(i - contexto, i), achado: texto(i, i + q.length), depois: texto(i + q.length, i + q.length + contexto) });
  }
  return r;
}

export interface Seccao {
  /** Lugar em `ia.capitulos`; `null` = sem capítulo, é só um intervalo de tempo. */
  indice: number | null;
  titulo: string;
  inicio_ms: number;
  fim_ms: number;
}

/** Os capítulos do vídeo ou, sem eles, intervalos iguais. */
export function seccoes(p: Projecto): Seccao[] {
  const total = duracaoDoVideo(clipsDeVideo(p));
  const caps = ondeFicamOsCapitulos(p);
  if (caps.length > 0) return caps.map((c, i) => ({ indice: c.indice, titulo: c.titulo, inicio_ms: c.aos_ms, fim_ms: caps[i + 1]?.aos_ms ?? total }));
  return Array.from({ length: Math.ceil(total / SECCAO_MS) }, (_, i) => ({ indice: null, titulo: "", inicio_ms: i * SECCAO_MS, fim_ms: Math.min(total, (i + 1) * SECCAO_MS) }));
}

/** A secção onde está `ms`. */
export const seccaoEm = (s: Seccao[], ms: number) => Math.max(0, s.filter((x) => x.inicio_ms <= ms).length - 1);

type Capitulos = NonNullable<Projecto["ia"]["capitulos"]>;
const comCapitulos = (p: Projecto, f: (c: Capitulos) => Capitulos): Projecto => ({ ...p, ia: { ...p.ia, capitulos: f(p.ia.capitulos ?? []) } });

/** Marca um capítulo onde está o cursor. */
export function marcarCapitulo(p: Projecto, aos_ms: number, titulo: string): Projecto {
  const c = clipEm(clipsDeVideo(p), aos_ms);
  if (!c) return p;
  const inicio_ms = c.entrada_ms + Math.round((aos_ms - c.posicao_ms) * c.velocidade);
  return comCapitulos(p, (v) => [...v, { bruto_id: c.bruto_id, inicio_ms, titulo }]);
}
export const mudarCapitulo = (p: Projecto, indice: number, titulo: string) => comCapitulos(p, (v) => v.map((x, i) => (i === indice ? { ...x, titulo } : x)));
export const tirarCapitulo = (p: Projecto, indice: number) => comCapitulos(p, (v) => v.filter((_, i) => i !== indice));

/** Tira do vídeo o que se diz de `de` até `ate` (palavras do vídeo, inclusive). O corte fica a meio do silêncio de cada lado. */
export function cortarFala(p: Projecto, de: Dita, ate: Dita, novoId: () => string): Projecto {
  const v = clipsDeVideo(p);
  const a = quem(v, de);
  let b = quem(v, ate);
  if (a < 0 || b < a) return p;
  // A última palavra pode acabar já debaixo de um plano por cima, que na linha do tempo é o clip seguinte.
  while (v[b + 1] && soTapa(v[b], v[b + 1]) && ate.fim_ms > v[b].saida_ms) b++;
  const palavras = (id: string) => p.corte.transcricoes.find((t) => t.bruto_id === id)?.palavras ?? [];
  // Até meio do espaço para a palavra vizinha, no máximo 120 ms: não come a fala que fica nem deixa respirações soltas.
  const folga = (espaco: number) => Math.max(0, Math.min(120, Math.floor(espaco / 2)));
  const antes = palavras(de.bruto_id).filter((w) => w.fim_ms <= de.inicio_ms);
  const anterior = antes[antes.length - 1];
  const seguinte = palavras(ate.bruto_id).find((w) => w.inicio_ms >= ate.fim_ms);
  const inicio = de.inicio_ms - folga(anterior ? de.inicio_ms - anterior.fim_ms : 240);
  const fim = ate.fim_ms + folga(seguinte ? seguinte.inicio_ms - ate.fim_ms : 240);
  const novos = v.flatMap((c, i): Clip[] => {
    if (i < a || i > b) return [c];
    const partes: Clip[] = [];
    if (i === a && inicio - c.entrada_ms >= PEDACO_MINIMO_MS) partes.push(comTrecho(c, c.entrada_ms, Math.min(c.saida_ms, inicio)));
    if (i === b && c.saida_ms - fim >= PEDACO_MINIMO_MS) partes.push({ ...comTrecho(c, Math.max(c.entrada_ms, fim), c.saida_ms), id: partes.length ? novoId() : c.id });
    return partes;
  });
  return comClips(p, encostar(novos), true);
}

/** Em que pedaço está esta palavra. O mesmo trecho pode estar duas vezes no vídeo: conta o sítio. */
const quem = (v: Clip[], w: Dita) => v.findIndex((c) => c.bruto_id === w.bruto_id && w.aos_ms >= c.posicao_ms && w.aos_ms < c.posicao_ms + duracaoDoClip(c));
