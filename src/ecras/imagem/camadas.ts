// Imagem · As camadas dos efeitos: as cinco que há, com que movimento nascem, e os keyframes. Só funções puras.
import type { Camada, Chave, Clip, Projecto, Propriedade } from "../corte/projecto";

export type Curva = [number, number, number, number];
export type TipoDeEfeito = "brilho" | "nome" | "zoom" | "po" | "flash";

export const TIPOS: { id: TipoDeEfeito; nome: string; frase: string }[] = [
  { id: "brilho", nome: "Brilho na unha", frase: "Aparece e segue a unha" },
  { id: "nome", nome: "Nome do produto", frase: "Preso à unha, mexe com ela" },
  { id: "zoom", nome: "Zoom na batida", frase: "A imagem pulsa com a música" },
  { id: "po", nome: "Pó de brilho", frase: "Partículas a cair devagar" },
  { id: "flash", nome: "Entrada em flash", frase: "Clarão no início do plano" },
];
export const nomeDoTipo = (tipo: string) => TIPOS.find((t) => t.id === tipo)?.nome ?? tipo;
/** Os que se prendem à unha. */
export const prendeSe = (tipo: string) => tipo === "brilho" || tipo === "nome";

export const PROPRIEDADES: { id: Propriedade; nome: string; curto: string; min: number; max: number; unidade: string; normal: number }[] = [
  { id: "x", nome: "Para os lados", curto: "Lados", min: -60, max: 60, unidade: "%", normal: 0 },
  { id: "y", nome: "Para cima e para baixo", curto: "Altura", min: -60, max: 60, unidade: "%", normal: 0 },
  { id: "escala", nome: "Tamanho", curto: "Tamanho", min: 0, max: 300, unidade: "%", normal: 100 },
  { id: "rotacao", nome: "Rotação", curto: "Rotação", min: -180, max: 180, unidade: "°", normal: 0 },
  { id: "opacidade", nome: "Opacidade", curto: "Opacidade", min: 0, max: 100, unidade: "%", normal: 100 },
];
export const normalDe = (p: Propriedade) => PROPRIEDADES.find((x) => x.id === p)!.normal;

export const CURVAS: { id: string; nome: string; curva: Curva | null }[] = [
  { id: "recta", nome: "Linear", curva: null },
  { id: "suave", nome: "Suave", curva: [0.42, 0, 0.58, 1] },
  { id: "salto", nome: "Ressalto", curva: [0.34, 1.56, 0.64, 1] },
];
export const MISTURAS = [["normal", "Normal"], ["ecra", "Clarear"], ["somar", "Somar luz"], ["escurecer", "Escurecer"], ["sobrepor", "Sobrepor"]] as const;

const SUAVE = CURVAS[1].curva;
const SALTO = CURVAS[2].curva;

/** Uma camada nova, já com o movimento dela. Num plano curto, tudo mais depressa para caber. */
export function nova(tipo: TipoDeEfeito, clip: Clip, op: { id: string; segue: boolean; batidas: boolean; cor: string | null; texto?: string }): Camada {
  const dura = (clip.saida_ms - clip.entrada_ms) / clip.velocidade;
  const k = Math.min(1, dura / 2600);
  const chaves = (propriedade: Propriedade, v: [number, number][], curva: Curva | null = SUAVE): Chave[] =>
    v.map(([s, valor]) => ({ propriedade, tempo_ms: Math.round(s * 1000 * k), valor, curva }));
  const base = { id: op.id, tipo, ligada: true, texto: "", cor: null, mistura: "normal", segue: prendeSe(tipo) && op.segue, pulsar: 0, desfoque: false, chaves: [] as Chave[] };
  switch (tipo) {
    case "brilho":
      return {
        ...base, mistura: "ecra", desfoque: true,
        chaves: [
          ...chaves("escala", [[0.3, 0], [0.8, 120], [1.8, 85]]),
          ...chaves("rotacao", [[0.3, -30], [1.8, 30]]),
          ...chaves("opacidade", [[0.3, 0], [0.5, 100], [1.8, 100], [2.3, 0]]),
        ],
      };
    case "nome":
      return { ...base, texto: op.texto ?? "", cor: op.cor, chaves: [...chaves("y", [[0.2, -5], [0.7, -13]], SALTO), ...chaves("opacidade", [[0.2, 0], [0.6, 100]], SALTO)] };
    case "zoom":
      // Sem batidas contadas não há com que pulsar: aproxima devagar até ao fim do plano.
      return op.batidas ? { ...base, pulsar: 9 } : { ...base, chaves: [{ propriedade: "escala", tempo_ms: 0, valor: 100, curva: SUAVE }, { propriedade: "escala", tempo_ms: Math.round(dura), valor: 112, curva: SUAVE }] };
    case "po":
      return { ...base, mistura: "ecra" };
    case "flash":
      return { ...base, chaves: chaves("opacidade", [[0, 90], [0.4, 0]]) };
  }
}

// ── Keyframes ──

/** O que tem keyframes: uma camada dos efeitos, ou a luz. */
export interface ComChaves {
  chaves: Chave[];
}

export const chavesDe = (c: ComChaves, p: Propriedade) => c.chaves.filter((k) => k.propriedade === p).sort((a, b) => a.tempo_ms - b.tempo_ms);

/** Uma chave só é um valor fixo; com duas ou mais, a propriedade anima-se. */
export const anima = (c: ComChaves, p: Propriedade) => chavesDe(c, p).length > 1;

/** A chave que está neste instante (com menos de meia imagem de diferença). */
export const chaveEm = (c: ComChaves, p: Propriedade, t: number, imagem_ms = 34) => chavesDe(c, p).find((k) => Math.abs(k.tempo_ms - t) <= imagem_ms / 2);

function bezier(b: Curva, x: number): number {
  if (x <= 0 || x >= 1) return Math.min(1, Math.max(0, x));
  const em = (p: number, q: number, u: number) => 3 * u * (1 - u) ** 2 * p + 3 * u * u * (1 - u) * q + u ** 3;
  let [a, z, u] = [0, 1, x];
  for (let i = 0; i < 24; i++) {
    u = (a + z) / 2;
    if (em(b[0], b[2], u) < x) a = u;
    else z = u;
  }
  return em(b[1], b[3], u);
}

/** O valor neste instante, para o mostrar no cursor (a conta que vai para o vídeo é a de `imagem/efeitos.rs`, igual). */
export function valorEm(c: ComChaves, p: Propriedade, t: number): number {
  const ks = chavesDe(c, p);
  if (ks.length === 0) return normalDe(p);
  if (t <= ks[0].tempo_ms) return ks[0].valor;
  const i = ks.findIndex((k) => t < k.tempo_ms);
  if (i < 0) return ks[ks.length - 1].valor;
  const [a, b] = [ks[i - 1], ks[i]];
  const x = (t - a.tempo_ms) / (b.tempo_ms - a.tempo_ms);
  return a.valor + (b.valor - a.valor) * (a.curva ? bezier(a.curva, x) : x);
}

const curvaDa = (c: ComChaves): Curva | null => (c.chaves.length > 0 ? c.chaves[0].curva : SUAVE);
const com = <T extends ComChaves>(c: T, chaves: Chave[]): T => ({ ...c, chaves });
const semEsta = (c: ComChaves, k: Chave | undefined) => c.chaves.filter((x) => x !== k);

/** Muda um valor. Fixo muda para o plano todo; animado, põe (ou muda) a chave deste instante. */
export function comValor<T extends ComChaves>(c: T, p: Propriedade, t: number, valor: number): T {
  const ks = chavesDe(c, p);
  if (ks.length <= 1) return com(c, [...semEsta(c, ks[0]), { propriedade: p, tempo_ms: ks[0]?.tempo_ms ?? 0, valor, curva: ks[0]?.curva ?? curvaDa(c) }]);
  const aqui = chaveEm(c, p, t);
  return com(c, [...semEsta(c, aqui), { propriedade: p, tempo_ms: aqui?.tempo_ms ?? Math.round(t), valor, curva: aqui?.curva ?? curvaDa(c) }]);
}

/** O losango: põe uma chave neste instante com o valor que lá está, ou tira a que lá está. */
export function trocarChave<T extends ComChaves>(c: T, p: Propriedade, t: number): T {
  const aqui = chaveEm(c, p, t);
  if (aqui) return com(c, semEsta(c, aqui));
  return com(c, [...c.chaves, { propriedade: p, tempo_ms: Math.max(0, Math.round(t)), valor: valorEm(c, p, t), curva: curvaDa(c) }]);
}

/** Leva uma chave para outro instante, sem passar pelas vizinhas. */
export function moverChave(c: Camada, p: Propriedade, n: number, para: number, dura: number): Camada {
  const ks = chavesDe(c, p);
  const folga = 34;
  const tempo_ms = Math.round(Math.max(n > 0 ? ks[n - 1].tempo_ms + folga : 0, Math.min(n < ks.length - 1 ? ks[n + 1].tempo_ms - folga : dura, para)));
  return com(c, c.chaves.map((k) => (k === ks[n] ? { ...k, tempo_ms } : k)));
}

export const comCurva = (c: Camada, curva: Curva | null): Camada => com(c, c.chaves.map((k) => ({ ...k, curva })));
export const curvaActual = curvaDa;

// ── Seguir a unha ──

/** Do quadro do vídeo (0 a 1) para o fotograma do bruto (0 a 1): o vídeo enche o quadro e corta-se ao centro. */
export function noBruto(p: Projecto, clip: Clip, x: number, y: number): [number, number] {
  const m = p.brutos.find((b) => b.id === clip.bruto_id)?.media;
  const [w, h] = [p.destino.largura, p.destino.altura];
  const [bw, bh] = m?.largura && m.altura ? [m.largura, m.altura] : [w, h];
  const s = Math.max(w / bw, h / bh);
  return [0.5 + ((x - 0.5) * w) / (bw * s), 0.5 + ((y - 0.5) * h) / (bh * s)];
}

/** Lado da caixa à volta do sítio onde se carrega, em parte da largura do vídeo. */
const LADO_DA_CAIXA = 0.15;
export function caixaNoBruto(p: Projecto, clip: Clip, x: number, y: number): [number, number, number, number] {
  const meio = LADO_DA_CAIXA / 2;
  const alto = (meio * p.destino.largura) / p.destino.altura;
  const [x0, y0] = noBruto(p, clip, x - meio, y - alto);
  const [x1, y1] = noBruto(p, clip, x + meio, y + alto);
  return [x0, y0, x1 - x0, y1 - y0];
}

/**
 * O que a IA viu neste plano (`ia.planos`), se disse onde olhar: a caixa e o instante do bruto em que ela vale, que é o
 * meio do plano visto (`ia/ver.rs`) e pode cair fora do clip. Em planos de fala a caixa é uma cara: não serve.
 */
export function focoDaIa(p: Projecto, clip: Clip): { caixa: [number, number, number, number]; ms: number } | null {
  const comum = (v: { inicio_ms: number; fim_ms: number }) => Math.min(v.fim_ms, clip.saida_ms) - Math.max(v.inicio_ms, clip.entrada_ms);
  const [v] = (p.ia?.planos ?? []).filter((x) => x.foco && x.papel !== "fala" && x.bruto_id === clip.bruto_id && comum(x) > 0).sort((a, b) => comum(b) - comum(a));
  return v?.foco ? { caixa: v.foco, ms: Math.round((v.inicio_ms + v.fim_ms) / 2) } : null;
}
