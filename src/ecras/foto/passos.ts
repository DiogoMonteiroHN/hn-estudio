// De um gesto na imagem aos passos que ele pede ao motor. Sem ecrã: tudo o que é preciso vem no `Contexto`.
import { linguaAgora, traduzir } from "../../lingua/lingua";
import type { Chave } from "../../lingua/textos";
import { CATALOGO, type Ferramenta, type Valores } from "./catalogo";
import { contornoDaForma, type Caminho } from "./caminhos";
import type { Ponto } from "./geometria";
import type { Camada, Documento, Limites, Passo } from "./tipos";

/** O que se mexeu na dinâmica do pincel; o resto é o do pincel escolhido. */
export type Dinamica = Record<string, unknown>;
export interface Contexto {
  doc: Documento;
  activa: Camada | null;
  v: Valores;
  frente: string;
  fundo: string;
  dinamica: Dinamica;
  /** Alt em baixo ao começar: faz o contrário (clarear em vez de escurecer, tirar em vez de juntar). */
  alt: boolean;
  /** A zona da vista: a borracha em bloco e a rotação da ponta dependem dela. */
  zoom: number;
  angulo: number;
  clonagem: Clonagem;
}
export interface Clonagem {
  /** De onde se copia: o ponto escolhido, antes do primeiro traço; depois, a distância a que ele ficou. */
  origem?: Ponto;
  distancia?: Ponto;
}
export type Modo = "replace" | "add" | "subtract" | "intersect";

const nome = (chave: Chave) => traduzir(linguaAgora().lingua, chave);
const n = (v: unknown) => Number(v ?? 0);
const pct = (v: unknown) => n(v) / 100;

/** Pintar só em píxeis: se a camada escolhida for outra coisa, abre-se uma nova por cima, no mesmo gesto. */
function camadaParaPintar(c: Contexto, chave: Chave): Passo[] {
  return c.activa?.tipo === "pixeis" ? [] : [{ id: "layer.new.layer", params: { name: nome(chave) } }];
}
export const naMascara = (c: Pick<Contexto, "doc" | "activa">) => c.doc.alvoMascara && !!c.activa && c.activa.mascara !== null;
/** Nas máscaras não há cores. Na da camada, o pincel mostra e a borracha esconde; na rápida, o pincel põe o vermelho e a borracha tira-o. */
const naMascaraPinta = (alvoAgora: string, apagar: boolean) => ((alvoAgora === "quickMask") !== apagar ? "#000000" : "#ffffff");
const alvo = (c: Contexto) => (c.doc.mascaraRapida ? "quickMask" : naMascara(c) ? "mask" : "pixels");

/** O motor recusa-as em qualquer máscara: só mexem nas cores de uma imagem. */
export const SO_NA_IMAGEM: ReadonlySet<Ferramenta> = new Set(["borracha_fundo", "borracha_magica", "olhos_vermelhos", "substituir_cor", "pincel_historico", "pincel_artistico"]);
/** Deixa a máscara e volta à imagem. A rápida, ao sair, faz-se selecção. */
export const sairDaMascara = (doc: Documento): Passo => (doc.mascaraRapida ? { id: "select.editInQuickMaskMode", params: { on: false } } : { id: "channel.target", params: { channel: "composite" } });
/** Criada a máscara, é nela que se pinta: senão o traço seguinte ia para uma camada nova. */
export const PINTAR_NA_MASCARA: Passo = { id: "channel.target", params: { channel: "mask" } };

/** Os passos de um traço. `pontos`: x, y e, com caneta, pressão e inclinação. */
export function passosDoTraco(f: Ferramenta, pontos: number[][], c: Contexto): Passo[] {
  const { v } = c;
  const target = alvo(c);
  const fora = target !== "pixels";
  const base = { points: pontos, size: n(v.tamanho) };
  const brush: Dinamica = { ...c.dinamica, ...("pressaoTamanho" in v ? { pressureSize: v.pressaoTamanho } : {}), ...("pressaoOpacidade" in v ? { pressureOpacity: v.pressaoOpacidade } : {}) };
  const preset = v.preset ? { preset: v.preset } : {};
  // Os da família do retoque medem a dureza e a opacidade de 0 a 100; os pincéis, de 0 a 1.
  const retoque = { ...base, hardness: n(v.dureza), target };
  // Na fotografia, que é o fundo, lê-se só ela: senão o efeito dos ajustes de cima ficava gravado nela.
  const noFundo = c.activa?.tipo === "pixeis" && c.doc.camadas[c.doc.camadas.length - 1]?.id === c.activa.id;
  const todas = v.todas === true && !noFundo;
  const pintar = (chave: Chave) => (fora ? [] : camadaParaPintar(c, chave));
  switch (f) {
    case "pincel":
    case "lapis": {
      const comum = { ...base, ...preset, opacity: pct(v.opacidade), smoothing: pct(v.suavizar), mode: v.modo, target, brush, color: fora ? naMascaraPinta(target, false) : c.frente };
      return [...pintar("f.camada.pincel"), f === "lapis"
        ? { id: "paint.pencil", params: { ...comum, smoothing: undefined, brush: { ...brush, smoothing: { amount: pct(v.suavizar) } }, autoErase: v.apagarSozinho } }
        : { id: "paint.stroke", params: { ...comum, hardness: pct(v.dureza), flow: pct(v.fluxo), zoom: c.zoom, viewAngle: c.angulo } }];
    }
    case "borracha": {
      if (v.paraHistorico && !fora) return [{ id: "paint.historyBrush", params: { ...retoque, opacity: n(v.opacidade), flow: n(v.fluxo), eraseToHistory: true, pencil: v.ponta !== "pincel", block: v.ponta === "bloco", zoom: c.zoom } }];
      const apagar = fora ? { color: naMascaraPinta(target, true) } : { erase: true, color: "#000000" };
      const comum = { ...base, ...preset, opacity: pct(v.opacidade), target, brush, ...apagar };
      return [v.ponta === "pincel" ? { id: "paint.stroke", params: { ...comum, hardness: pct(v.dureza), flow: pct(v.fluxo) } } : { id: "paint.pencil", params: { ...comum, block: v.ponta === "bloco", zoom: c.zoom } }];
    }
    case "substituir_cor":
      return [{ id: "paint.colorReplacement", params: { ...base, brush: { hardness: pct(v.dureza) }, mode: v.modo, sampling: v.recolher, limits: v.limites, tolerance: Math.max(1, n(v.tolerancia)), color: c.frente, seed: 1 } }];
    case "misturador":
      return [...pintar("f.camada.pincel"), { id: "paint.mixerBrush", params: { ...base, ...preset, brush: c.dinamica, wet: v.molhado, load: v.carga, mix: v.mistura, flow: v.fluxo, color: fora ? naMascaraPinta(target, false) : c.frente, sampleAllLayers: todas, seed: 1 } }];
    case "borracha_fundo":
      return [{ id: "paint.backgroundEraser", params: { ...base, hardness: pct(v.dureza), sampling: v.recolher, limits: v.limites, tolerance: Math.max(1, n(v.tolerancia)), protectForegroundColor: v.proteger, seed: 1 } }];
    case "corrigir":
      return [...pintar("f.camada.retoque"), { id: "paint.spotHealing", params: { ...retoque, type: v.tipo, sampleAllLayers: todas } }];
    case "remover":
      return [...pintar("f.camada.retoque"), { id: "paint.remove", params: { ...retoque, hardness: 100, closeLoops: v.fechar, sampleAllLayers: todas, newLayer: v.camadaNova } }];
    case "corrigir_fonte":
    case "clonar": {
      const deOnde = v.alinhado && c.clonagem.distancia ? { offset: c.clonagem.distancia } : { source: c.clonagem.origem };
      const comum = { ...retoque, ...deOnde, aligned: v.alinhado, sampleLayer: v.amostra, mode: v.modo };
      return [...pintar("f.camada.retoque"), f === "clonar"
        ? { id: "paint.cloneStamp", params: { ...comum, opacity: n(v.opacidade), flow: n(v.fluxo) } }
        : { id: "paint.healingBrush", params: comum }];
    }
    case "carimbo_padrao":
      return [...pintar("f.camada.pincel"), { id: "paint.patternStamp", params: { ...retoque, opacity: n(v.opacidade), pattern: v.padrao, scale: v.escala, aligned: v.alinhado, impressionist: v.impressao, mode: v.modo } }];
    case "pincel_historico":
      return [{ id: "paint.historyBrush", params: { ...retoque, opacity: n(v.opacidade), flow: n(v.fluxo), mode: v.modo } }];
    case "pincel_artistico":
      return [{ id: "paint.artHistoryBrush", params: { ...base, opacity: n(v.opacidade), style: v.estilo, area: v.area, seed: 1 } }];
    case "desfocar":
    case "nitidez": {
      const foco = (f === "nitidez") !== c.alt; // com Alt, uma faz o que a outra faz
      return [{ id: foco ? "paint.sharpen" : "paint.blur", params: { ...retoque, strength: v.forca, mode: v.modo, ...(foco && "proteger" in v ? { protectDetail: v.proteger } : {}) } }];
    }
    case "dedo":
      return [...(v.comTinta ? [{ id: "tools.setColors", params: { foreground: c.frente } }] : []), { id: "paint.smudge", params: { ...retoque, strength: v.forca, mode: v.modo, fingerPainting: v.comTinta } }];
    case "subexpor":
    case "sobreexpor":
      return [{ id: (f === "subexpor") !== c.alt ? "paint.dodge" : "paint.burn", params: { ...retoque, range: v.zona, exposure: v.exposicao, protectTones: v.proteger } }];
    case "esponja":
      return [{ id: "paint.sponge", params: { ...retoque, flow: n(v.fluxo), mode: v.acto, vibrance: v.vivacidade } }];
    default:
      return [];
  }
}

const passoDaSeleccaoRapida = (pontos: number[][], c: Contexto, modo: Modo): Passo => ({
  id: "select.quick", params: { points: pontos.map((p) => p.slice(0, 2)), size: n(c.v.tamanho), mode: modo, sampleAllLayers: c.v.todas, enhanceEdge: c.v.realcar },
});

/** As ferramentas que fazem selecção. `null`: o gesto não chegou para nada (um clique onde se esperava uma área). */
export function passoDaSeleccao(f: Ferramenta, g: { caixa?: Limites; pontos?: number[][]; ponto?: Ponto }, c: Contexto, modo: Modo): Passo | null {
  const { v } = c;
  const { largura, altura } = c.doc;
  const pontos = g.pontos?.map((p) => p.slice(0, 2));
  const contorno = { antiAlias: v.antiserrilha !== false, feather: n(v.esbater), mode: modo };
  switch (f) {
    case "sel_rect":
    case "sel_elipse": {
      if (!g.caixa || g.caixa[2] < 1 || g.caixa[3] < 1) return null;
      const [x, y, width, height] = g.caixa;
      return { id: "select.rect", params: { x, y, width, height, ellipse: f === "sel_elipse", ...contorno } };
    }
    case "sel_linha":
      return g.ponto ? { id: "select.rect", params: { x: 0, y: Math.floor(g.ponto[1]), width: largura, height: 1, line: "row", mode: modo } } : null;
    case "sel_coluna":
      return g.ponto ? { id: "select.rect", params: { x: Math.floor(g.ponto[0]), y: 0, width: 1, height: altura, line: "column", mode: modo } } : null;
    case "laco":
    case "laco_poligonal":
      return pontos && pontos.length > 2 ? { id: "select.lasso", params: { points: pontos, clipToCanvas: true, polygonal: f === "laco_poligonal", ...contorno } } : null;
    case "laco_magnetico":
      return pontos && pontos.length > 2 ? { id: "select.magneticLasso", params: { points: pontos, width: v.alcance, contrast: v.contraste, mode: modo } } : null;
    case "sel_objecto": {
      const area = g.caixa && g.caixa[2] > 3 && g.caixa[3] > 3 ? { rect: g.caixa } : g.ponto ? { point: g.ponto } : null;
      return area && { id: "select.object", params: { ...area, mode: modo, sampleAllLayers: v.todas, hardEdge: v.durinha } };
    }
    case "varinha":
      return g.ponto ? { id: "select.magicWand", params: { x: Math.floor(g.ponto[0]), y: Math.floor(g.ponto[1]), tolerance: v.tolerancia, sampleSize: n(v.lado), contiguous: v.contiguos, antiAlias: v.antiserrilha, sampleAllLayers: v.todas, mode: modo } } : null;
    case "sel_rapida":
      return pontos?.length ? passoDaSeleccaoRapida(pontos, c, modo) : null;
    case "sel_pincel":
      return pontos?.length ? { id: "select.brush", params: { points: pontos, size: n(v.tamanho), hardness: v.dureza, opacity: v.opacidade, mode: modo === "subtract" ? "subtract" : "add" } } : null;
    default:
      return null;
  }
}

const degradeSimples = (c: Contexto) => ({ gradient: { stops: [[0, c.frente], [1, c.fundo]], angle: 90 } });
const enchimento = (c: Contexto) => (c.v.encher === "nada" ? null : c.v.encher === "fundo" ? c.fundo : c.v.encher === "degrade" ? degradeSimples(c) : c.frente);
const contornoDa = (c: Contexto) => (n(c.v.contorno) > 0
  ? { width: n(c.v.contorno), color: c.v.contornoCor === "frente" ? c.frente : c.fundo, align: c.v.contornoOnde ?? "inside", ...(c.v.contornoTraco ? { dashes: String(c.v.contornoTraco).split(",").map(Number), cap: c.v.contornoTraco === "0,2" ? "round" : "butt" } : {}) }
  : null);
export const TIPO_DA_FORMA: Partial<Record<Ferramenta, string>> = { f_rect: "rect", f_elipse: "ellipse", f_triangulo: "triangle", f_poligono: "polygon", f_estrela: "star", f_linha: "line", f_personalizada: "custom" };

export const contornoDoGesto = (f: Ferramenta, g: { de: Ponto; ate: Ponto; caixa: Limites }, v: Valores) =>
  contornoDaForma(TIPO_DA_FORMA[f]!, g.caixa, { cantos: f === "f_rect" ? n(v.cantos) : 0, lados: n(v.lados), miolo: pct(v.miolo), de: g.de, ate: g.ate, espessura: n(v.espessura) });

/** Uma forma nova: camada, caminho ou píxeis. */
export function passosDaForma(f: Ferramenta, g: { de: Ponto; ate: Ponto; caixa: Limites }, c: Contexto): Passo[] {
  const { v } = c;
  const tipo = TIPO_DA_FORMA[f]!;
  const linha = tipo === "line";
  if (linha ? Math.hypot(g.ate[0] - g.de[0], g.ate[1] - g.de[1]) < 2 : g.caixa[2] < 2 || g.caixa[3] < 2) return [];
  const chaveDoNome = CATALOGO[f].nome;
  const fill = enchimento(c);
  const stroke = contornoDa(c);
  // Só se junta a uma forma que já lá esteja.
  const junta = v.operacao && v.operacao !== "nova" && c.activa?.tipo === "forma" ? { addTo: c.activa.id, op: v.operacao } : { name: nome(chaveDoNome) };
  if (tipo === "custom") return [{ id: "shape.presets.place", params: { preset: v.desenho, rect: g.caixa, keepAspect: v.proporcoes, fill, stroke, ...junta } }];
  const cantos = n(v.cantos);
  if (v.fazer === "caminho") return [{ id: "path.set", params: { name: "work", path: { subpaths: [{ closed: true, knots: contornoDoGesto(f, g, v) }] }, ...(c.doc.caminhoDeTrabalho ? { op: "combine" } : {}) } }];
  const params: Record<string, unknown> = linha
    ? { kind: "line", from: g.de, to: g.ate, weight: n(v.espessura), arrowStart: v.setaInicio, arrowEnd: v.setaFim, arrowWidth: n(v.espessura) * 4, arrowLength: n(v.espessura) * 4 }
    : {
        kind: tipo === "rect" && cantos ? "roundedRect" : tipo, rect: g.caixa,
        ...(tipo === "rect" && cantos ? { radii: cantos } : tipo === "triangle" || tipo === "polygon" ? { cornerRadius: cantos } : {}),
        ...(tipo === "polygon" || tipo === "star" ? { sides: v.lados } : {}), ...(tipo === "star" ? { starRatio: pct(v.miolo) } : {}),
      };
  if (v.fazer === "pixeis") {
    // O motor não pinta formas em píxeis: faz-se a forma e passa-se a imagem, no mesmo gesto.
    const nova = [{ id: "shape.create", params: { ...params, fill: c.frente, stroke: null, name: nome(chaveDoNome) } }, { id: "layer.rasterize.layer" }];
    return c.activa?.tipo === "pixeis" ? [...nova, { id: "layer.mergeDown" }] : nova;
  }
  return [{ id: "shape.create", params: { ...params, fill, stroke, ...junta } }];
}

/** O caminho acabado passa a forma, se era para isso. */
export const passosDoCaminhoAcabado = (c: Contexto): Passo[] => (c.v.fazer === "forma" ? [{ id: "path.toShape", params: { name: "work", fill: enchimento(c), stroke: contornoDa(c) } }, { id: "layer.setProps", params: { name: nome("f.fer.forma") } }] : []);
export const passoDoCaminho = (path: Caminho, passo?: string): Passo => ({ id: "path.set", params: { name: "work", path, ...(passo ? { historyName: passo } : {}) } });

/** O tamanho da letra enquanto ninguém o escolhe: à medida da imagem. */
export const letraAutomatica = (doc: { largura: number; altura: number }) => Math.max(12, Math.round(Math.min(doc.largura, doc.altura) / 12));

/** `de`/`ate` do degradê, no sentido em que se arrasta. */
export function passosDoDegrade(g: { de: Ponto; ate: Ponto }, c: Contexto, paragens: Degrade | null): Passo[] {
  if (Math.hypot(g.ate[0] - g.de[0], g.ate[1] - g.de[1]) < 1) return [];
  const { v } = c;
  const cor = (x: string) => (x === "foreground" ? c.frente : x === "background" ? c.fundo : x);
  const stops = paragens ? paragens.stops.map(([t, x]) => [t, cor(x)]) : [[0, c.frente], [1, c.fundo]];
  const target = alvo(c);
  return [...(target === "pixels" ? camadaParaPintar(c, "f.fer.gradiente") : []), { id: "paint.gradient", params: { from: g.de, to: g.ate, stops, transparency: paragens?.transparency.length ? paragens.transparency : [[0, 100], [1, 100]], style: v.estilo, opacity: v.opacidade, reverse: v.inverter, dither: v.tramar, mode: v.modo, target } }];
}
export interface Degrade { name: string; stops: [number, string][]; transparency: [number, number][] }

const pontosDaLetra = (pixeis: number, doc: Documento) => (pixeis * 72) / (doc.ppp || 72);
export function passosDoTexto(f: Ferramenta, g: { ponto: Ponto; caixa?: Limites }, c: Contexto, caminho?: { at: Ponto } | null): Passo[] {
  const { doc, v } = c;
  // Numa caixa pequena, a letra que ninguém escolheu encolhe até o texto caber: o que passa do fundo não se vê.
  const naCaixa = g.caixa && g.caixa[2] > 8 && g.caixa[3] > 8 ? Math.max(6, Math.floor(Math.min(letraAutomatica(doc), g.caixa[2] / 3.6, g.caixa[3] / 2.6))) : letraAutomatica(doc);
  const letra = { font: v.letra, weight: n(v.peso), size: pontosDaLetra(n(v.tamanhoLetra) || naCaixa, doc), align: v.alinhar };
  const vertical = f === "texto_vertical" || f === "texto_mascara_vertical";
  const onde = g.caixa && g.caixa[2] > 8 && g.caixa[3] > 8 ? { box: g.caixa } : { x: Math.round(g.ponto[0]), y: Math.round(g.ponto[1]) };
  const criar = { id: "type.create", params: { ...onde, ...letra, text: nome("f.texto.novo"), color: c.frente, orientation: vertical ? "vertical" : "horizontal" } };
  return caminho && !vertical ? [criar, { id: "type.attachToPath", params: { at: caminho.at } }] : [criar];
}

/** Os cliques que fazem alguma coisa sozinhos. */
export function passosDoClique(f: Ferramenta, p: Ponto, c: Contexto): Passo[] {
  const { v } = c;
  const [x, y] = p;
  const inteiro = { x: Math.floor(x), y: Math.floor(y) };
  switch (f) {
    case "balde":
      return [...(alvo(c) === "pixels" ? camadaParaPintar(c, "f.fer.balde") : []), { id: "paint.bucket", params: { ...inteiro, tolerance: v.tolerancia, contiguous: v.contiguos, antiAlias: v.antiserrilha, sampleAllLayers: v.todas, contents: v.com, ...(v.com === "pattern" ? { pattern: v.padrao } : { color: c.frente }), opacity: v.opacidade, mode: v.modo, target: alvo(c) } }];
    case "borracha_magica":
      return [{ id: "paint.magicEraser", params: { ...inteiro, tolerance: v.tolerancia, contiguous: v.contiguos, antiAlias: v.antiserrilha, sampleAllLayers: v.todas, opacity: v.opacidade } }];
    case "olhos_vermelhos":
      return [{ id: "paint.redEye", params: { ...inteiro, pupilSize: v.pupila, darken: v.escurecer } }];
    case "amostrador":
      return [{ id: "view.colorSamplers.add", params: { x, y, size: n(v.lado) } }];
    case "contagem":
      return [{ id: "count.add", params: { x, y } }];
    case "nota":
      return [{ id: "notes.add", params: { x, y } }];
    default:
      return [];
  }
}

/** Largar a selecção noutro sítio: o remendo e o mover com preenchimento. */
export const passoDoRemendo = (f: Ferramenta, offset: Ponto, c: Contexto): Passo => (f === "remendo"
  ? { id: "paint.patch", params: { offset, mode: c.v.sentido, contentAware: c.v.conteudo, diffusion: c.v.difusao } }
  : { id: "paint.contentAwareMove", params: { offset, mode: c.v.acto, structure: c.v.estrutura, color: c.v.cor } });

export const passosDaArea = (f: Ferramenta, caixa: Limites, c: Contexto): Passo[] => {
  if (caixa[2] < 3 || caixa[3] < 3) return [];
  if (f === "prancheta") return [{ id: "layer.new.artboard", params: { rect: caixa, background: c.v.fundo, ...(c.v.fundo === "custom" ? { color: c.fundo } : {}), takeBackground: true, exactFit: true, name: nome("f.fer.prancheta") } }];
  if (f === "moldura") return [{ id: "layer.new.frame", params: { x: caixa[0], y: caixa[1], width: caixa[2], height: caixa[3], shape: c.v.forma, name: nome("f.fer.moldura") } }];
  return [];
};
