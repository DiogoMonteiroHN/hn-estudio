// Os ajustes de cor: o que cada um tem para regular. Servem a camada de ajuste, que não estraga a imagem, e o mesmo ajuste
// aplicado directamente nos píxeis (Imagem, Ajustes). Os nomes e os limites são os do motor.
import { linguaAgora, traduzir } from "../../lingua/lingua";
import type { Chave } from "../../lingua/textos";
import type { Campo, Valores } from "./campos-das-janelas";
import { TODOS_OS_FILTROS } from "./filtros";
import type { Passo } from "./tipos";

const nome = (chave: Chave) => traduzir(linguaAgora().lingua, chave);
const n = (k: string, nome: Chave, min: number, max: number, base = 0, un = "", passo = 1): Campo => ({ t: "barra", k, nome, min, max, base, un, passo });
const s = (k: string, nome: Chave, base: boolean): Campo => ({ t: "sim", k, nome, base });
const l = (k: string, nome: Chave, base: string, itens: [string, Chave | null][]): Campo => ({ t: "lista", k, nome, base, itens });

export interface Quadro { nome: Chave | null; campos: Campo[] }
export interface Ajuste {
  tipo: string;
  nome: Chave;
  quadros: Quadro[];
  /** Só como camada, ou só directamente nos píxeis: o motor não tem o outro. */
  so?: "camada" | "directo";
  /** O que não se desenha com campos: o gráfico das curvas e o histograma dos níveis. */
  especial?: "curvas" | "niveis" | "lut";
}
const um = (...campos: Campo[]): Quadro[] => [{ nome: null, campos }];

const nivel = (p: string): Campo[] => [
  n(`${p}inBlack`, "f.aj.pretos_de", 0, 253), n(`${p}gamma`, "f.aj.gama", 0.1, 9.99, 1, "", 0.01), n(`${p}inWhite`, "f.aj.brancos_de", 2, 255, 255),
  n(`${p}outBlack`, "f.aj.pretos_para", 0, 255), n(`${p}outWhite`, "f.aj.brancos_para", 0, 255, 255),
];
const tres = (k: string): Campo[] => [n(`${k}.0`, "f.aj.ciano_vermelho", -100, 100), n(`${k}.1`, "f.aj.magenta_verde", -100, 100), n(`${k}.2`, "f.aj.amarelo_azul", -100, 100)];
const canal = (k: string, i: number): Campo[] => [
  n(`${k}.0`, "f.curvas.vermelho", -200, 200, i === 0 ? 100 : 0, "%"), n(`${k}.1`, "f.curvas.verde", -200, 200, i === 1 ? 100 : 0, "%"), n(`${k}.2`, "f.curvas.azul", -200, 200, i === 2 ? 100 : 0, "%"), n(`${k}.3`, "f.aj.constante", -200, 200, 0, "%"),
];
const tintas = (k: string): Campo[] => [n(`${k}.0`, "f.aj.ciano", -100, 100, 0, "%"), n(`${k}.1`, "f.aj.magenta", -100, 100, 0, "%"), n(`${k}.2`, "f.aj.amarelo", -100, 100, 0, "%"), n(`${k}.3`, "f.aj.preto", -100, 100, 0, "%")];
const gama = (k: string): Campo[] => [n(`${k}.hue`, "f.aj.hue", -180, 180), n(`${k}.saturation`, "f.aj.saturation", -100, 100), n(`${k}.lightness`, "f.aj.lightness", -100, 100)];
const CORES: [string, Chave][] = [["reds", "f.aj.reds"], ["yellows", "f.aj.yellows"], ["greens", "f.aj.greens"], ["cyans", "f.aj.cyans"], ["blues", "f.aj.blues"], ["magentas", "f.aj.magentas"]];
const semTom = (v: Valores) => !v.monochrome;

/** Os aspectos prontos do motor. */
export const LUTS: [string, Chave][] = [["warm", "f.lut.warm"], ["cool", "f.lut.cool"], ["tealOrange", "f.lut.tealOrange"], ["bleachBypass", "f.lut.bleachBypass"], ["fadedFilm", "f.lut.fadedFilm"], ["dayForNight", "f.lut.dayForNight"], ["monoContrast", "f.lut.monoContrast"], ["crossProcess", "f.lut.crossProcess"]];

export const AJUSTES: Ajuste[] = [
  { tipo: "light", nome: "f.aj.light", so: "camada", quadros: um(n("exposure", "f.aj.exposure", -5, 5, 0, "", 0.05), n("contrast", "f.aj.contrast", -100, 100), n("highlights", "f.aj.highlights", -100, 100), n("shadows", "f.aj.shadows", -100, 100), n("whites", "f.aj.whites", -100, 100), n("blacks", "f.aj.blacks", -100, 100)) },
  { tipo: "brightnessContrast", nome: "f.aj.brilho_contraste", quadros: um(n("brightness", "f.aj.brightness", -150, 150), n("contrast", "f.aj.contrast", -50, 100)) },
  { tipo: "levels", nome: "f.aj.levels", especial: "niveis", quadros: [{ nome: "f.curvas.todas", campos: nivel("") }, { nome: "f.curvas.vermelho", campos: nivel("red.") }, { nome: "f.curvas.verde", campos: nivel("green.") }, { nome: "f.curvas.azul", campos: nivel("blue.") }] },
  { tipo: "curves", nome: "f.aj.curves", especial: "curvas", quadros: [] },
  { tipo: "exposure", nome: "f.aj.exposure", quadros: um(n("exposure", "f.aj.exposure", -20, 20, 0, "", 0.05), n("offset", "f.aj.desvio", -0.5, 0.5, 0, "", 0.01), n("gamma", "f.aj.gama", 0.01, 9.99, 1, "", 0.01)) },
  { tipo: "vibrance", nome: "f.aj.vibrance", quadros: um(n("vibrance", "f.aj.vibrance", -100, 100), n("saturation", "f.aj.saturation", -100, 100), n("temperature", "f.aj.temperature", -100, 100), n("tint", "f.aj.tint", -100, 100)) },
  { tipo: "hueSaturation", nome: "f.aj.hueSaturation", quadros: [{ nome: "f.curvas.todas", campos: [{ ...n("hue", "f.aj.hue", -180, 180), quando: (v) => !v.colorize }, { ...n("hue", "f.aj.hue", 0, 360), quando: (v) => !!v.colorize }, n("saturation", "f.aj.saturation", -100, 100), n("lightness", "f.aj.lightness", -100, 100), { t: "sim", k: "colorize", nome: "f.aj.colorir", base: false, leva: (sim) => (sim ? { hue: 0, saturation: 25, lightness: 0 } : { hue: 0, saturation: 0, lightness: 0 }) }] }, ...CORES.map(([k, nome]) => ({ nome, campos: gama(k) }))] },
  { tipo: "colorBalance", nome: "f.aj.colorBalance", quadros: [{ nome: "f.aj.shadows", campos: tres("shadows") }, { nome: "f.op.medios", campos: tres("midtones") }, { nome: "f.aj.highlights", campos: [...tres("highlights"), s("preserveLuminosity", "f.aj.preservar_luz", true)] }] },
  { tipo: "blackWhite", nome: "f.aj.blackWhite", quadros: um(...CORES.map(([k, nome], i) => n(k, nome, -200, 300, [40, 60, 40, 60, 20, 80][i])), s("tint", "f.aj.tingir", false), { t: "cor", k: "tintColor", nome: "f.cor", base: "#E1D3B3", quando: (v) => !!v.tint }) },
  { tipo: "photoFilter", nome: "f.aj.photoFilter", quadros: um({ t: "cor", k: "color", nome: "f.cor", base: "#EC8A00" }, n("density", "f.aj.densidade", 1, 100, 25, "%"), s("preserveLuminosity", "f.aj.preservar_luz", true)) },
  { tipo: "channelMixer", nome: "f.aj.channelMixer", quadros: [{ nome: "f.curvas.vermelho", campos: [s("monochrome", "f.aj.monocromatico", false), ...canal("red", 0).map((c) => ({ ...c, quando: semTom })), ...canal("gray", 0).map((c) => ({ ...c, quando: (v: Valores) => !!v.monochrome }))] }, { nome: "f.curvas.verde", campos: canal("green", 1).map((c) => ({ ...c, quando: semTom })) }, { nome: "f.curvas.azul", campos: canal("blue", 2).map((c) => ({ ...c, quando: semTom })) }] },
  { tipo: "colorLookup", nome: "f.aj.colorLookup", especial: "lut", quadros: [] },
  { tipo: "selectiveColor", nome: "f.aj.selectiveColor", quadros: [...CORES, ["whites", "f.aj.whites"] as [string, Chave], ["neutrals", "f.aj.neutrals"] as [string, Chave], ["blacks", "f.aj.blacks"] as [string, Chave]].map(([k, nome], i) => ({ nome, campos: i ? tintas(k) : [...tintas(k), l("method", "f.op.tipo", "relative", [["relative", "f.aj.relativo"], ["absolute", "f.aj.absoluto"]])] })) },
  { tipo: "gradientMap", nome: "f.aj.gradientMap", quadros: um({ t: "degrade", k: "stops", nome: "f.op.degrade", base: [[0, "#000000"], [1, "#FFFFFF"]] }, s("reverse", "f.sel.inverter", false), s("dither", "f.op.tramar", false)) },
  { tipo: "posterize", nome: "f.aj.posterize", quadros: um(n("levels", "f.aj.tons", 2, 255, 4)) },
  { tipo: "threshold", nome: "f.aj.threshold", quadros: um(n("level", "f.aj.limite", 1, 255, 128)) },
  { tipo: "invert", nome: "f.aj.invert", quadros: [] },
  { tipo: "clarityDehaze", nome: "f.aj.clarityDehaze", so: "camada", quadros: um(n("clarity", "f.aj.nitidez_local", -100, 100), n("dehaze", "f.aj.nevoa", -100, 100)) },
  { tipo: "grain", nome: "f.aj.grain", so: "camada", quadros: um(n("amount", "f.fil.quantidade", 0, 100, 20), n("size", "f.tamanho", 0, 100, 25), n("roughness", "f.aj.aspereza", 0, 100, 50)) },
  {
    tipo: "rawDevelop", nome: "f.aj.rawDevelop", so: "camada", quadros: [
      { nome: "f.aj.light", campos: [n("temperature", "f.aj.temperature", -100, 100), n("tint", "f.aj.tint", -100, 100), n("exposure", "f.aj.exposure", -5, 5, 0, "", 0.05), n("contrast", "f.aj.contrast", -100, 100), n("highlights", "f.aj.highlights", -100, 100), n("shadows", "f.aj.shadows", -100, 100), n("whites", "f.aj.whites", -100, 100), n("blacks", "f.aj.blacks", -100, 100)] },
      { nome: "f.aj.presenca", campos: [n("texture", "f.aj.textura", -100, 100), n("clarity", "f.aj.nitidez_local", -100, 100), n("dehaze", "f.aj.nevoa", -100, 100), n("vibrance", "f.aj.vibrance", -100, 100), n("saturation", "f.aj.saturation", -100, 100)] },
      { nome: "f.aj.detalhe", campos: [n("sharpenAmount", "f.fil.nitidez", 0, 150), n("sharpenRadius", "f.fil.raio", 0.5, 3, 1, "", 0.1), n("noiseLuminance", "f.aj.ruido_luz", 0, 100), n("noiseColor", "f.aj.ruido_cor", 0, 100), n("grainAmount", "f.aj.grain", 0, 100), n("vignetteAmount", "f.aj.vinheta", -100, 100)] },
    ],
  },
  { tipo: "shadowsHighlights", nome: "f.aj.shadowsHighlights", so: "directo", quadros: um(n("shadowAmount", "f.aj.shadows", 0, 100, 35, "%"), n("shadowTone", "f.aj.sombras_tons", 0, 100, 50, "%"), n("shadowRadius", "f.aj.sombras_raio", 0, 500, 30, "px"), n("highlightAmount", "f.aj.highlights", 0, 100, 0, "%"), n("highlightTone", "f.aj.luzes_tons", 0, 100, 50, "%"), n("highlightRadius", "f.aj.luzes_raio", 0, 500, 30, "px"), n("color", "f.cor", -100, 100, 20), n("midtone", "f.op.medios", -100, 100)) },
  { tipo: "replaceColor", nome: "f.aj.replaceColor", so: "directo", quadros: um({ t: "cor", k: "color", nome: "f.aj.cor_a_trocar", base: "#E60F7D" }, n("fuzziness", "f.tolerancia", 0, 200, 40), n("hue", "f.aj.hue", -180, 180, 0), n("saturation", "f.aj.saturation", -100, 100, 0), n("lightness", "f.aj.lightness", -100, 100, 0)) },
  { tipo: "hdrToning", nome: "f.aj.hdrToning", so: "directo", quadros: um(n("radius", "f.fil.raio", 1, 500, 8, "px"), n("strength", "f.op.forca", 0.1, 4, 0.5, "", 0.1), n("gamma", "f.aj.gama", 0.01, 9.99, 1, "", 0.01), n("exposure", "f.aj.exposure", -5, 5, 0, "", 0.05), n("detail", "f.aj.detalhe", -100, 300, 30, "%"), n("highlight", "f.aj.highlights", -100, 100), n("vibrance", "f.aj.vibrance", -100, 100), n("saturation", "f.aj.saturation", -100, 100, 20)) },
  { tipo: "equalize", nome: "f.aj.equalize", so: "directo", quadros: [] },
  { tipo: "desaturate", nome: "f.aj.desaturate", so: "directo", quadros: [] },
];
export const DE_CAMADA = AJUSTES.filter((a) => a.so !== "directo");
export const DIRECTOS = AJUSTES.filter((a) => a.so !== "camada");
export const ajusteDe = (tipo: string | undefined) => AJUSTES.find((a) => a.tipo === tipo);

/** Os filtros que também existem como camada: a imagem por baixo fica como estava. */
const DE_FILTRO = ["blur.gaussianBlur", "blur.boxBlur", "blur.motionBlur", "blur.surfaceBlur", "sharpen.unsharpMask", "sharpen.smartSharpen", "noise.addNoise", "noise.median", "noise.dustAndScratches", "pixelate.mosaic", "stylize.emboss", "stylize.findEdges", "other.highPass", "other.maximum", "other.minimum"];
export const FILTROS_DE_CAMADA = DE_FILTRO.map((c) => TODOS_OS_FILTROS.find((f) => f.comando === `filter.${c}`)!);
/** Ao acrescentar uma camada de filtro convém que se note logo. */
const PARTIDA: Record<string, Valores> = { "filter.blur.gaussianBlur": { radius: 8 }, "filter.sharpen.unsharpMask": { amount: 80, radius: 1.5 } };

export const filtroDe = (comando: string | undefined) => TODOS_OS_FILTROS.find((f) => comando?.endsWith(f.comando.slice(7)));
/** O nome do que está posto numa imagem importada: um filtro, ou um ajuste dos do menu Imagem. */
export const nomeDoFiltro = (comando: string | undefined): Chave => filtroDe(comando)?.nome ?? DIRECTOS.find((x) => comando === `image.adjustments.${x.tipo}`)?.nome ?? "f.tipo.filtro";
export const passosDoAjuste = (tipo: string): Passo[] => {
  const a = ajusteDe(tipo);
  return a ? [{ id: `layer.newAdjustmentLayer.${tipo}`, params: tipo === "colorLookup" ? { lut: "warm", name: nome("f.lut.warm") } : { name: nome(a.nome), ...(tipo === "grain" ? { amount: 20 } : {}) } }] : [];
};
export const passosDoFiltro = (comando: string): Passo[] => {
  const f = filtroDe(comando);
  if (!f) return [];
  return [{ id: `layer.newFilterLayer.${comando.replace(/^filter\./, "")}`, params: { ...Object.fromEntries(f.campos.map((x) => [x.k, x.base])), ...PARTIDA[f.comando] } }, { id: "layer.setProps", params: { name: nome(f.nome) } }];
};
/** O motor devolve o degradê já desfeito em muitas cores; as que a pessoa escolheu vêm à parte. */
export const valoresDoAjuste = (v: Valores): Valores => ((v.source as { stops?: unknown } | undefined)?.stops ? { ...v, stops: (v.source as { stops: unknown }).stops } : v);
