// Os filtros do motor e o que cada um tem para regular. Gerado a partir da descrição que o motor dá dos próprios comandos
// (nome, limites e valor de partida); os nomes estão em `lingua/textos-foto-filtros.ts`. Os de fora estão em docs/funcoes.md.
import type { Chave } from "../../lingua/textos";
import type { Campo } from "./campos-das-janelas";

const nome = (k: string) => `f.p.${k}` as Chave;
const n = (k: string, min: number, max: number, base: number, un = "", passo = 1): Campo => ({ t: "barra", k, nome: nome(k), min, max, base, un, passo });
const l = (k: string, base: string, itens: string): Campo => ({ t: "lista", k, nome: nome(k), base, itens: itens.split(" ").map((v): [string, Chave] => [v, `f.v.${v}` as Chave]) });
const s = (k: string, base: boolean): Campo => ({ t: "sim", k, nome: nome(k), base });
const c = (k: string, base: string): Campo => ({ t: "cor", k, nome: nome(k), base });

export interface Filtro { comando: string; nome: Chave; campos: Campo[] }
const f = (comando: string, campos: Campo[]): Filtro => ({ comando: `filter.${comando}`, nome: `f.fl.${comando}` as Chave, campos });

/** Por submenu; `null` é o que está solto no menu. */
export const GRUPOS_DE_FILTROS: { nome: Chave | null; filtros: Filtro[] }[] = [
  {
    nome: "f.fg.desfoque",
    filtros: [
      f("blur.average", []),
      f("blur.blur", []),
      f("blur.blurMore", []),
      f("blur.boxBlur", [n("radius", 1, 2000, 1, "px")]),
      f("blur.gaussianBlur", [n("radius", 0.1, 1000, 1, "px", 0.1)]),
      f("blur.lensBlur", [n("radius", 0, 100, 15, "px"), l("shape", "hexagon", "hexagon triangle square pentagon heptagon octagon"), n("bladeCurvature", 0, 100, 0), n("rotation", 0, 360, 0, "°"), n("focalDistance", 0, 255, 0), s("invert", false), n("brightness", 0, 100, 0), n("threshold", 0, 255, 255), n("noise", 0, 100, 0), s("monochromatic", false)]),
      f("blur.motionBlur", [n("angle", -360, 360, 0, "°"), n("distance", 1, 2000, 10, "px")]),
      f("blur.radialBlur", [n("amount", 1, 100, 10), l("method", "spin", "spin zoom"), l("quality", "good", "draft good best"), n("centerX", 0, 1, 0.5, "", 0.01), n("centerY", 0, 1, 0.5, "", 0.01)]),
      f("blur.shapeBlur", [n("radius", 5, 1000, 10, "px"), l("shape", "circle", "circle ring square diamond triangle hexagon star heart cross")]),
      f("blur.smartBlur", [n("radius", 0.1, 100, 3, "px", 0.1), n("threshold", 0.1, 100, 25, "", 0.1), l("quality", "low", "low medium high"), l("mode", "normal", "normal edgeOnly overlayEdge")]),
      f("blur.surfaceBlur", [n("radius", 1, 100, 5, "px"), n("threshold", 2, 255, 15)]),
    ],
  },
  {
    nome: "f.fg.galeria",
    filtros: [
      f("blurGallery.fieldBlur", [n("blur", 0, 500, 15), n("centerX", 0, 1, 0.5, "", 0.01), n("centerY", 0, 1, 0.5, "", 0.01)]),
      f("blurGallery.irisBlur", [n("blur", 0, 500, 15), n("centerX", 0, 1, 0.5, "", 0.01), n("centerY", 0, 1, 0.5, "", 0.01), n("radiusX", 0.01, 1, 0.35, "", 0.01), n("radiusY", 0.01, 1, 0.25, "", 0.01), n("roundness", 0, 100, 0), n("feather", 0, 0.99, 0.5, "", 0.01)]),
      f("blurGallery.tiltShift", [n("blur", 0, 500, 15), n("centerX", 0, 1, 0.5, "", 0.01), n("centerY", 0, 1, 0.5, "", 0.01), n("angle", -90, 90, 0, "°"), n("focus", 0, 1, 0.1, "", 0.01), n("transition", 0.01, 1, 0.15, "", 0.01)]),
      f("blurGallery.pathBlur", [n("speed", 0, 500, 50), n("taper", 0, 100, 0), n("startX", 0, 1, 0.2, "", 0.01), n("startY", 0, 1, 0.5, "", 0.01), n("endX", 0, 1, 0.8, "", 0.01), n("endY", 0, 1, 0.5, "", 0.01)]),
      f("blurGallery.spinBlur", [n("blurAngle", 0, 360, 15, "°"), n("centerX", 0, 1, 0.5, "", 0.01), n("centerY", 0, 1, 0.5, "", 0.01), n("radiusX", 0.01, 1, 0.3, "", 0.01), n("radiusY", 0.01, 1, 0.3, "", 0.01)]),
    ],
  },
  {
    nome: "f.fg.distorcer",
    filtros: [
      f("distort.pinch", [n("amount", -100, 100, 50)]),
      f("distort.polarCoordinates", [l("mode", "rectangularToPolar", "rectangularToPolar polarToRectangular")]),
      f("distort.ripple", [n("amount", -999, 999, 100), l("size", "small", "small medium large")]),
      f("distort.shear", [n("amount", -100, 100, 0), l("undefinedAreas", "wrap", "wrap repeat")]),
      f("distort.spherize", [n("amount", -100, 100, 100), l("mode", "normal", "normal horizontalOnly verticalOnly")]),
      f("distort.twirl", [n("angle", -999, 999, 50, "°")]),
      f("distort.wave", [n("generators", 1, 999, 5), n("wavelengthMin", 1, 998, 10), n("wavelengthMax", 2, 999, 120), n("amplitudeMin", 1, 998, 5), n("amplitudeMax", 1, 999, 35), l("type", "sine", "sine triangle square"), l("undefinedAreas", "wrap", "wrap repeat")]),
      f("distort.zigZag", [n("amount", -100, 100, 10), n("ridges", 0, 20, 5), l("style", "pondRipples", "pondRipples outFromCenter aroundCenter")]),
    ],
  },
  {
    nome: "f.fg.ruido",
    filtros: [
      f("noise.addNoise", [l("distribution", "uniform", "uniform gaussian"), n("amount", 0.1, 400, 12.5, "", 0.1), s("monochromatic", false)]),
      f("noise.despeckle", []),
      f("noise.dustAndScratches", [n("radius", 1, 500, 1, "px"), n("threshold", 0, 255, 0)]),
      f("noise.median", [n("radius", 1, 500, 1, "px")]),
      f("noise.reduceNoise", [n("strength", 0, 10, 6), n("preserveDetails", 0, 100, 60), n("reduceColorNoise", 0, 100, 45), n("sharpenDetails", 0, 100, 25), s("removeJpegArtifact", false)]),
    ],
  },
  {
    nome: "f.fg.pixelizar",
    filtros: [
      f("pixelate.colorHalftone", [n("maxRadius", 4, 127, 8), n("channel1", -10000, 10000, 108), n("channel2", -10000, 10000, 162), n("channel3", -10000, 10000, 90), n("channel4", -10000, 10000, 45)]),
      f("pixelate.crystallize", [n("cellSize", 3, 300, 10)]),
      f("pixelate.facet", []),
      f("pixelate.fragment", []),
      f("pixelate.mezzotint", [l("type", "fineDots", "fineDots mediumDots grainyDots coarseDots shortLines mediumLines longLines shortStrokes mediumStrokes longStrokes")]),
      f("pixelate.mosaic", [n("cellSize", 2, 200, 10)]),
      f("pixelate.pointillize", [n("cellSize", 3, 300, 5)]),
    ],
  },
  {
    nome: "f.fg.desenhar",
    filtros: [
      f("render.clouds", []),
      f("render.differenceClouds", []),
      f("render.fibers", [n("variance", 1, 64, 16), n("strength", 1, 64, 4)]),
      f("render.lensFlare", [n("brightness", 10, 300, 100), n("centerX", 0, 1, 0.5, "", 0.01), n("centerY", 0, 1, 0.5, "", 0.01), l("lens", "zoom", "zoom prime35 prime105 moviePrime")]),
      f("render.relight", [n("angle", -180, 180, 45, "°"), n("elevation", 0, 90, 40, "°"), n("intensity", 0, 100, 40), n("ambient", 0, 100, 55), n("warmth", -100, 100, 0), n("softness", 1, 100, 25)]),
    ],
  },
  {
    nome: "f.fg.nitidez",
    filtros: [
      f("sharpen.sharpen", []),
      f("sharpen.sharpenEdges", []),
      f("sharpen.sharpenMore", []),
      f("sharpen.smartSharpen", [n("amount", 1, 500, 100), n("radius", 0.1, 64, 1, "px", 0.1), n("reduceNoise", 0, 100, 10)]),
      f("sharpen.unsharpMask", [n("amount", 1, 500, 50), n("radius", 0.1, 1000, 1, "px", 0.1), n("threshold", 0, 255, 0)]),
    ],
  },
  {
    nome: "f.fg.estilizar",
    filtros: [
      f("stylize.diffuse", [l("mode", "normal", "normal darkenOnly lightenOnly anisotropic")]),
      f("stylize.emboss", [n("angle", -360, 360, 135, "°"), n("height", 1, 100, 3), n("amount", 1, 500, 100)]),
      f("stylize.extrude", [l("type", "blocks", "blocks pyramids"), n("size", 2, 255, 30), n("depth", 1, 255, 30), l("depthMode", "random", "random levelBased"), s("solidFrontFaces", false)]),
      f("stylize.findEdges", []),
      f("stylize.oilPaint", [n("stylization", 0.1, 10, 4, "", 0.1), n("cleanliness", 0, 10, 5), n("scale", 0.1, 10, 1, "", 0.1), n("bristleDetail", 0, 10, 5), s("lighting", true), n("angle", -180, 180, -60, "°"), n("shine", 0, 10, 1)]),
      f("stylize.solarize", []),
      f("stylize.tiles", [n("count", 1, 99, 10), n("maxOffset", 1, 99, 10), l("fill", "background", "background foreground inverse unaltered")]),
      f("stylize.traceContour", [n("level", 0, 255, 128), l("edge", "upper", "lower upper")]),
      f("stylize.wind", [l("method", "wind", "wind blast stagger"), l("direction", "fromRight", "fromRight fromLeft")]),
    ],
  },
  {
    nome: "f.fg.outros",
    filtros: [
      f("other.highPass", [n("radius", 0.1, 1000, 10, "px", 0.1)]),
      f("other.maximum", [n("radius", 0.2, 500, 1, "px", 0.1), l("preserve", "squareness", "squareness roundness")]),
      f("other.minimum", [n("radius", 0.2, 500, 1, "px", 0.1), l("preserve", "squareness", "squareness roundness")]),
      f("other.offset", [n("horizontal", -1000, 1000, 0), n("vertical", -1000, 1000, 0), l("undefinedAreas", "wrap", "wrap repeat transparent")]),
      f("other.colorToAlpha", [c("color", "#FFFFFF"), n("transparencyThreshold", 0, 1, 0, "", 0.01), n("opacityThreshold", 0, 1, 1, "", 0.01)]),
    ],
  },
  {
    nome: "f.fg.artisticos",
    filtros: [
      f("gallery.coloredPencil", [n("pencilWidth", 1, 24, 4), n("strokePressure", 0, 15, 8), n("paperBrightness", 0, 50, 25)]),
      f("gallery.cutout", [n("numberOfLevels", 2, 8, 4), n("edgeSimplicity", 0, 10, 4), n("edgeFidelity", 1, 3, 2)]),
      f("gallery.dryBrush", [n("brushSize", 0, 10, 2), n("brushDetail", 0, 10, 8)]),
      f("gallery.filmGrain", [n("grain", 0, 20, 4), n("highlightArea", 0, 20, 0), n("intensity", 0, 10, 10)]),
      f("gallery.fresco", [n("brushSize", 0, 10, 2), n("brushDetail", 0, 10, 8)]),
      f("gallery.neonGlow", [n("glowSize", -24, 24, 5), n("glowBrightness", 0, 50, 15)]),
      f("gallery.paintDaubs", [n("brushSize", 1, 50, 8), n("sharpness", 0, 40, 7), l("brushType", "simple", "simple lightRough darkRough wideSharp wideBlurry sparkle")]),
      f("gallery.paletteKnife", [n("strokeSize", 1, 50, 25), n("strokeDetail", 1, 3, 3), n("softness", 0, 10, 0)]),
      f("gallery.plasticWrap", [n("highlightStrength", 0, 20, 15), n("detail", 1, 15, 9), n("smoothness", 1, 15, 7)]),
      f("gallery.posterEdges", [n("edgeThickness", 0, 10, 2), n("edgeIntensity", 0, 10, 1), n("posterization", 0, 6, 2)]),
      f("gallery.roughPastels", [n("strokeLength", 0, 40, 6), n("strokeDetail", 1, 20, 4), n("scaling", 50, 200, 100), n("relief", 0, 50, 20), l("light", "bottom", "bottom bottomLeft left topLeft top topRight right bottomRight"), s("invert", false)]),
      f("gallery.smudgeStick", [n("strokeLength", 0, 10, 2), n("highlightArea", 0, 20, 0), n("intensity", 0, 10, 10)]),
      f("gallery.sponge", [n("brushSize", 0, 10, 2), n("definition", 0, 25, 12), n("smoothness", 1, 15, 5)]),
      f("gallery.underpainting", [n("brushSize", 0, 40, 6), n("textureCoverage", 0, 40, 16), n("scaling", 50, 200, 100), n("relief", 0, 50, 4), l("light", "top", "bottom bottomLeft left topLeft top topRight right bottomRight"), s("invert", false)]),
      f("gallery.watercolor", [n("brushDetail", 1, 14, 9), n("shadowIntensity", 0, 10, 1)]),
    ],
  },
  {
    nome: "f.fg.tracos",
    filtros: [
      f("gallery.accentedEdges", [n("edgeWidth", 1, 14, 2), n("edgeBrightness", 0, 50, 38), n("smoothness", 1, 15, 5)]),
      f("gallery.angledStrokes", [n("directionBalance", 0, 100, 50), n("strokeLength", 3, 50, 15), n("sharpness", 0, 10, 3)]),
      f("gallery.crosshatch", [n("strokeLength", 3, 50, 9), n("sharpness", 0, 20, 6), n("strength", 1, 3, 1)]),
      f("gallery.darkStrokes", [n("balance", 0, 10, 5), n("blackIntensity", 0, 10, 6), n("whiteIntensity", 0, 10, 2)]),
      f("gallery.inkOutlines", [n("strokeLength", 1, 50, 4), n("darkIntensity", 0, 50, 20), n("lightIntensity", 0, 50, 10)]),
      f("gallery.spatter", [n("sprayRadius", 0, 25, 10), n("smoothness", 1, 15, 5)]),
      f("gallery.sprayedStrokes", [n("strokeLength", 0, 20, 12), n("sprayRadius", 0, 25, 7), l("strokeDirection", "rightDiagonal", "rightDiagonal horizontal leftDiagonal vertical")]),
      f("gallery.sumiE", [n("strokeWidth", 3, 15, 10), n("strokePressure", 0, 15, 2), n("contrast", 0, 40, 16)]),
    ],
  },
  {
    nome: "f.fg.esboco",
    filtros: [
      f("gallery.basRelief", [n("detail", 1, 15, 13), n("smoothness", 1, 15, 3), l("light", "bottom", "bottom bottomLeft left topLeft top topRight right bottomRight")]),
      f("gallery.chalkCharcoal", [n("charcoalArea", 0, 20, 6), n("chalkArea", 0, 20, 6), n("strokePressure", 0, 5, 1)]),
      f("gallery.charcoal", [n("charcoalThickness", 1, 7, 1), n("detail", 0, 5, 5), n("lightDarkBalance", 0, 100, 50)]),
      f("gallery.chrome", [n("detail", 0, 10, 4), n("smoothness", 0, 10, 7)]),
      f("gallery.conteCrayon", [n("foregroundLevel", 1, 15, 11), n("backgroundLevel", 1, 15, 7), n("scaling", 50, 200, 100), n("relief", 0, 50, 4), l("light", "top", "bottom bottomLeft left topLeft top topRight right bottomRight"), s("invert", false)]),
      f("gallery.graphicPen", [n("strokeLength", 1, 15, 15), n("lightDarkBalance", 0, 100, 50), l("strokeDirection", "rightDiagonal", "rightDiagonal horizontal leftDiagonal vertical")]),
      f("gallery.halftonePattern", [n("size", 1, 12, 1), n("contrast", 0, 50, 5), l("patternType", "dot", "circle dot line")]),
      f("gallery.notePaper", [n("imageBalance", 0, 50, 25), n("graininess", 0, 20, 10), n("relief", 0, 25, 11)]),
      f("gallery.photocopy", [n("detail", 1, 24, 7), n("darkness", 1, 50, 8)]),
      f("gallery.plaster", [n("imageBalance", 0, 50, 20), n("smoothness", 1, 15, 2), l("light", "top", "bottom bottomLeft left topLeft top topRight right bottomRight")]),
      f("gallery.reticulation", [n("density", 0, 50, 12), n("foregroundLevel", 0, 50, 40), n("backgroundLevel", 0, 50, 5)]),
      f("gallery.stamp", [n("lightDarkBalance", 0, 50, 25), n("smoothness", 1, 50, 5)]),
      f("gallery.tornEdges", [n("imageBalance", 0, 50, 25), n("smoothness", 1, 15, 11), n("contrast", 1, 25, 17)]),
      f("gallery.waterPaper", [n("fiberLength", 3, 50, 15), n("brightness", 0, 100, 60), n("contrast", 0, 100, 80)]),
    ],
  },
  {
    nome: "f.fg.textura",
    filtros: [
      f("gallery.craquelure", [n("crackSpacing", 2, 100, 15), n("crackDepth", 0, 10, 6), n("crackBrightness", 0, 10, 9)]),
      f("gallery.grain", [n("intensity", 0, 100, 40), n("contrast", 0, 100, 50), l("grainType", "regular", "regular soft sprinkles clumped contrasty enlarged stippled horizontal vertical speckle")]),
      f("gallery.mosaicTiles", [n("tileSize", 2, 100, 12), n("groutWidth", 1, 15, 3), n("lightenGrout", 0, 10, 9)]),
      f("gallery.patchwork", [n("squareSize", 0, 10, 4), n("relief", 0, 25, 8)]),
      f("gallery.stainedGlass", [n("cellSize", 2, 50, 10), n("borderThickness", 1, 20, 4), n("lightIntensity", 0, 10, 3)]),
      f("gallery.texturizer", [n("scaling", 50, 200, 100), n("relief", 0, 50, 4), l("light", "top", "bottom bottomLeft left topLeft top topRight right bottomRight"), s("invert", false)]),
      f("gallery.glass", [n("distortion", 0, 20, 5), n("smoothness", 1, 15, 3), n("scaling", 50, 200, 100), s("invert", false)]),
      f("gallery.oceanRipple", [n("rippleSize", 1, 15, 9), n("rippleMagnitude", 0, 20, 9)]),
      f("gallery.diffuseGlow", [n("graininess", 0, 10, 6), n("glowAmount", 0, 20, 10), n("clearAmount", 0, 20, 15)]),
      f("gallery.glowingEdges", [n("edgeWidth", 1, 14, 2), n("edgeBrightness", 0, 20, 6), n("smoothness", 1, 15, 5)]),
    ],
  },
  {
    nome: null,
    filtros: [
      f("lensCorrection", [s("autoScale", false), n("distortion", -100, 100, 0), n("redCyan", -100, 100, 0), n("blueYellow", -100, 100, 0), n("vignetteAmount", -100, 100, 0), n("vignetteMidpoint", 0, 100, 50), n("vertical", -100, 100, 0), n("horizontal", -100, 100, 0), n("angle", -180, 180, 0, "°"), n("scale", 50, 150, 100), l("edge", "transparency", "transparency edgeExtension black white")]),
    ],
  },
];
export const TODOS_OS_FILTROS = GRUPOS_DE_FILTROS.flatMap((g) => g.filtros);
