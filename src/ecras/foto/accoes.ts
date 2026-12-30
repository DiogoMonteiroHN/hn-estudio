// Os menus da Foto. Cada linha diz o nome, a tecla, quando se pode e o que manda ao motor; as que têm o que regular abrem a
// janela do lado, com a imagem a mudar enquanto se mexe. Os menus, os atalhos e os ensaios lêem todos daqui.
import type { Chave } from "../../lingua/textos";
import { AJUSTES, DE_CAMADA, DIRECTOS, FILTROS_DE_CAMADA, passosDoAjuste, passosDoFiltro, valoresDoAjuste } from "./ajustes";
import type { Campo, Valores } from "./campos-das-janelas";
import { valoresDosCampos } from "./campos-das-janelas";
import { MISTURAS } from "./catalogo";
import { PINTAR_NA_MASCARA } from "./passos";
import { vizinha } from "./geometria";
import { efeitosDaCamada, passosDosEfeitos, type EfeitoNaJanela } from "./efeitos";
import { GRUPOS_DE_FILTROS } from "./filtros";
import type { Camada, Documento, Passo } from "./tipos";

export interface Situacao { doc: Documento; a: Camada | null; frente: string; fundo: string; nome: (chave: Chave) => string; /** Já se copiou alguma coisa daqui. */ copiado: boolean }
export interface Accao {
  id: string;
  nome: Chave;
  tecla?: string;
  pode?: (s: Situacao) => boolean;
  /** Sem isto, manda-se o comando que está no `id`, com os valores dos campos. */
  passos?: (v: Valores, s: Situacao) => Passo[];
  campos?: Campo[] | ((s: Situacao) => Campo[]);
  /** Com que valores abre; por omissão, os dos campos. */
  parte?: (s: Situacao) => Valores;
  /** A janela não é uma lista de campos. */
  janela?: "ajuste" | "efeitos";
  /** O tipo do ajuste que a janela regula. */
  ajuste?: string;
  /** Com a janela aberta, carregar na imagem apanha cores dela. */
  pontos?: boolean;
  /** Com a janela aberta, trabalha-se na imagem: arrastar empurra os píxeis, ou põe e puxa pinos. */
  gestos?: "tracos" | "pinos";
  /** Não é do motor: quem a faz é o ecrã. */
  doEcra?: boolean;
  /** Muda a medida da imagem, ou não se vê nela: só se faz ao aplicar. */
  semPrevia?: boolean;
  /** Quem manda no menu é o `pode`: os passos não são o comando do `id` tal e qual. */
  livre?: boolean;
  /** Só se pode quando este outro comando também se pode. */
  como?: string;
  /** Um visto ao lado do nome. */
  ligada?: (s: Situacao) => boolean;
}
export interface Submenu { nome: Chave; itens: Entrada[] }
export type Entrada = Accao | Submenu | null;
export interface Menu { id: string; nome: Chave; itens: Entrada[] }

const n = (k: string, nome: Chave, min: number, max: number, base = 0, un = "", passo = 1): Campo => ({ t: "barra", k, nome, min, max, base, un, passo });
const s = (k: string, nome: Chave, base: boolean): Campo => ({ t: "sim", k, nome, base });
const l = (k: string, nome: Chave, base: string, itens: [string, Chave | null, string?][]): Campo => ({ t: "lista", k, nome, base, itens });
const cor = (k: string, base: string): Campo => ({ t: "cor", k, nome: "f.cor", base });
const MISTURA = l("mode", "f.mistura", "Normal", MISTURAS.map((m) => [m.id, m.nome]));
const OPA = n("opacity", "f.opacidade", 1, 100, 100, "%");
const ESTILOS: [string, Chave][] = [["linear", "f.op.deg.linear"], ["radial", "f.op.deg.radial"], ["angle", "f.op.deg.angular"], ["reflected", "f.op.deg.reflectido"], ["diamond", "f.op.deg.losango"]];

const camada = (x: Situacao) => !!x.a;
const seleccao = (x: Situacao) => !!x.doc.seleccao;
const pixeis = (x: Situacao) => x.a?.tipo === "pixeis" || (x.doc.alvoMascara && !!x.a) || x.doc.mascaraRapida;
/** Os filtros também servem a imagem colocada: aí ficam reguláveis. */
const filtravel = (x: Situacao) => pixeis(x) || x.a?.tipo === "objecto";
/** Só com as cores de uma imagem: nem numa máscara servem. */
const imagem = (x: Situacao) => x.a?.tipo === "pixeis" && !x.doc.mascaraRapida;
const varias = (q: number) => (x: Situacao) => x.doc.seleccionadas.length >= q;
const texto = (x: Situacao) => x.a?.tipo === "texto";
const objecto = (x: Situacao) => x.a?.tipo === "objecto";
const comMascara = (x: Situacao) => !!x.a && x.a.mascara !== null;
const semMascara = (x: Situacao) => !!x.a && x.a.mascara === null && !x.a.fundo;
const comVectorial = (x: Situacao) => !!x.a?.mascaraVectorial;
const estilizavel = (x: Situacao) => !!x.a && !x.a.fundo && !["ajuste", "filtro"].includes(x.a.tipo);
const alfas = (x: Situacao) => (x.doc.canais?.alpha ?? []).filter((c) => c.name !== "Quick Mask");

/** O primeiro «Selecção 1», «Caminho 2»… que ainda não existe: contar os que há repetia nomes depois de se apagar um. */
export function nomeLivre(ha: string[], nome: (n: number) => string): string {
  let i = 1;
  while (ha.includes(nome(i))) i++;
  return nome(i);
}

const a = (id: string, nome: Chave, m: Partial<Accao> = {}): Accao => ({ id, nome, ...m });

const EDITAR: Entrada[] = [
  a("edit.cut", "f.ac.cortar", { tecla: "Ctrl+X", pode: (x) => seleccao(x) && pixeis(x) }),
  a("edit.copy", "f.ac.copiar", { tecla: "Ctrl+C", pode: camada }),
  a("edit.copyMerged", "f.ac.copiar_tudo", { tecla: "Ctrl+Shift+C" }),
  a("edit.paste", "f.ac.colar", { tecla: "Ctrl+V", pode: (x) => x.copiado }),
  a("edit.pasteSpecial.pasteInPlace", "f.ac.colar_no_sitio", { tecla: "Ctrl+Shift+V", pode: (x) => x.copiado }),
  a("edit.pasteSpecial.pasteInto", "f.ac.colar_dentro", { pode: (x) => x.copiado && seleccao(x) }),
  null,
  a("edit.fill", "f.ac.encher", {
    tecla: "Shift+F5", pode: pixeis,
    campos: [l("contents", "f.op.com", "color", [["color", "f.cor"], ["contentAware", "f.op.pelo_conteudo"], ["pattern", "f.op.padrao"], ["history", "f.op.para_historico"]]), { ...cor("color", "#000000"), quando: (v) => v.contents === "color" }, { t: "padrao", k: "pattern", nome: "f.op.padrao", base: "Dots", quando: (v) => v.contents === "pattern" }, MISTURA, OPA, s("preserveTransparency", "f.ac.so_no_que_ha", false)],
    parte: (x) => ({ color: x.frente }),
  }),
  a("edit.stroke", "f.ac.tracar", { pode: (x) => pixeis(x) && !(x.doc.mascaraRapida && x.a?.tipo !== "pixeis"), campos: [n("width", "f.op.espessura", 1, 250, 3, "px"), cor("color", "#000000"), l("location", "f.ef.posicao", "center", [["inside", "f.op.dentro"], ["center", "f.op.ao_centro"], ["outside", "f.op.fora"]]), MISTURA, OPA], parte: (x) => ({ color: x.frente }) }),
  a("edit.contentAwareFill", "f.ac.preencher_conteudo", { pode: (x) => seleccao(x) && pixeis(x), passos: () => [{ id: "edit.contentAwareFill", params: { sampling: "auto" } }] }),
  null,
  a("transformar", "f.ac.transformar_livre", { tecla: "Ctrl+T", pode: camada, doEcra: true }),
  a("deformar", "f.ac.deformar", { pode: camada, doEcra: true }),
  a("edit.puppetWarp", "f.ac.pinos", {
    pode: pixeis, gestos: "pinos",
    campos: [l("mode", "f.pi.modo", "normal", [["rigid", "f.pi.rigido"], ["normal", "f.pi.normal"], ["distort", "f.pi.solto"]]), l("density", "f.pi.densidade", "normal", [["fewer", "f.pi.poucos"], ["normal", "f.pi.normal"], ["more", "f.pi.muitos"]])],
    parte: () => ({ pins: [] }), passos: (v) => ((v.pins as unknown[]).length ? [{ id: "edit.puppetWarp", params: v }] : []),
  }),
  a("edit.contentAwareScale", "f.ac.escala_conteudo", { pode: imagem, campos: [n("scaleX", "f.op.largura", 10, 300, 100, "%"), n("scaleY", "f.op.altura", 10, 300, 100, "%"), n("amount", "f.ac.proteger", 0, 100, 100, "%"), s("protectSkinTones", "f.ac.proteger_pele", false)] }),
  a("edit.transform.again", "f.ac.repetir", { tecla: "Ctrl+Shift+T", pode: camada }),
  a("edit.transform.againCopy", "f.ac.repetir_copia", { tecla: "Ctrl+Alt+Shift+T", pode: camada, como: "edit.transform.again" }),
  { nome: "f.ac.rodar_camada", itens: [
    a("edit.transform.rotate180", "f.ac.rodar180", { pode: camada }), a("edit.transform.rotate90Cw", "f.ac.rodar90", { pode: camada }), a("edit.transform.rotate90Ccw", "f.ac.rodar90_esq", { pode: camada }),
    a("edit.transform.flipHorizontal", "f.ac.espelhar_h", { pode: camada }), a("edit.transform.flipVertical", "f.ac.espelhar_v", { pode: camada }),
  ] },
];

const TAMANHO = (x: Situacao): Campo[] => [
  n("width", "f.op.largura", 1, 20000, x.doc.largura, "px"), n("height", "f.op.altura", 1, 20000, x.doc.altura, "px"), s("manter", "f.op.manter_proporcoes", true),
  l("resample", "f.ac.metodo", "automatic", [["automatic", "f.ac.met.automatico"], ["preserveDetails", "f.ac.met.detalhe"], ["bicubicSmoother", "f.ac.met.suave"], ["bicubicSharper", "f.ac.met.nitido"], ["bilinear", "f.ac.met.simples"], ["nearest", "f.ac.met.exacto"]]),
];
const IMAGEM: Entrada[] = [
  { nome: "f.ac.ajustes", itens: DIRECTOS.map((x) => a(`image.adjustments.${x.tipo}`, x.nome, {
    pode: filtravel, tecla: { levels: "Ctrl+L", curves: "Ctrl+M", hueSaturation: "Ctrl+U", colorBalance: "Ctrl+B", invert: "Ctrl+I", desaturate: "Ctrl+Shift+U" }[x.tipo],
    ...(x.quadros.length || x.especial ? { janela: "ajuste" as const, ajuste: x.tipo, semPrevia: x.tipo === "hdrToning", pontos: x.tipo === "replaceColor", parte: () => ({ ...valoresDosCampos(x.quadros.flatMap((q) => q.campos)), ...(x.tipo === "colorLookup" ? { lut: "warm" } : {}) }) } : {}),
  })) },
  a("image.autoTone", "f.ac.tom_auto", { tecla: "Ctrl+Shift+L", pode: filtravel }), a("image.autoContrast", "f.ac.contraste_auto", { tecla: "Ctrl+Alt+Shift+L", pode: filtravel }), a("image.autoColor", "f.ac.cor_auto", { tecla: "Ctrl+Shift+B", pode: filtravel }),
  null,
  a("image.imageSize", "f.ac.tamanho_imagem", { semPrevia: true, tecla: "Ctrl+Alt+I", campos: TAMANHO, passos: (v) => [{ id: "image.imageSize", params: { width: v.width, height: v.height, resample: v.resample } }] }),
  a("image.canvasSize", "f.ac.tamanho_tela", { semPrevia: true, tecla: "Ctrl+Alt+C", campos: (x) => [n("width", "f.op.largura", 1, 20000, x.doc.largura, "px"), n("height", "f.op.altura", 1, 20000, x.doc.altura, "px"), { t: "ancora", k: "anchor", nome: "f.ac.ancora", base: "center" }, { t: "cor", k: "extensionColor", nome: "f.ac.cor_a_mais", base: "#FFFFFF" }], parte: (x) => ({ extensionColor: x.fundo }) }),
  a("image.trim", "f.ac.aparar", { semPrevia: true, campos: [l("basedOn", "f.ac.aparar_por", "transparent", [["transparent", "f.op.transparente"], ["topLeft", "f.ac.cor_cima"], ["bottomRight", "f.ac.cor_baixo"]])] }),
  a("image.revealAll", "f.ac.mostrar_tudo"),
  { nome: "f.ac.rodar_imagem", itens: [
    a("image.imageRotation.180", "f.ac.rodar180"), a("image.imageRotation.90cw", "f.ac.rodar90"), a("image.imageRotation.90ccw", "f.ac.rodar90_esq"),
    a("image.rotation.arbitrary", "f.ac.rodar_angulo", { semPrevia: true, campos: [n("angle", "f.op.angulo", -180, 180, 0, "°", 0.1)], passos: (v) => (v.angle ? [{ id: "image.rotation.arbitrary", params: v }] : []) }),
    a("image.imageRotation.flipCanvasHorizontal", "f.ac.espelhar_h"), a("image.imageRotation.flipCanvasVertical", "f.ac.espelhar_v"),
  ] },
];

/** Uma camada sozinha, sem selecção, alinha-se com a imagem toda. */
const sozinha = (x: Situacao) => x.doc.seleccionadas.length < 2 && !x.doc.seleccao;
const alinhar = (id: string, nome: Chave) => a(`layer.align.${id}`, nome, { livre: true, pode: (x) => camada(x) && !x.a?.fundo, passos: (_v, x) => (sozinha(x) ? [{ id: "select.all" }, { id: `layer.align.${id}` }, { id: "select.deselect" }] : [{ id: `layer.align.${id}` }]) });
/** Há outra camada para cima (−1) ou para baixo (1), no mesmo grupo. */
const ha = (s: -1 | 1) => (x: Situacao) => !!x.a && !x.a.fundo && (() => { const v = vizinha(x.doc.camadas, x.a.id, s); return !!v && !v.fundo; })();
const distribuir = (id: string, nome: Chave) => a(`layer.distribute.${id}`, nome, { pode: varias(3) });
export const ALINHAR = [alinhar("leftEdges", "f.ac.al.esquerda"), alinhar("horizontalCenters", "f.ac.al.centro_h"), alinhar("rightEdges", "f.ac.al.direita"), alinhar("topEdges", "f.ac.al.cima"), alinhar("verticalCenters", "f.ac.al.centro_v"), alinhar("bottomEdges", "f.ac.al.baixo")];
export const DISTRIBUIR = [distribuir("horizontally", "f.ac.di.horizontal"), distribuir("vertically", "f.ac.di.vertical")];
export const DE_PREENCHIMENTO: Accao[] = [
  a("layer.newFillLayer.solidColor", "f.mais.cor", { passos: (_v, x) => [{ id: "layer.newFillLayer.solidColor", params: { color: x.frente } }, { id: "layer.setProps", params: { name: x.nome("f.tipo.cor") } }] }),
  a("layer.newFillLayer.gradient", "f.ac.pre_degrade", { passos: (_v, x) => [{ id: "layer.newFillLayer.gradient", params: { stops: [[0, x.frente], [1, x.fundo]], method: "classic", smoothness: 0 } }, { id: "layer.setProps", params: { name: x.nome("f.op.degrade") } }] }),
  a("layer.newFillLayer.pattern", "f.ac.pre_padrao", { passos: (_v, x) => [{ id: "layer.newFillLayer.pattern", params: { pattern: "Dots" } }, { id: "layer.setProps", params: { name: x.nome("f.op.padrao") } }] }),
];
export const DE_AJUSTE: Accao[] = DE_CAMADA.map((x) => a(`layer.newAdjustmentLayer.${x.tipo}`, x.nome, { passos: () => passosDoAjuste(x.tipo) }));
export const DE_FILTRO: Accao[] = FILTROS_DE_CAMADA.map((f) => a(`layer.newFilterLayer.${f.comando.slice(7)}`, f.nome, { passos: () => passosDoFiltro(f.comando) }));
export const EFEITOS_DA_CAMADA = a("efeitos", "f.ac.efeitos", {
  pode: estilizavel, janela: "efeitos",
  parte: (x) => ({ lista: x.a?.efeitos?.lista ?? [], efeitos: efeitosDaCamada(x.a?.efeitos?.lista ?? []) }),
  passos: (v, x) => (x.a ? passosDosEfeitos(x.a.id, v.lista as Record<string, Valores>[], v.efeitos as Record<string, EfeitoNaJanela>) : []),
});
const NOVA = a("layer.new.layer", "f.mais.camada", { tecla: "Ctrl+Shift+N", passos: (_v, x) => [{ id: "layer.new.layer", params: { name: x.nome("f.tipo.pixeis") } }] });
const DEFORMAR_TEXTO = l("style", "f.op.estilo", "arc", ["arc", "arcLower", "arcUpper", "arch", "bulge", "shellLower", "shellUpper", "flag", "wave", "fish", "rise", "fisheye", "inflate", "squeeze", "twist", "none"].map((x) => [x, `f.dt.${x}` as Chave]));

const mascarar = (como: string, nome: Chave, pode: Accao["pode"]) => a(`layer.layerMask.${como}`, nome, { pode, passos: () => [{ id: `layer.layerMask.${como}` }, PINTAR_NA_MASCARA] });

const CAMADA: Entrada[] = [
  NOVA,
  a("layer.new.group", "f.mais.grupo", { passos: (_v, x) => [{ id: "layer.new.group", params: { name: x.nome("f.tipo.grupo") } }] }),
  a("duplicar", "f.duplicar", { tecla: "Ctrl+J", pode: camada, doEcra: true }),
  a("layer.groupLayers", "f.agrupar", { tecla: "Ctrl+G", pode: camada, passos: (_v, x) => [{ id: "layer.groupLayers", params: { name: x.nome("f.tipo.grupo") } }] }),
  a("layer.ungroupLayers", "f.desagrupar", { tecla: "Ctrl+Shift+G", pode: (x) => x.a?.tipo === "grupo", passos: (_v, x) => [{ id: "layer.ungroupLayers", params: { layer: x.a?.id } }] }),
  a("recortar_na_de_baixo", "f.recortada", { tecla: "Ctrl+Alt+G", pode: (x) => !!x.a && !x.a.fundo && !!vizinha(x.doc.camadas, x.a.id, 1), ligada: (x) => !!x.a?.recortada, passos: (_v, x) => [{ id: x.a?.recortada ? "layer.releaseClippingMask" : "layer.createClippingMask", params: { layer: x.a?.id } }] }),
  a("layer.new.layerViaCut", "f.ac.cortar_para_camada", { tecla: "Ctrl+Shift+J", pode: (x) => seleccao(x) && pixeis(x) }),
  a("layer.new.layerFromBackground", "f.ac.soltar_fundo", { pode: (x) => !!x.a?.fundo, passos: (_v, x) => [{ id: "layer.new.layerFromBackground", params: { name: x.a?.nome } }] }),
  null,
  EFEITOS_DA_CAMADA,
  a("layer.layerStyle.copyLayerStyle", "f.ac.copiar_efeitos", { pode: (x) => !!x.a?.efeitos }),
  a("layer.layerStyle.pasteLayerStyle", "f.ac.colar_efeitos", { pode: estilizavel }),
  a("layer.layerStyle.clear", "f.ac.tirar_efeitos", { pode: (x) => !!x.a?.efeitos }),
  a("layer.layerStyle.createLayer", "f.ac.efeitos_em_camadas", { pode: (x) => !!x.a?.efeitos }),
  null,
  { nome: "f.ac.nova_ajuste", itens: DE_AJUSTE },
  { nome: "f.ac.nova_preenchimento", itens: DE_PREENCHIMENTO },
  { nome: "f.ac.nova_filtro", itens: DE_FILTRO },
  { nome: "f.ac.objecto", itens: [
    a("layer.smartObjects.convertToSmartObject", "f.ac.ob.converter", { pode: (x) => camada(x) && !objecto(x) }), a("layer.smartObjects.newSmartObjectViaCopy", "f.ac.ob.copia", { pode: objecto }),
    a("layer.smartObjects.convertToLayers", "f.ac.ob.camadas", { pode: objecto }), a("layer.smartObjects.rasterize", "f.passar_a_imagem", { pode: objecto }), a("layer.smartFilter.clearSmartFilters", "f.ac.ob.tirar_filtros", { pode: (x) => !!x.a?.filtros?.length }),
  ] },
  { nome: "f.mascara", itens: [
    mascarar("revealAll", "f.ac.ms.mostrar", semMascara), mascarar("hideAll", "f.ac.ms.esconder", semMascara), mascarar("revealSelection", "f.mascara.da_seleccao", (x) => semMascara(x) && seleccao(x)),
    a("layer.layerMask.apply", "f.ac.ms.aplicar", { pode: (x) => comMascara(x) && x.a?.tipo === "pixeis" }), a("layer.layerMask.delete", "f.ac.ms.apagar", { pode: comMascara }),
    null,
    a("layer.vectorMask.revealAll", "f.ac.mv.mostrar", { pode: (x) => camada(x) && !x.a?.fundo && !comVectorial(x) && x.a?.tipo !== "forma" }), a("layer.vectorMask.currentPath", "f.ac.mv.caminho", { pode: (x) => camada(x) && !x.a?.fundo && x.doc.caminhoDeTrabalho && x.a?.tipo !== "forma", passos: () => [{ id: "layer.vectorMask.currentPath", params: { name: "work" } }] }),
    a("layer.vectorMask.enabled", "f.ac.mv.ligar", { pode: comVectorial, ligada: (x) => !!x.a?.mascaraVectorial?.ligada }), a("layer.vectorMask.delete", "f.ac.mv.apagar", { pode: comVectorial }),
  ] },
  a("layer.removeBackground", "f.ac.tirar_fundo", { pode: (x) => x.a?.tipo === "pixeis" }),
  null,
  { nome: "f.ac.arrumar", itens: [a("layer.arrange.bringToFront", "f.ac.ar.frente", { tecla: "Ctrl+Shift+]", pode: ha(-1) }), a("layer.arrange.bringForward", "f.ac.ar.avancar", { tecla: "Ctrl+]", pode: ha(-1) }), a("layer.arrange.sendBackward", "f.ac.ar.recuar", { tecla: "Ctrl+[", pode: ha(1) }), a("layer.arrange.sendToBack", "f.ac.ar.tras", { tecla: "Ctrl+Shift+[", pode: ha(1) }), a("layer.arrange.reverse", "f.ac.ar.inverter", { pode: varias(2) })] },
  { nome: "f.ac.alinhar", itens: ALINHAR },
  { nome: "f.ac.distribuir", itens: [...DISTRIBUIR, distribuir("leftEdges", "f.ac.al.esquerda"), distribuir("horizontalCenters", "f.ac.al.centro_h"), distribuir("rightEdges", "f.ac.al.direita"), distribuir("topEdges", "f.ac.al.cima"), distribuir("verticalCenters", "f.ac.al.centro_v"), distribuir("bottomEdges", "f.ac.al.baixo")] },
  { nome: "f.ac.combinar", itens: [a("layer.combineShapes.unite", "f.op.unir", { pode: varias(2) }), a("layer.combineShapes.subtractFrontShape", "f.ac.co.tirar", { pode: varias(2) }), a("layer.combineShapes.intersectShapeAreas", "f.ac.co.cruzar", { pode: varias(2) }), a("layer.combineShapes.excludeOverlappingShapes", "f.op.excluir", { pode: varias(2) })] },
  a("layer.linkLayers", "f.ac.ligar_camadas", { pode: varias(2), ligada: (x) => x.a?.ligada !== undefined }),
  { nome: "f.fer.texto", itens: [
    a("type.warpText", "f.ac.deformar_texto", { pode: texto, campos: [DEFORMAR_TEXTO, n("bend", "f.ac.curvatura", -100, 100, 30, "%"), n("horizontalDistortion", "f.ac.dist_h", -100, 100, 0, "%"), n("verticalDistortion", "f.ac.dist_v", -100, 100, 0, "%"), l("orientation", "f.ac.orientacao", "horizontal", [["horizontal", "f.op.sim.horizontal"], ["vertical", "f.op.sim.vertical"]])] }),
    a("type.convertToShape", "f.ac.texto_forma", { pode: texto }), a("type.createWorkPath", "f.ac.texto_caminho", { pode: texto }),
    a("type.convertToParagraphText", "f.ac.texto_caixa", { pode: (x) => texto(x) && x.a?.texto?.caixa === "Point" }), a("type.convertToPointText", "f.ac.texto_linha", { pode: (x) => texto(x) && x.a?.texto?.caixa !== "Point", passos: (_v, x) => emLinhas(x) }),
    a("type.orientation.vertical", "f.ac.texto_vertical", { pode: (x) => texto(x) && !x.a?.texto?.vertical }), a("type.orientation.horizontal", "f.ac.texto_horizontal", { pode: (x) => texto(x) && !!x.a?.texto?.vertical }),
  ] },
  a("layer.rasterize.layer", "f.passar_a_imagem", { pode: (x) => !!x.a && ["texto", "forma", "cor", "objecto"].includes(x.a.tipo) }),
  { nome: "f.ac.franjas", itens: [a("layer.matting.defringe", "f.ac.fr.tirar", { pode: imagem, campos: [n("width", "f.op.largura", 1, 50, 1, "px")] }), a("layer.matting.colorDecontaminate", "f.ac.fr.cor", { pode: (x) => x.a?.tipo === "pixeis" && !!x.a.mascara, campos: [n("amount", "f.fil.quantidade", 0, 100, 100, "%"), n("radius", "f.fil.raio", 1, 100, 4, "px")] }), a("layer.matting.removeBlackMatte", "f.ac.fr.preto", { pode: imagem }), a("layer.matting.removeWhiteMatte", "f.ac.fr.branco", { pode: imagem })] },
  null,
  a("layer.mergeLayers", "f.ac.fundir", { tecla: "Ctrl+E", pode: camada }), a("layer.mergeVisible", "f.ac.fundir_visiveis", { tecla: "Ctrl+Shift+E", pode: (x) => { const v = x.doc.camadas.filter((c) => c.visivel); return v.length > 1 || v[0]?.tipo === "grupo"; } }), a("layer.stampVisible", "f.ac.carimbar", { tecla: "Ctrl+Alt+Shift+E" }), a("layer.flattenImage", "f.ac.achatar"),
];

/** O motor deita fora as linhas que não cabem na caixa: ela cresce primeiro, para não se perder nada do que está escrito. */
function emLinhas(x: Situacao): Passo[] {
  const layer = x.a!.id;
  const q = x.a!.texto!;
  const caixa = (q.caixa as { Box?: { width: number; height: number } }).Box;
  const converter = { id: "type.convertToPointText", params: { layer } };
  if (!caixa || q.vertical) return [converter];
  const altura = caixa.height + (q.texto.length + 1) * Math.max(q.tamanho, q.entrelinha ?? 0) * 3;
  return [{ id: "type.edit", params: { layer, box: [0, 0, caixa.width, altura], transform: q.matriz } }, converter];
}

const modificar = (id: string, nome: Chave, max: number, base: number) => a(`select.modify.${id}`, nome, { pode: seleccao, campos: [n("radius", "f.fil.raio", 1, max, base, "px")] });
const SELECCIONAR: Entrada[] = [
  a("select.all", "f.ac.tudo", { tecla: "Ctrl+A" }), a("select.deselect", "f.sel.tirar", { tecla: "Ctrl+D", pode: seleccao }), a("select.reselect", "f.ac.outra_vez", { tecla: "Ctrl+Shift+D", pode: (x) => !seleccao(x) }), a("select.inverse", "f.sel.inverter", { tecla: "Ctrl+Shift+I", pode: seleccao }),
  null,
  a("select.subject", "f.sel.assunto"), a("select.sky", "f.ac.ceu"),
  a("select.colorRange", "f.ac.gama", {
    pontos: true, parte: (x) => ({ color: x.frente }),
    campos: [l("select", "f.op.zona", "sampledColors", [["sampledColors", "f.ac.ga.cor"], ["reds", "f.aj.reds"], ["yellows", "f.aj.yellows"], ["greens", "f.aj.greens"], ["cyans", "f.aj.cyans"], ["blues", "f.aj.blues"], ["magentas", "f.aj.magentas"], ["highlights", "f.aj.highlights"], ["midtones", "f.op.medios"], ["shadows", "f.aj.shadows"], ["skinTones", "f.ac.ga.pele"]]), { ...cor("color", "#E60F7D"), quando: (v) => v.select === "sampledColors" }, n("fuzziness", "f.tolerancia", 0, 200, 40), s("invert", "f.sel.inverter", false)],
    passos: (v) => {
      const { invert, points, subtractPoints, color, fuzziness, select } = v;
      const daImagem = select === "sampledColors";
      const tons = ["highlights", "midtones", "shadows"].includes(String(select));
      return [{ id: "select.colorRange", params: { select, fuzziness: tons ? Math.min(100, Number(fuzziness)) : fuzziness, ...(daImagem ? ((points as unknown[] | undefined)?.length ? { points, ...((subtractPoints as unknown[] | undefined)?.length ? { subtractPoints } : {}) } : { color }) : {}) } }, ...(invert ? [{ id: "select.inverse" }] : [])];
    },
  }),
  a("select.focusArea", "f.ac.focada", { campos: [n("range", "f.op.alcance", 0, 1, 0.5, "", 0.01), n("noise", "f.din.ruido", 0, 1, 0, "", 0.01)] }),
  null,
  a("select.refineEdge", "f.ac.refinar", {
    tecla: "Ctrl+Alt+R", pode: seleccao,
    campos: [n("radius", "f.fil.raio", 0, 250, 0, "px"), s("smartRadius", "f.ac.re.raio_esperto", true), n("smooth", "f.op.antiserrilha", 0, 100, 0), n("feather", "f.op.esbater", 0, 250, 0, "px"), n("contrast", "f.aj.contrast", 0, 100, 0, "%"), n("shiftEdge", "f.ac.re.mover", -100, 100, 0, "%"), s("decontaminate", "f.ac.fr.cor", false), l("output", "f.ac.re.para", "selection", [["selection", "f.ac.re.seleccao"], ["layerMask", "f.mascara"], ["newLayer", "f.op.camada_nova"], ["newLayerWithMask", "f.ac.re.nova_mascara"]])],
  }),
  { nome: "f.ac.modificar", itens: [modificar("border", "f.ac.mo.contorno", 200, 5), modificar("smooth", "f.ac.mo.suavizar", 100, 5), modificar("expand", "f.ac.mo.expandir", 500, 5), modificar("contract", "f.ac.mo.contrair", 500, 5), modificar("feather", "f.op.esbater", 250, 5)] },
  a("select.grow", "f.ac.crescer", { pode: seleccao, campos: [n("tolerance", "f.tolerancia", 0, 255, 32)] }), a("select.similar", "f.ac.semelhante", { pode: seleccao, campos: [n("tolerance", "f.tolerancia", 0, 255, 32)] }),
  a("transformar_seleccao", "f.ac.transformar_sel", { pode: seleccao, doEcra: true }),
  a("select.editInQuickMaskMode", "f.mascara_rapida", { ligada: (x) => x.doc.mascaraRapida }),
  a("select.toWorkPath", "f.ac.sel_caminho", { pode: seleccao, campos: [n("tolerance", "f.op.ajuste_curva", 0.5, 10, 2, "px", 0.5)] }),
  null,
  a("select.saveSelection", "f.ac.guardar_sel", { semPrevia: true, pode: seleccao, campos: (x) => [{ t: "texto", k: "name", nome: "f.ac.nome", base: nomeLivre(alfas(x).map((c) => c.name), (i) => `${x.nome("f.ac.re.seleccao")} ${i}`) }] }),
  a("select.loadSelection", "f.ac.carregar_sel", {
    pode: (x) => alfas(x).length > 0,
    campos: (x) => [l("channel", "f.ac.re.seleccao", String(alfas(x)[0]?.index ?? 0), alfas(x).map((c) => [String(c.index), null, c.name])), l("operation", "f.op.operacao_sel", "new", [["new", "f.op.nova"], ["add", "f.op.somar"], ["subtract", "f.op.tirar"], ["intersect", "f.op.cruzar"]]), s("invert", "f.sel.inverter", false)],
    // Pelo número: dois canais podem ter o mesmo nome.
    passos: (v) => [{ id: "select.loadSelection", params: { ...v, channel: Number(v.channel) } }],
  }),
];

const FILTRO: Entrada[] = [
  a("inteligente", "f.ac.inteligente", { pode: (x) => camada(x) && !objecto(x), passos: () => [{ id: "layer.smartObjects.convertToSmartObject" }] }),
  a("filter.liquify", "f.ac.dissolver", {
    tecla: "Ctrl+Shift+X", pode: pixeis, gestos: "tracos",
    campos: [
      l("tool", "f.dl.ferramenta", "forwardWarp", [["forwardWarp", "f.dl.empurrar"], ["reconstruct", "f.dl.reconstruir"], ["smooth", "f.dl.alisar"], ["twirlCw", "f.dl.rodar"], ["twirlCcw", "f.dl.rodar_esq"], ["pucker", "f.dl.encolher"], ["bloat", "f.dl.aumentar"], ["pushLeft", "f.dl.lado"], ["freeze", "f.dl.congelar"], ["thaw", "f.dl.descongelar"]]),
      n("size", "f.tamanho", 1, 1500, 100, "px"), n("density", "f.dl.densidade", 0, 100, 50), n("pressure", "f.dl.pressao", 1, 100, 100),
    ],
    parte: (x) => ({ size: Math.max(20, Math.round(Math.min(x.doc.largura, x.doc.altura) / 6)), strokes: [] }), passos: (v) => ((v.strokes as unknown[]).length ? [{ id: "filter.liquify", params: { strokes: v.strokes } }] : []),
  }),
  null,
  ...GRUPOS_DE_FILTROS.flatMap((g): Entrada[] => {
    const itens = g.filtros.map((f) => a(f.comando, f.nome, { pode: filtravel, ...(f.campos.length ? { campos: f.campos } : {}) }));
    return g.nome ? [{ nome: g.nome, itens }] : itens;
  }),
];

const VER: Entrada[] = [
  a("aproximar", "f.aproximar", { tecla: "Ctrl++", doEcra: true }), a("afastar", "f.afastar", { tecla: "Ctrl+-", doEcra: true }), a("ajustar", "f.ajustar_ao_ecra", { tecla: "Ctrl+0", doEcra: true }), a("igual", "f.ac.tamanho_real", { tecla: "Ctrl+1", doEcra: true }), a("vista_direita", "f.ac.vista_direita", { tecla: "Esc", doEcra: true }),
  null,
  a("reguas", "f.ac.reguas", { tecla: "Ctrl+R", doEcra: true }), a("guias", "f.ac.guias", { tecla: "Ctrl+;", doEcra: true }), a("grelha", "f.ac.grelha", { tecla: "Ctrl+'", doEcra: true }), a("encaixe", "f.ac.encaixe", { tecla: "Ctrl+Shift+;", doEcra: true }),
  null,
  a("view.newGuide", "f.ac.nova_guia", { campos: (x) => [l("orientation", "f.ac.orientacao", "vertical", [["vertical", "f.op.sim.vertical"], ["horizontal", "f.op.sim.horizontal"]]), { ...n("position", "f.ef.posicao", 0, Math.max(x.doc.largura, x.doc.altura), Math.round(x.doc.largura / 2), "px") }] }),
  a("view.newGuideLayout", "f.ac.guias_colunas", { campos: [n("columns", "f.ac.colunas", 0, 24, 3), n("rows", "f.ac.linhas", 0, 24, 0), n("gutter", "f.ac.intervalo", 0, 500, 0, "px"), n("margin", "f.ac.margem", 0, 1000, 0, "px"), s("clearExisting", "f.ac.tirar_as_de_antes", true)] }),
  a("view.clearGuides", "f.ac.tirar_guias", { pode: (x) => x.doc.guias.h.length + x.doc.guias.v.length > 0 }),
];

export const MENUS: Menu[] = [
  { id: "editar", nome: "f.editar", itens: EDITAR }, { id: "imagem", nome: "f.tipo.pixeis", itens: IMAGEM }, { id: "camada", nome: "f.mn.camada", itens: CAMADA },
  { id: "seleccionar", nome: "f.fer.seleccionar", itens: SELECCIONAR }, { id: "filtro", nome: "f.tipo.filtro", itens: FILTRO }, { id: "ver", nome: "f.mn.ver", itens: VER },
];
const espalmar = (e: Entrada[]): Accao[] => e.flatMap((x) => (x === null ? [] : "itens" in x ? espalmar(x.itens) : [x]));
export const ACCOES: Accao[] = espalmar(MENUS.flatMap((m) => m.itens));
export const accaoDe = (id: string) => ACCOES.find((x) => x.id === id);

/** Só não se pode por a camada não ser uma imagem retocável: a linha fica acesa, e carregar nela oferece-se para a passar. */
export const seFosseImagem = (x: Accao, st: Situacao) =>
  !!x.pode && x.id !== "layer.smartObjects.convertToSmartObject" && !!st.a && ["objecto", "texto", "forma", "cor"].includes(st.a.tipo) && !x.pode(st) && x.pode({ ...st, a: { ...st.a, tipo: "pixeis" } });
/** Se a linha do menu está acesa. `recusados`: os que o motor disse que agora não correm. */
export const acesa = (x: Accao, st: Situacao, recusados: ReadonlySet<string>) => (!x.pode || x.pode(st) ? x.livre || !recusados.has(x.como ?? x.id) : seFosseImagem(x, st));

export const camposDa = (x: Accao, st: Situacao): Campo[] => (typeof x.campos === "function" ? x.campos(st) : x.campos ?? (x.ajuste ? AJUSTES.find((y) => y.tipo === x.ajuste)?.quadros.flatMap((q) => q.campos) ?? [] : []));
export const temJanela = (x: Accao) => !!x.campos || !!x.janela;
export const valoresDaAccao = (x: Accao, st: Situacao): Valores => ({ ...valoresDosCampos(camposDa(x, st)), ...x.parte?.(st) });
/** O que uma acção manda fazer, com o que está regulado. */
export function passosDa(x: Accao, v: Valores, st: Situacao): Passo[] {
  if (x.passos) return x.passos(v, st);
  // As cores apanhadas na imagem valem mais do que a escrita: o motor, com as duas, olha só para a escrita.
  // Com um ponto só, ele usa a cor da frente: diz-se-lhe o mesmo ponto duas vezes.
  const pontos = v.points as unknown[] | undefined;
  if (pontos?.length) v = { ...v, color: undefined, points: pontos.length > 1 ? pontos : [...pontos, ...pontos] };
  const campos = camposDa(x, st);
  if (!campos.length) return [{ id: x.id, ...(Object.keys(v).length ? { params: v } : {}) }];
  const deFora = campos.filter((c) => c.quando && !c.quando(v)).map((c) => c.k.split(".")[0]);
  const ficam = new Set(campos.filter((c) => !c.quando || c.quando(v)).map((c) => c.k.split(".")[0]));
  return [{ id: x.id, params: Object.fromEntries(Object.entries(valoresDoAjuste(v)).filter(([k]) => !deFora.includes(k) || ficam.has(k))) }];
}

/** A tecla que se carregou, escrita como nos menus. */
export function escreverTecla(e: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">): string {
  // Com Shift, o que se escreve muda de teclado para teclado; a letra e os parênteses rectos lêem-se do sítio da tecla.
  const letra = /^Key([A-Z])$/.exec(e.code)?.[1];
  const k = letra ?? { BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'" }[e.code] ?? e.key.toUpperCase();
  return `${e.ctrlKey || e.metaKey ? "Ctrl+" : ""}${e.altKey ? "Alt+" : ""}${e.shiftKey ? "Shift+" : ""}${k}`;
}
export const accaoDaTecla = (tecla: string) => ACCOES.find((x) => x.tecla === tecla && tecla.length > 1 && x.tecla !== "Esc");
