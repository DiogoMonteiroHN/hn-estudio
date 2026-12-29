// Os efeitos de camada (sombra, brilho, traço, bisel…): o que cada um tem para regular, e como se lê o que a camada já traz.
import type { Chave } from "../../lingua/textos";
import type { Campo, Paragem, Valores } from "./campos-das-janelas";
import { MISTURAS } from "./catalogo";
import type { Passo } from "./tipos";

const n = (k: string, nome: Chave, min: number, max: number, base = 0, un = ""): Campo => ({ t: "barra", k, nome, min, max, base, un });
const s = (k: string, nome: Chave, base: boolean): Campo => ({ t: "sim", k, nome, base });
const l = (k: string, nome: Chave, base: string, itens: [string, Chave | null][]): Campo => ({ t: "lista", k, nome, base, itens });
const cor = (k: string, base: string, nome: Chave = "f.cor"): Campo => ({ t: "cor", k, nome, base });
const mistura = (base: string, k = "blend", nome: Chave = "f.mistura"): Campo => l(k, nome, base, MISTURAS.map((m) => [m.id, m.nome]));
const opa = (base: number, k = "opacity", nome: Chave = "f.opacidade") => n(k, nome, 0, 100, base, "%");
const CONTORNOS = ["Linear", "Cone", "Cone - Inverted", "Cove - Deep", "Cove - Shallow", "Gaussian", "Half Round", "Ring", "Ring - Double", "Rolling Slope - Descending", "Rounded Steps", "Sawtooth 1"];
const perfil = (k = "contour", nome: Chave = "f.ef.perfil"): Campo => l(k, nome, "Linear", CONTORNOS.map((c, i) => [c, `f.perfil.${i}` as Chave]));
const LUZ = s("useGlobalLight", "f.ef.luz_global", true);
const angulo = (base: number, k = "angle") => n(k, "f.op.angulo", -180, 180, base, "°");
const ESTILOS: [string, Chave][] = [["linear", "f.op.deg.linear"], ["radial", "f.op.deg.radial"], ["angle", "f.op.deg.angular"], ["reflected", "f.op.deg.reflectido"], ["diamond", "f.op.deg.losango"]];
const PRETO_BRANCO: Paragem[] = [[0, "#000000"], [1, "#FFFFFF"]];
const TECNICA = l("technique", "f.ef.tecnica", "softer", [["softer", "f.ef.suave"], ["precise", "f.ef.precisa"]]);

export interface Efeito { id: string; /** O nome no estado do motor. */ tipo: string; nome: Chave; campos: Campo[] }
export const EFEITOS: Efeito[] = [
  {
    id: "bevelEmboss", tipo: "BevelEmboss", nome: "f.ef.bevelEmboss", campos: [
      l("style", "f.op.estilo", "inner", [["inner", "f.ef.bisel_dentro"], ["outer", "f.ef.bisel_fora"], ["emboss", "f.ef.relevo"], ["pillow", "f.ef.almofada"], ["stroke", "f.ef.relevo_traco"]]),
      l("technique", "f.ef.tecnica", "smooth", [["smooth", "f.ef.suave"], ["chiselHard", "f.ef.cinzel_duro"], ["chiselSoft", "f.ef.cinzel_suave"]]),
      n("depth", "f.ef.profundidade", 1, 1000, 100, "%"), l("direction", "f.ef.sentido", "up", [["up", "f.ef.para_cima"], ["down", "f.ef.para_baixo"]]), n("size", "f.tamanho", 0, 250, 7, "px"), n("soften", "f.op.esbater", 0, 16, 0, "px"),
      angulo(120), n("altitude", "f.ef.altitude", 0, 90, 30, "°"), LUZ, perfil("glossContour", "f.ef.brilho_perfil"),
      cor("highlightColor", "#FFFFFF", "f.ef.cor_luz"), mistura("Screen", "highlightBlend", "f.ef.mistura_luz"), opa(50, "highlightOpacity", "f.ef.opacidade_luz"),
      cor("shadowColor", "#000000", "f.ef.cor_sombra"), mistura("Multiply", "shadowBlend", "f.ef.mistura_sombra"), opa(50, "shadowOpacity", "f.ef.opacidade_sombra"),
    ],
  },
  {
    id: "stroke", tipo: "Stroke", nome: "f.ef.stroke", campos: [
      n("size", "f.tamanho", 1, 250, 3, "px"), l("position", "f.ef.posicao", "outside", [["outside", "f.op.fora"], ["inside", "f.op.dentro"], ["center", "f.op.ao_centro"]]), mistura("Normal"), opa(100),
      l("fillType", "f.op.encher", "color", [["color", "f.cor"], ["gradient", "f.op.degrade"], ["pattern", "f.op.padrao"]]),
      { ...cor("color", "#000000"), quando: (v) => v.fillType === "color" },
      { t: "degrade", k: "stops", nome: "f.op.degrade", base: PRETO_BRANCO, quando: (v) => v.fillType === "gradient" }, { ...l("style", "f.op.estilo", "linear", [...ESTILOS, ["shapeburst", "f.ef.contorno_forma"]]), quando: (v) => v.fillType === "gradient" }, { ...angulo(90), quando: (v) => v.fillType === "gradient" }, { ...s("reverse", "f.sel.inverter", false), quando: (v) => v.fillType === "gradient" },
      { t: "padrao", k: "pattern", nome: "f.op.padrao", base: "Dots", quando: (v) => v.fillType === "pattern" }, { ...n("patternScale", "f.op.escala", 1, 1000, 100, "%"), quando: (v) => v.fillType === "pattern" },
    ],
  },
  { id: "innerShadow", tipo: "InnerShadow", nome: "f.ef.innerShadow", campos: [cor("color", "#000000"), mistura("Multiply"), opa(35), angulo(120), LUZ, n("distance", "f.ef.distancia", 0, 500, 3, "px"), n("choke", "f.ef.apertar", 0, 100, 0, "%"), n("size", "f.tamanho", 0, 250, 7, "px"), perfil(), n("noise", "f.din.ruido", 0, 100, 0, "%")] },
  { id: "innerGlow", tipo: "InnerGlow", nome: "f.ef.innerGlow", campos: [cor("color", "#FFFFFF"), mistura("Screen"), opa(35), l("source", "f.ef.origem", "edge", [["edge", "f.ef.do_bordo"], ["center", "f.ef.do_centro"]]), TECNICA, n("choke", "f.ef.apertar", 0, 100, 0, "%"), n("size", "f.tamanho", 0, 250, 7, "px"), perfil(), n("range", "f.op.alcance", 1, 100, 50, "%"), n("noise", "f.din.ruido", 0, 100, 0, "%")] },
  { id: "satin", tipo: "Satin", nome: "f.ef.satin", campos: [cor("color", "#000000"), mistura("Multiply"), opa(50), angulo(19), n("distance", "f.ef.distancia", 1, 250, 11, "px"), n("size", "f.tamanho", 0, 250, 14, "px"), { ...perfil(), base: "Gaussian" } as Campo, s("invert", "f.sel.inverter", true)] },
  { id: "colorOverlay", tipo: "ColorOverlay", nome: "f.ef.colorOverlay", campos: [cor("color", "#E60F7D"), mistura("Normal"), opa(100)] },
  { id: "gradientOverlay", tipo: "GradientOverlay", nome: "f.ef.gradientOverlay", campos: [{ t: "degrade", k: "stops", nome: "f.op.degrade", base: PRETO_BRANCO }, mistura("Normal"), opa(100), l("style", "f.op.estilo", "linear", ESTILOS), angulo(90), n("scale", "f.op.escala", 10, 150, 100, "%"), s("reverse", "f.sel.inverter", false), s("dither", "f.op.tramar", false)] },
  { id: "patternOverlay", tipo: "PatternOverlay", nome: "f.ef.patternOverlay", campos: [{ t: "padrao", k: "pattern", nome: "f.op.padrao", base: "Dots" }, mistura("Normal"), opa(100), angulo(0), n("scale", "f.op.escala", 1, 1000, 100, "%")] },
  { id: "outerGlow", tipo: "OuterGlow", nome: "f.ef.outerGlow", campos: [cor("color", "#FFFFFF"), mistura("Screen"), opa(35), TECNICA, n("spread", "f.op.estender", 0, 100, 0, "%"), n("size", "f.tamanho", 0, 250, 7, "px"), perfil(), n("range", "f.op.alcance", 1, 100, 50, "%"), n("noise", "f.din.ruido", 0, 100, 0, "%")] },
  { id: "dropShadow", tipo: "DropShadow", nome: "f.ef.dropShadow", campos: [cor("color", "#000000"), mistura("Multiply"), opa(35), angulo(120), LUZ, n("distance", "f.ef.distancia", 0, 500, 8, "px"), n("spread", "f.op.estender", 0, 100, 0, "%"), n("size", "f.tamanho", 0, 250, 16, "px"), perfil(), n("noise", "f.din.ruido", 0, 100, 0, "%")] },
];
export const efeitoDoTipo = (tipo: string) => EFEITOS.find((e) => e.tipo === tipo);

type Cor = { c?: number[] };
export const corDe = (c: unknown): string => {
  const x = (c as Cor | undefined)?.c ?? [0, 0, 0];
  return `#${x.slice(0, 3).map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
};
const minuscula = (x: unknown) => String(x).charAt(0).toLowerCase() + String(x).slice(1);
const paragens = (g: Valores): Paragem[] => (g.stops as [number, unknown][]).map(([x, c]) => [x, corDe(c)]);
const cem = (x: unknown) => Math.round(Number(x ?? 0) * 100);

/** O que o motor guarda, nos nomes e nas unidades com que se pede. */
export function valoresDoEfeito(item: Record<string, Valores>): { id: string; valores: Valores } | null {
  const [tipo, e] = Object.entries(item)[0];
  const def = efeitoDoTipo(tipo);
  if (!def) return null;
  const v: Valores = {};
  const comum = e.common as Valores | undefined;
  if (comum) Object.assign(v, { blend: comum.blend, opacity: cem(comum.opacity) });
  if (e.color) v.color = corDe(e.color);
  for (const k of ["angle", "distance", "size", "altitude", "soften", "invert", "dither"]) if (e[k] !== undefined && e[k] !== null) v[k] = typeof e[k] === "number" ? Math.round(e[k] as number) : e[k];
  if (e.noise !== undefined) v.noise = cem(e.noise);
  if (e.range !== undefined) v.range = cem(e.range);
  if (e.use_global_light !== undefined) v.useGlobalLight = e.use_global_light;
  if (typeof e.contour === "string") v.contour = e.contour;
  if (e.spread !== undefined) v[def.campos.some((c) => c.k === "choke") ? "choke" : "spread"] = cem(e.spread);
  if (e.technique) v.technique = minuscula(e.technique);
  if (e.source) v.source = minuscula(e.source);
  const tinta = e.paint as Record<string, Valores> | undefined;
  if (tinta?.Color) v.color = corDe(tinta.Color);
  const g = (tinta?.Gradient ?? e.gradient) as Valores | undefined;
  if (g) Object.assign(v, { stops: paragens(g), style: minuscula(g.style), angle: Math.round(Number(g.angle)), scale: cem(g.scale), reverse: g.reverse });
  if (tipo === "Stroke") {
    v.position = minuscula(e.position);
    v.fillType = tinta?.Gradient ? "gradient" : tinta?.Pattern ? "pattern" : "color";
    if (tinta?.Pattern) Object.assign(v, { pattern: tinta.Pattern.name, patternScale: cem(tinta.Pattern.scale) });
  }
  if (tipo === "PatternOverlay") Object.assign(v, { pattern: e.name, scale: cem(e.scale) });
  if (tipo === "BevelEmboss") {
    const [luz, sombra] = [e.highlight as Valores, e.shadow as Valores];
    Object.assign(v, {
      style: { InnerBevel: "inner", OuterBevel: "outer", Emboss: "emboss", PillowEmboss: "pillow", StrokeEmboss: "stroke" }[String(e.style)] ?? "inner",
      depth: cem(e.depth), direction: e.up ? "up" : "down", highlightColor: corDe(e.highlight_color), shadowColor: corDe(e.shadow_color),
      highlightBlend: luz.blend, highlightOpacity: cem(luz.opacity), shadowBlend: sombra.blend, shadowOpacity: cem(sombra.opacity),
      ...(typeof e.gloss_contour === "string" ? { glossContour: e.gloss_contour } : {}),
    });
  }
  return { id: def.id, valores: v };
}

export interface EfeitoNaJanela { ligado: boolean; valores: Valores }
/** Os da camada, tal como a janela os mostra. Um PSD pode trazer dois do mesmo: a janela mexe no de cima. */
export function efeitosDaCamada(lista: Record<string, Valores>[]): Record<string, EfeitoNaJanela> {
  const r: Record<string, EfeitoNaJanela> = Object.fromEntries(EFEITOS.map((e) => [e.id, { ligado: false, valores: Object.fromEntries(e.campos.map((c) => [c.k, c.base])) }]));
  for (const item of lista) {
    const x = valoresDoEfeito(item);
    if (x && !r[x.id].ligado) r[x.id] = { ligado: true, valores: { ...r[x.id].valores, ...x.valores } };
  }
  return r;
}
/** Só vai ao motor o que mudou: o resto fica como o ficheiro o trouxe, mesmo o que aqui não se regula. */
export function passosDosEfeitos(layer: number, lista: Record<string, Valores>[], agora: Record<string, EfeitoNaJanela>): Passo[] {
  const antes = efeitosDaCamada(lista);
  const passos: Passo[] = [];
  for (let i = lista.length - 1; i >= 0; i--) {
    const id = efeitoDoTipo(Object.keys(lista[i])[0])?.id;
    if (id && !agora[id].ligado) passos.push({ id: "layer.layerStyle.clear", params: { layer, effect: i } });
  }
  for (const e of EFEITOS) {
    const x = agora[e.id];
    if (!x.ligado || (antes[e.id].ligado && JSON.stringify(x.valores) === JSON.stringify(antes[e.id].valores))) continue;
    const params = Object.fromEntries(e.campos.filter((c) => !c.quando || c.quando(x.valores)).map((c) => [c.k, x.valores[c.k] ?? c.base]));
    passos.push({ id: `layer.layerStyle.${e.id}`, params: { layer, ...params } });
  }
  return passos;
}
