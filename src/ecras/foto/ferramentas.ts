// Os ajustes e os filtros que não estragam a imagem: o que cada um tem para regular, e os passos que os acrescentam.
import { linguaAgora, traduzir } from "../../lingua/lingua";
import type { Chave } from "../../lingua/textos";
import type { Passo } from "./tipos";

const nome = (chave: Chave) => traduzir(linguaAgora().lingua, chave);

/** Os ajustes que não estragam a imagem. `botoes`: nome do valor no motor, mínimo, máximo, e o que vale à partida. */
export interface Botao {
  id: string;
  nome: Chave;
  min: number;
  max: number;
  passo?: number;
  base: number;
}
const b = (id: string, nome: Chave, min: number, max: number, base = 0, passo = 1): Botao => ({ id, nome, min, max, base, passo });
export const AJUSTES: { tipo: string; nome: Chave; botoes: Botao[] }[] = [
  {
    tipo: "light", nome: "f.aj.light",
    botoes: [b("exposure", "f.aj.exposure", -5, 5, 0, 0.05), b("contrast", "f.aj.contrast", -100, 100), b("highlights", "f.aj.highlights", -100, 100), b("shadows", "f.aj.shadows", -100, 100), b("whites", "f.aj.whites", -100, 100), b("blacks", "f.aj.blacks", -100, 100)],
  },
  { tipo: "curves", nome: "f.aj.curves", botoes: [] },
  { tipo: "hueSaturation", nome: "f.aj.hueSaturation", botoes: [b("hue", "f.aj.hue", -180, 180), b("saturation", "f.aj.saturation", -100, 100), b("lightness", "f.aj.lightness", -100, 100)] },
  { tipo: "vibrance", nome: "f.aj.vibrance", botoes: [b("vibrance", "f.aj.vibrance", -100, 100), b("saturation", "f.aj.saturation", -100, 100), b("temperature", "f.aj.temperature", -100, 100), b("tint", "f.aj.tint", -100, 100)] },
  {
    tipo: "blackWhite", nome: "f.aj.blackWhite",
    botoes: [b("reds", "f.aj.reds", -200, 300, 40), b("yellows", "f.aj.yellows", -200, 300, 60), b("greens", "f.aj.greens", -200, 300, 40), b("cyans", "f.aj.cyans", -200, 300, 60), b("blues", "f.aj.blues", -200, 300, 20), b("magentas", "f.aj.magentas", -200, 300, 80)],
  },
];
/** Um PSD pode trazer este; nós não o acrescentamos (a Luz faz o mesmo e mais). */
export const BRILHO: Botao[] = [b("brightness", "f.aj.brightness", -150, 150), b("contrast", "f.aj.contrast", -50, 100)];

export const FILTROS: { comando: string; nome: Chave; botoes: Botao[] }[] = [
  { comando: "blur.gaussianBlur", nome: "f.fil.desfoque", botoes: [b("radius", "f.fil.raio", 0.5, 100, 8, 0.5)] },
  { comando: "sharpen.unsharpMask", nome: "f.fil.nitidez", botoes: [b("amount", "f.fil.quantidade", 1, 300, 80), b("radius", "f.fil.raio", 0.1, 20, 1.5, 0.1)] },
];

export const passosDoAjuste = (tipo: string): Passo[] => {
  const a = AJUSTES.find((x) => x.tipo === tipo);
  return a ? [{ id: `layer.newAdjustmentLayer.${tipo}`, params: { name: nome(a.nome) } }] : [];
};
export const passosDoFiltro = (comando: string): Passo[] => {
  const f = FILTROS.find((x) => x.comando === comando);
  if (!f) return [];
  return [{ id: `layer.newFilterLayer.${comando}`, params: Object.fromEntries(f.botoes.map((x) => [x.id, x.base])) }, { id: "layer.setProps", params: { name: nome(f.nome) } }];
};
