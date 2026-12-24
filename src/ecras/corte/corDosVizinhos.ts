// Um bruto sem etiqueta e em que a imagem não chega para saber se é log. Só funções puras.
import type { Bruto, Projecto } from "./projecto";

const PRECISOS = 2;
const porSaber = (b: Bruto) => b.media.largura !== null && !b.media.cor.curva;

/**
 * Se dois ou mais dos outros também não tinham etiqueta e a imagem mostrou que não são log, e nenhum da peça é log, este é como eles: vieram do
 * mesmo sítio. Senão o vídeo ficava por acabar por causa de um ficheiro. Volta também o nome dos que se decidiram assim, para se dizer.
 */
export function comCorDosVizinhos(p: Projecto): { projecto: Projecto; quais: string[] } {
  const quais = p.brutos.filter(porSaber);
  const pelaImagem = p.brutos.filter((b) => b.media.cor.fonte === "imagem").length;
  const ha_log = p.brutos.some((b) => b.media.cor.curva && b.media.cor.curva !== "rec709");
  if (quais.length === 0 || pelaImagem < PRECISOS || ha_log) return { projecto: p, quais: [] };
  const brutos = p.brutos.map((b) => (porSaber(b) ? { ...b, media: { ...b.media, cor: { curva: "rec709", gamut: "rec709", fonte: "vizinhos" } } } : b));
  return { projecto: { ...p, brutos }, quais: quais.map((b) => b.nome) };
}
