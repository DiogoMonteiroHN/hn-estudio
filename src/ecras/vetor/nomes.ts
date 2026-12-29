// Os nomes que o motor dá sozinho vêm em inglês. Os que a pessoa escreveu ficam como estão.
import type { Lingua } from "../../lingua/lingua.ts";
import { PT, TEXTOS, type Chave } from "../../lingua/textos.ts";
import { GRUPOS } from "./ferramentas.gerado.ts";
import { emMm } from "./vista.ts";

type T = (k: Chave) => string;
export function nomeVisivel(t: T, nome: string): string {
  const cota = /^Dimension · (.+)$/.exec(nome);
  if (cota) return `${t("vt.n.dimension")} · ${cota[1].replace(/(\d)\.(\d)/g, "$1,$2")}`;
  const m = /^(<)?(.+?)(>)?( \d+)?$/.exec(nome);
  if (!m) return nome;
  const k = `vt.n.${m[2].toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
  // Fora dos «<…>», que são sempre do motor, só conta o nome igual ao dele: «Path» escrito pela pessoa é dela.
  const doMotor = m[1] || /^(Layer|Artboard|New Symbol)$/.test(m[2]) || DE_ORIGEM.has(nome);
  return doMotor && k in PT ? t(k as Chave) + (m[4] ?? "") : nome;
}
const DE_ORIGEM = new Set(["Symbol Set", "Live Paint Group", "Shaper Group", "Flare", "3D Box", "Column Graph", "Stacked Column Graph", "Bar Graph", "Stacked Bar Graph", "Line Graph", "Area Graph", "Scatter Graph", "Pie Graph", "Radar Graph", "3 pt. Round", "6 pt. Flat", "10 pt. Oval", "Charcoal", "Tapered Stroke", "Arrow", "Dots", "Confetti", "Leaves", "Chain", "Stitches", "Diamonds", "Bristle Round", "Bristle Flat Fan", "Default Graphic Style", "Black Outline", "Heavy Ink", "Sunshine"]);

/** Um passo do histórico: o motor diz o nome do comando ou da ferramenta em inglês, e nós já temos esses nomes. */
const igual = (x: string) => x.replace(/…/g, "").trim().toLowerCase();
let passos: Map<string, (t: T, l: Lingua) => string> | null = null;
export function passoVisivel(t: T, lingua: Lingua, passo: string): string {
  if (!passos) {
    passos = new Map(GRUPOS.flat().map((f) => [igual(f.nome.en), (_, l) => f.nome[l]]));
    // O nome da ferramenta ganha: «Scale» é a que se usou, não o campo de um painel. Os «h.» são só para isto.
    for (const k of (Object.keys(PT) as Chave[]).filter((x) => x.startsWith("vt."))) {
      const en = igual(TEXTOS.en[k]);
      if (k.startsWith("vt.h.") || !passos.has(en)) passos.set(en, (tt) => tt(k).replace("…", ""));
    }
  }
  return passos.get(igual(passo))?.(t, lingua) ?? passo;
}

/** As cores que o motor põe em cada desenho novo: diz-se o valor, que serve em qualquer língua. */
const CORES = new Set("White,Black,Red,Orange Red,Orange,Amber,Yellow,Yellow Green,Lime,Green,Emerald,Teal,Aqua,Cyan Green,Cyan,Azure,Blue,Indigo,Violet,Purple,Magenta,Rose,Pink,Brown,Tan,Coffee,Chocolate,Sand,Copper,Rust,Walnut,Espresso,Bright Red,Bright Yellow,Bright Green,Bright Blue,Bright Violet".split(","));
export const nomeDaAmostra = (nome: string, hex?: string) => (CORES.has(nome) && hex ? hex.toUpperCase() : nome);

const ABREVIADAS: Record<string, Chave> = { W: "vt.l.w", H: "vt.l.h", L: "vt.l.l" };
const FRASES: Record<string, Chave> = {
  "click to add an artboard on this side": "vt.l.nova_prancheta",
  "alt-click to duplicate this artboard with its art": "vt.l.copiar_prancheta",
  "drag to move width profile start point": "vt.l.inicio_da_largura",
};
const PALAVRAS = ["no tangent circle here", "straight segment", "circle too large", "arc too large", "last location", "closed path", "open path", "open end", "perpendicular", "midpoint", "intersect", "artboard", "diameter", "straight", "tangent", "segment", "anchors", "corner", "center", "length", "handle", "anchor", "radius", "smooth", "points", "start", "sides", "slice", "bleed", "angle", "align", "level", "guide", "glyph", "path", "area"];
const TODAS = new RegExp(`${Object.keys(FRASES).join("|")}|\\b(?:${PALAVRAS.join("|")})\\b`, "gi");
/** O que o motor escreve ao pé do rato («midpoint», «W: 12.00 mm»), na língua de quem trabalha e com vírgula. */
export function fraseDaGuia(t: T, texto: string): string {
  // Na prancheta vem o número e o nome dela, que pode ser o que a pessoa lhe deu.
  const prancheta = /^(\d+ - )(.+)$/s.exec(texto);
  if (prancheta) return prancheta[1] + nomeVisivel(t, prancheta[2]);
  return texto
    .replace(TODAS, (m) => {
      const k = m.toLowerCase();
      const dito = t(FRASES[k] ?? (`vt.l.${k.replace(/ /g, "_")}` as Chave));
      return m[0] === k[0] ? dito : dito[0].toUpperCase() + dito.slice(1);
    })
    .replace(/^([WHL])(?=: )/gm, (_, a: string) => t(ABREVIADAS[a]))
    // A distância dos contornos sucessivos é a única que o motor escreve sempre em pontos.
    .replace(/^([+-])([\d.]+) pt$/, (_, sinal: string, n: string) => `${sinal}${emMm(Number(n)).toFixed(2)} mm`)
    .replace(/(\d)\.(\d)/g, "$1,$2");
}
