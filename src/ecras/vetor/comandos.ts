// Os menus e o que cada entrada manda ao motor. Uma entrada com `campos` abre a janela dos valores (Janelas.tsx); as
// outras fazem-se logo. Quem diz se uma coisa se pode fazer é o motor: aqui só se tira o que precisa de haver escolha.
import type { Chave } from "../../lingua/textos";

/** `mm` mostra-se em milímetros e vai em pontos. */
export type Campo =
  | { id: string; nome: Chave; tipo: "mm" | "graus" | "pct" | "numero"; valor: number; min?: number; max?: number }
  | { id: string; nome: Chave; tipo: "sim_nao"; valor: boolean }
  | { id: string; nome: Chave; tipo: "texto"; valor: string }
  | { id: string; nome: Chave; tipo: "tabela"; valor: string }
  | { id: string; nome: Chave; tipo: "escolha"; valor: string; de: { valor: string; nome: Chave | { diz: string } }[] };
export interface Entrada {
  nome: Chave;
  id: string;
  p?: Record<string, unknown>;
  tecla?: string;
  /** Outra tecla para o mesmo: o que um programa de desenho costuma ter, mas que nem todos os teclados têm. */
  tambem?: string;
  /** Quantos objectos têm de estar escolhidos. */
  precisa?: number;
  campos?: Campo[];
  /** Passa o que se escreveu ao que o motor quer. */
  monta?: (v: Record<string, unknown>) => Record<string, unknown>;
}
export type NoDoMenu = Entrada | { nome: Chave; dentro: NoDoMenu[] } | null;

const c = (id: string, tecla?: string, precisa = 0, mais: Partial<Entrada> = {}): Entrada => ({ nome: `vt.${id}` as Chave, id, tecla, precisa, ...mais });
const um = (id: string, tecla?: string, mais?: Partial<Entrada>) => c(id, tecla, 1, mais);
const sub = (nome: string, dentro: NoDoMenu[]): NoDoMenu => ({ nome: `vt.${nome}` as Chave, dentro });
const mm = (id: string, nome: string, pt: number, mais: { min?: number; max?: number } = {}): Campo => ({ id, nome: `vt.${nome}` as Chave, tipo: "mm", valor: pt, ...mais });
const num = (id: string, nome: string, valor: number, min?: number, max?: number, tipo: "numero" | "pct" | "graus" = "numero"): Campo => ({ id, nome: `vt.${nome}` as Chave, tipo, valor, min, max });
const sim = (id: string, nome: string, valor = false): Campo => ({ id, nome: `vt.${nome}` as Chave, tipo: "sim_nao", valor });
const escolha = (id: string, nome: string, valor: string, de: [string, Chave | { diz: string }][]): Campo => ({ id, nome: `vt.${nome}` as Chave, tipo: "escolha", valor, de: de.map(([v, n]) => ({ valor: v, nome: n })) });

const COPIAR = sim("copy", "x.copiar");
const JUNCOES = escolha("joins", "x.cantos", "miter", [["miter", "vt.join.miter"], ["round", "vt.join.round"], ["bevel", "vt.join.bevel"]]);
const EIXO = (valor: string) => escolha("axis", "x.eixo", valor, [["horizontal", "vt.x.horizontal"], ["vertical", "vt.x.vertical"]]);
const caixa = (k: string): Entrada => ({ nome: `vt.caixa.${k}` as Chave, id: "type.changeCase", p: { case: k }, precisa: 1 });
/** As formas do envelope. */
const ENVELOPES = ["arc", "arcLower", "arcUpper", "arch", "bulge", "shellLower", "shellUpper", "flag", "wave", "fish", "rise", "fisheye", "inflate", "squeeze", "twist"];
export const VECTORIZAR = um("imageTrace.makeAndExpand", undefined, { campos: [escolha("preset", "x.predefinicao", "", [])] });

export const EFEITOS = ["stylize.dropShadow", "stylize.innerGlow", "stylize.outerGlow", "stylize.feather", "stylize.roundCorners", "stylize.scribble", "distort.roughen", "distort.zigZag", "distort.twist", "distort.puckerBloat", "distort.tweak", "distort.transform", "path.offsetPath", "path.outlineStroke", "blur.gaussian"];
/** Deformar como efeito: ao contrário do envelope, tira-se a qualquer altura no painel. */
const DEFORMAR = ENVELOPES.map((v) => `warp.${v}`);
export const TODOS_OS_EFEITOS = [...EFEITOS, ...DEFORMAR];
export const nomeDoEfeito = (id: string) => (EFEITOS.includes(id) ? (`vt.ef.${id}` as Chave) : DEFORMAR.includes(id) ? (`vt.env.${id.slice(5)}` as Chave) : null);

const efeito = (id: string): Entrada => ({ nome: nomeDoEfeito(id)!, id: "effect.apply", p: { effect: id }, precisa: 1 });

export const MENUS: { nome: Chave; dentro: NoDoMenu[] }[] = [
  { nome: "vt.menu.editar", dentro: [
    c("edit.undo", "Ctrl+Z"), c("edit.redo", "Ctrl+Shift+Z"), null,
    um("edit.cut", "Ctrl+X"), um("edit.copy", "Ctrl+C"), c("edit.paste", "Ctrl+V"), c("edit.pasteInFront", "Ctrl+F"), c("edit.pasteInBack", "Ctrl+B"), c("edit.pasteInPlace", "Ctrl+Shift+V"), c("edit.pasteOnAllArtboards", "Ctrl+Alt+Shift+V"), null,
    um("edit.duplicate"), um("edit.clear"), null,
    um("edit.colors.toCMYK"), um("edit.colors.toRGB"), um("edit.colors.toGrayscale"), um("edit.colors.invert"),
  ] },
  { nome: "vt.menu.objecto", dentro: [
    sub("sub.transformar", [
      um("object.transformAgain", "Ctrl+D"), null,
      um("object.move", "Ctrl+Shift+M", { campos: [mm("dx", "x.horizontal", 0), mm("dy", "x.vertical", 0), COPIAR] }),
      um("object.rotate", undefined, { campos: [num("angle", "x.angulo", 90, -360, 360, "graus"), COPIAR] }),
      um("object.reflect", undefined, { campos: [EIXO("vertical"), COPIAR] }),
      um("object.scale", undefined, { campos: [num("sx", "x.largura", 100, -10000, 10000, "pct"), num("sy", "x.altura", 100, -10000, 10000, "pct"), COPIAR] }),
      um("object.shear", undefined, { campos: [num("angle", "x.angulo", 10, -89, 89, "graus"), EIXO("horizontal"), COPIAR] }),
      um("object.transformEach", "Ctrl+Alt+Shift+D", { p: { relative: true }, campos: [num("scaleH", "x.largura", 100, -10000, 10000, "pct"), num("scaleV", "x.altura", 100, -10000, 10000, "pct"), num("rotate", "x.angulo", 0, -360, 360, "graus"), COPIAR] }), null,
      um("object.resetBoundingBox"),
    ]),
    sub("sub.dispor", [um("object.arrange.bringToFront", "Ctrl+Shift+PageUp", { tambem: "Ctrl+Shift+]" }), um("object.arrange.bringForward", "Ctrl+PageUp", { tambem: "Ctrl+]" }), um("object.arrange.sendBackward", "Ctrl+PageDown", { tambem: "Ctrl+[" }), um("object.arrange.sendToBack", "Ctrl+Shift+PageDown", { tambem: "Ctrl+Shift+[" }), null, um("object.arrange.sendToCurrentLayer")]),
    null,
    um("object.group", "Ctrl+G"), um("object.ungroup", "Ctrl+Shift+G"),
    sub("sub.trancar", [um("object.lock", "Ctrl+2"), um("object.lock.above"), um("object.lock.otherLayers")]), c("object.unlockAll", "Ctrl+Alt+2"),
    sub("sub.esconder", [{ nome: "vt.object.lock", id: "object.hide", tecla: "Ctrl+3", precisa: 1 }, um("object.hide.above")]), c("object.showAll", "Ctrl+Alt+3"),
    um("object.isolate"), c("object.exitIsolation"), null,
    um("object.expand"), um("object.expandBrush"), um("object.rasterize", undefined, { campos: [num("ppi", "x.resolucao", 300, 36, 2400)], p: { background: "transparent" } }), c("object.createTrimMarks"), null,
    sub("sub.caminho", [
      um("path.join", "Ctrl+J"), um("path.average", "Ctrl+Alt+J", { campos: [escolha("axis", "x.eixo", "both", [["horizontal", "vt.x.horizontal"], ["vertical", "vt.x.vertical"], ["both", { diz: "↔ ↕" }]])] }), um("path.close"), um("path.reverse"), null,
      um("object.path.outlineStroke"), um("object.path.offsetPath", undefined, { campos: [mm("offset", "x.distancia", 72 / 25.4), JUNCOES] }),
      um("object.path.simplify", undefined, { campos: [num("level", "x.precisao", 50, 0, 100)] }), um("object.path.smooth", undefined, { campos: [num("level", "x.precisao", 50, 0, 100)] }), null,
      um("object.path.addAnchorPoints"), um("object.path.divideObjectsBelow"),
      um("object.path.splitIntoGrid", undefined, { campos: [num("rows", "x.linhas", 2, 1, 100), num("columns", "x.colunas", 2, 1, 100), mm("gutter", "x.distancia", 72 / 25.4, { min: 0 })] }), c("object.path.cleanUp"),
    ]),
    sub("sub.mascara", [c("object.clippingMask.make", "Ctrl+7", 2), um("object.clippingMask.release", "Ctrl+Alt+7"), um("object.clippingMask.editContents")]),
    sub("sub.composto", [{ nome: "vt.object.clippingMask.make", id: "object.compoundPath.make", tecla: "Ctrl+8", precisa: 1 }, { nome: "vt.object.clippingMask.release", id: "object.compoundPath.release", tecla: "Ctrl+Alt+Shift+8", precisa: 1 }]),
    sub("sub.forma_composta", [{ nome: "vt.object.clippingMask.make", id: "object.compoundShape.make", precisa: 2 }, { nome: "vt.object.clippingMask.release", id: "object.compoundShape.release", precisa: 1 }, um("object.compoundShape.expand")]),
    sub("sub.mistura", [
      c("object.blend.make", "Ctrl+Alt+B", 2), um("object.blend.options", undefined, { campos: [num("steps", "x.passos", 8, 1, 1000)] }), um("object.blend.reverseFrontToBack"), null,
      { nome: "vt.object.clippingMask.release", id: "object.blend.release", tecla: "Ctrl+Alt+Shift+B", precisa: 1 }, { nome: "vt.object.expand", id: "object.blend.expand", precisa: 1 },
    ]),
    sub("sub.envelope", [
      um("object.envelope.makeWithWarp", "Ctrl+Alt+Shift+W", { campos: [escolha("style", "x.forma", "arc", ENVELOPES.map((v) => [v, `vt.env.${v}` as Chave])), num("bend", "x.curvatura", 50, -100, 100, "pct"), escolha("orientation", "x.eixo", "horizontal", [["horizontal", "vt.x.horizontal"], ["vertical", "vt.x.vertical"]])] }),
      um("object.envelope.makeWithMesh", "Ctrl+Alt+M", { campos: [num("rows", "x.linhas", 4, 1, 50), num("cols", "x.colunas", 4, 1, 50)] }), c("object.envelope.makeWithTopObject", "Ctrl+Alt+C", 2), null,
      { nome: "vt.object.clippingMask.release", id: "object.envelope.release", precisa: 1 }, { nome: "vt.object.expand", id: "object.envelope.expand", precisa: 1 },
    ]),
    sub("sub.repetir", [um("object.repeat.radial"), um("object.repeat.grid"), um("object.repeat.mirror"), null, { nome: "vt.object.clippingMask.release", id: "object.repeat.release", precisa: 1 }, { nome: "vt.object.expand", id: "object.repeat.expand", precisa: 1 }]),
    sub("sub.simbolos", [um("symbol.new"), um("symbol.breakLink")]),
    um("object.pattern.make", undefined, { nome: "vt.object.pattern.make" }),
    VECTORIZAR,
  ] },
  { nome: "vt.menu.texto", dentro: [
    um("type.createOutlines", "Ctrl+Shift+O"), null, um("type.convertToAreaType"), um("type.convertToPointType"), um("type.orientation.horizontal"), um("type.orientation.vertical"), um("type.fitHeadline"), null,
    sub("sub.caixa", [caixa("upper"), caixa("lower"), caixa("title"), caixa("sentence")]), c("type.smartPunctuation"),
  ] },
  { nome: "vt.menu.seleccionar", dentro: [
    c("select.all", "Ctrl+A"), c("select.allOnArtboard", "Ctrl+Alt+A"), c("select.none", "Ctrl+Shift+A"), c("select.reselect", "Ctrl+6"), c("select.inverse"), null,
    um("select.nextAbove", "Ctrl+Alt+PageUp", { tambem: "Ctrl+Alt+]" }), um("select.nextBelow", "Ctrl+Alt+PageDown", { tambem: "Ctrl+Alt+[" }), null,
    sub("sub.igual", ["appearance", "fillAndStroke", "fillColor", "strokeColor", "strokeWeight", "opacity", "blendingMode", "fontFamily", "symbolInstance"].map((k) => um(`select.same.${k}`))),
    sub("menu.objecto", ["openPaths", "strayPoints", "textObjects", "clippingMasks"].map((k) => c(`select.object.${k}`))),
  ] },
  { nome: "vt.menu.efeito", dentro: [...EFEITOS.map(efeito), null, { nome: "vt.sub.deformar", dentro: DEFORMAR.map(efeito) }] },
];

export type Interruptor = "contornos" | "guias" | "guiasInteligentes" | "grelha" | "encaixarNaGrelha" | "encaixarNoPonto" | "encaixarNoPixel" | "caixa" | "pranchetas";
export const INTERRUPTORES: { nome: Chave; id: Interruptor; tecla?: string }[] = [
  { nome: "vt.ver.contornos", id: "contornos", tecla: "Ctrl+Y" }, { nome: "vt.ver.pranchetas", id: "pranchetas" }, { nome: "vt.ver.caixa", id: "caixa", tecla: "Ctrl+Shift+B" },
  { nome: "vt.ver.guias", id: "guias", tecla: "Ctrl+;" }, { nome: "vt.ver.inteligentes", id: "guiasInteligentes", tecla: "Ctrl+U" }, { nome: "vt.ver.grelha", id: "grelha", tecla: "Ctrl+'" },
  { nome: "vt.ver.na_grelha", id: "encaixarNaGrelha", tecla: "Ctrl+Shift+'" }, { nome: "vt.ver.no_ponto", id: "encaixarNoPonto", tecla: "Ctrl+Alt+'" }, { nome: "vt.ver.no_pixel", id: "encaixarNoPixel" },
];
export const DAS_GUIAS: Entrada[] = [c("view.guides.make", "Ctrl+5", 1), c("view.guides.release", "Ctrl+Alt+5"), c("view.guides.clear"), c("view.guides.lock", "Ctrl+Alt+;")];

const entradas = (v: NoDoMenu[]): Entrada[] => v.flatMap((n) => (!n ? [] : "dentro" in n ? entradas(n.dentro) : [n]));
export const TODAS = [...MENUS.flatMap((m) => entradas(m.dentro)), ...DAS_GUIAS];

export const teclasDe = (e: Entrada) => [e.tecla, e.tambem].filter((x): x is string => !!x);
