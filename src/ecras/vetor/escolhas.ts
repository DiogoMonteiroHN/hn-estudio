// O que se mostra das opções de cada ferramenta. O motor diz tudo o que a ferramenta guarda, e há ferramentas que guardam o
// que é de outras: a estrela e o rectângulo, por exemplo, dividem a mesma lista. Os valores são os que o motor aceita
// (conferidos um a um em testes/vetor-opcoes.test.ts com o que ele diz em `hn-vetor --catalogo`).

const CORES = ["red", "blue", "magenta", "green", "black", "gray"];
const VARIAR = ["fixed", "random", "pressure", "stylusWheel", "tilt", "bearing", "rotation"];
/** Os valores de cada opção de texto: «ferramenta.opção», ou só a opção se é igual em todas. */
export const ESCOLHAS: Record<string, string[]> = {
  baseAlong: ["x", "y"],
  angleMode: VARIAR, roundnessMode: VARIAR, sizeMode: VARIAR,
  centerSize: ["radius", "diameter"],
  "circle.color": CORES, "tangentCircle.color": CORES,
  corners: ["sharp", "round", "square"],
  "cornerTool.kind": ["round", "invertedRound", "chamfer"],
  "parametricShape.kind": ["rectangle", "ellipse", "polygon", "star", "ring", "arrow", "cross", "heart", "gear", "bubble"],
  "dimension.mode": ["linear", "angular", "radial"],
  "extendPath.mode": ["straight", "bezier", "arc"],
  "freeTransform.mode": ["free", "perspective", "distort"],
  axis: ["vertical", "horizontal", "free"],
  keep: ["left", "right", "top", "bottom"],
  joins: ["miter", "round", "bevel"],
  action: ["line", "continuousArc", "sharpArc"],
  pickColorFrom: ["artwork", "swatches"],
  selection: ["freeform", "straightLine"],
  route: ["straight", "curved", "elbow"],
  next: ["curved", "straight"],
  method: ["userDefined", "average", "random"],
  sprayScreen: ["average", "userDefined"], sprayScrunch: ["average", "userDefined"], spraySize: ["average", "userDefined"],
  spraySpin: ["average", "userDefined"], sprayStain: ["average", "userDefined"], sprayStyle: ["average", "userDefined"],
};

const DOS_SIMBOLOS = ["diameter", "intensity", "density", "method", "usePressure", "showBrush"];
/** As ferramentas de que só se mostra uma parte, pela ordem do ecrã. */
export const SO: Record<string, string[]> = {
  rectangle: [], roundedRectangle: ["cornerRadius"], ellipse: ["anchors"], polygon: ["sides"], star: ["points", "starRatio"], lineSegment: ["fillLine", "join"],
  // O que se mediu já se lê na tela, ao pé do rato.
  measure: [], measureInspect: [], touchType: [],
  box3d: ["angleX", "angleY", "angleZ", "parallelX", "parallelY", "parallelZ"],
  symbolSprayer: ["diameter", "intensity", "density", "usePressure", "showBrush", "sprayScrunch", "spraySize", "spraySpin", "sprayScreen", "sprayStain", "sprayStyle"],
  symbolSizer: [...DOS_SIMBOLOS, "proportional", "affectsDensity"],
  symbolShifter: DOS_SIMBOLOS, symbolScruncher: DOS_SIMBOLOS, symbolSpinner: DOS_SIMBOLOS, symbolStainer: DOS_SIMBOLOS, symbolScreener: DOS_SIMBOLOS, symbolStyler: DOS_SIMBOLOS,
};
/** O que é interno do motor, ou não faz nada no nosso ecrã. */
export const ESCONDIDAS = new Set([
  "tool", "reference", "a", "b", "artboard.active", "objectsOnPath.pivot", "parallelOffset.side", "parallelOffset.step",
  "eyedropper.brushKeyColor", // é da janela dos pincéis do motor, que não temos
  "tangentCircle.askRadius", // a janela que abre também não a temos: o raio escreve-se na barra
]);
/** As que só mexem no que já está escolhido (visto no motor, uma a uma: com e sem escolha). */
export const SO_NO_ESCOLHIDO = new Set(["contour", "freeTransform", "join", "lineCut", "livePaintBucket", "mirrorCut", "pathEraser", "puppetWarp", "rectCut", "reflect", "reshape", "rotate", "scale", "shapeBuilder", "shear", "smooth", "symbolShifter", "symbolScruncher", "symbolSizer", "symbolSpinner", "symbolStainer", "symbolScreener", "symbolStyler"]);
/** Comprimentos: o motor dá-os em pontos e aqui lêem-se em milímetros. */
export const EM_MM = new Set(["width", "height", "cornerRadius", "radius", "lengthX", "lengthY", "distance", "pathLength", "gapLength", "expand", "size", "diameter"]);
/** Destas, as que são píxeis de ecrã e não comprimentos do desenho. */
const NO_ECRA = new Set(["livePaintBucket.width", "livePaintSelection.width", "anchorEraserBrush.size", "sharedEdge.diameter"]);
export const emMilimetros = (ferramenta: string, k: string) => EM_MM.has(k) && !NO_ECRA.has(`${ferramenta}.${k}`);
/** As que o motor guarda de 0 a 1 e aqui se lêem em percentagem. */
const EM_PCT = new Set(["starRatio", "intensity", "horizontal", "vertical"]);
export const emPercentagem = (ferramenta: string, k: string) => EM_PCT.has(k) && !ferramenta.startsWith("symbol");
/** O motor recusa um número fora dos limites e diz quais são: fica o mais perto que ele aceita. */
export function dentroDosLimites(detalhe: string, p: Record<string, unknown>): Record<string, unknown> | null {
  const m = /`(\w+)` must be a (whole )?number from (-?[\d.]+) to (-?[\d.]+)/.exec(detalhe);
  const v = m && p[m[1]];
  if (!m || typeof v !== "number") return null;
  const certo = Math.min(Number(m[4]), Math.max(Number(m[3]), m[2] ? Math.round(v) : v));
  return certo === v ? null : { ...p, [m[1]]: certo };
}
export const mostrar = (ferramenta: string, k: string) => (SO[ferramenta]?.includes(k) ?? true) && !ESCONDIDAS.has(k) && !ESCONDIDAS.has(`${ferramenta}.${k}`);
export const valoresDe = (ferramenta: string, k: string) => ESCOLHAS[`${ferramenta}.${k}`] ?? ESCOLHAS[k];
