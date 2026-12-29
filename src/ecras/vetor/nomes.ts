// Os nomes que o motor dá sozinho vêm em inglês. Os que a pessoa escreveu ficam como estão.
import { PT, type Chave } from "../../lingua/textos";

type T = (k: Chave) => string;
export function nomeVisivel(t: T, nome: string): string {
  const m = /^(<)?(.+?)(>)?( \d+)?$/.exec(nome);
  if (!m) return nome;
  const k = `vt.n.${m[2].toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
  // Fora dos «<…>», que são sempre do motor, só conta o nome igual ao dele: «Path» escrito pela pessoa é dela.
  const doMotor = m[1] || /^(Layer|Artboard|New Symbol)$/.test(m[2]) || DE_ORIGEM.has(nome);
  return doMotor && k in PT ? t(k as Chave) + (m[4] ?? "") : nome;
}
const DE_ORIGEM = new Set(["3 pt. Round", "6 pt. Flat", "10 pt. Oval", "Charcoal", "Tapered Stroke", "Arrow", "Dots", "Confetti", "Leaves", "Chain", "Stitches", "Diamonds", "Bristle Round", "Bristle Flat Fan", "Default Graphic Style", "Black Outline", "Heavy Ink", "Sunshine"]);

/** As cores que o motor põe em cada desenho novo: diz-se o valor, que serve em qualquer língua. */
const CORES = new Set("White,Black,Red,Orange Red,Orange,Amber,Yellow,Yellow Green,Lime,Green,Emerald,Teal,Aqua,Cyan Green,Cyan,Azure,Blue,Indigo,Violet,Purple,Magenta,Rose,Pink,Brown,Tan,Coffee,Chocolate,Sand,Copper,Rust,Walnut,Espresso,Bright Red,Bright Yellow,Bright Green,Bright Blue,Bright Violet".split(","));
export const nomeDaAmostra = (nome: string, hex?: string) => (CORES.has(nome) && hex ? hex.toUpperCase() : nome);
