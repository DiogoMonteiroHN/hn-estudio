// As ferramentas, o que cada uma tem para regular, e os passos que cada gesto pede ao motor.
import { linguaAgora, traduzir } from "../../lingua/lingua";
import type { Chave } from "../../lingua/textos";
import type { Camada, Documento, Limites, Passo } from "./tipos";
import type { Ponto } from "./geometria";

export type Ferramenta = "mover" | "seleccionar" | "recortar" | "pincel" | "borracha" | "corrigir" | "clonar" | "texto" | "forma" | "conta_gotas";
/** `tecla`: o atalho, igual ao que quem vem de outros editores já tem nos dedos. */
export const FERRAMENTAS: { id: Ferramenta; nome: Chave; tecla: string }[] = [
  { id: "mover", nome: "f.fer.mover", tecla: "v" },
  { id: "seleccionar", nome: "f.fer.seleccionar", tecla: "m" },
  { id: "recortar", nome: "f.fer.recortar", tecla: "c" },
  { id: "corrigir", nome: "f.fer.corrigir", tecla: "j" },
  { id: "clonar", nome: "f.fer.clonar", tecla: "s" },
  { id: "pincel", nome: "f.fer.pincel", tecla: "b" },
  { id: "borracha", nome: "f.fer.borracha", tecla: "e" },
  { id: "conta_gotas", nome: "f.fer.conta_gotas", tecla: "i" },
  { id: "texto", nome: "f.fer.texto", tecla: "t" },
  { id: "forma", nome: "f.fer.forma", tecla: "u" },
];
export const DE_TRACO: Ferramenta[] = ["pincel", "borracha", "corrigir", "clonar"];

export type FormaDaSeleccao = "rectangulo" | "elipse" | "laco" | "varinha";
export type TipoDeForma = "rect" | "roundedRect" | "ellipse" | "line";
export interface Opcoes {
  cor: string;
  tamanho: number;
  /** 0 a 1. */
  dureza: number;
  opacidade: number;
  forma: TipoDeForma;
  seleccao: FormaDaSeleccao;
  tolerancia: number;
  /** Largura/altura do recorte; `null` = livre. */
  proporcao: number | null;
  /** Ao mover: escolher a camada em que se carrega. */
  sozinho: boolean;
}
export const OPCOES: Opcoes = { cor: "#E60F7D", tamanho: 40, dureza: 0.8, opacidade: 1, forma: "rect", seleccao: "rectangulo", tolerancia: 32, proporcao: null, sozinho: true };

const nome = (chave: Chave) => traduzir(linguaAgora().lingua, chave);

/** Pintar só em píxeis: se a camada escolhida for outra coisa, abre-se uma nova por cima, no mesmo gesto. */
function camadaParaPintar(activa: Camada | null, chave: Chave): Passo[] {
  return activa?.tipo === "pixeis" ? [] : [{ id: "layer.new.layer", params: { name: nome(chave) } }];
}

export interface Clonagem {
  /** De onde se copia: o ponto escolhido, antes do primeiro traço; depois, a distância a que ele ficou. */
  origem?: Ponto;
  distancia?: Ponto;
}

export function passosDoTraco(f: Ferramenta, pontos: number[][], op: Opcoes, doc: Documento, activa: Camada | null, clonagem: Clonagem): Passo[] {
  const mascara = doc.alvoMascara && !!activa && activa.mascara !== null;
  if (f === "pincel" || f === "borracha") {
    const base = { points: pontos, size: op.tamanho, hardness: op.dureza, opacity: op.opacidade };
    // Na máscara não há cores: o pincel mostra (branco) e a borracha esconde (preto).
    if (mascara) return [{ id: "paint.stroke", params: { ...base, target: "mask", color: f === "pincel" ? "#ffffff" : "#000000" } }];
    if (f === "borracha") return [{ id: "paint.stroke", params: { ...base, target: "pixels", color: "#000000", erase: true } }];
    return [...camadaParaPintar(activa, "f.camada.pincel"), { id: "paint.stroke", params: { ...base, target: "pixels", color: op.cor } }];
  }
  const novo = camadaParaPintar(activa, "f.camada.retoque");
  const base = { points: pontos, size: op.tamanho, hardness: Math.round(op.dureza * 100), target: "pixels" };
  // Numa camada de retoque quase vazia, o que se corrige está por baixo dela.
  const noFundo = novo.length === 0 && doc.camadas[doc.camadas.length - 1]?.id === activa?.id;
  if (f === "corrigir") return [...novo, { id: "paint.spotHealing", params: { ...base, sampleAllLayers: !noFundo } }];
  const deOnde = clonagem.distancia ? { offset: clonagem.distancia } : { source: clonagem.origem };
  return [...novo, { id: "paint.cloneStamp", params: { ...base, opacity: Math.max(1, Math.round(op.opacidade * 100)), ...deOnde, sampleLayer: "currentAndBelow" } }];
}

export type Modo = "replace" | "add" | "subtract";
export function passoDaSeleccao(op: Opcoes, area: { caixa?: Limites; pontos?: Ponto[]; ponto?: Ponto }, modo: Modo): Passo | null {
  if (op.seleccao === "varinha") return area.ponto ? { id: "select.magicWand", params: { x: Math.floor(area.ponto[0]), y: Math.floor(area.ponto[1]), tolerance: op.tolerancia, sampleAllLayers: true, mode: modo } } : null;
  if (op.seleccao === "laco") return area.pontos && area.pontos.length > 2 ? { id: "select.lasso", params: { points: area.pontos, mode: modo, clipToCanvas: true } } : null;
  if (!area.caixa || area.caixa[2] < 2 || area.caixa[3] < 2) return null;
  const [x, y, width, height] = area.caixa;
  return { id: "select.rect", params: { x, y, width, height, ellipse: op.seleccao === "elipse", mode: modo } };
}

export function passoDaForma(op: Opcoes, de: Ponto, ate: Ponto, caixa: Limites): Passo | null {
  if (op.forma === "line") {
    if (Math.hypot(ate[0] - de[0], ate[1] - de[1]) < 3) return null;
    return { id: "shape.create", params: { kind: "line", from: de, to: ate, weight: Math.max(1, Math.round(op.tamanho / 5)), fill: op.cor, name: nome("f.forma.line") } };
  }
  if (caixa[2] < 3 || caixa[3] < 3) return null;
  const params: Record<string, unknown> = { kind: op.forma, rect: caixa, fill: op.cor, name: nome(`f.forma.${op.forma}`) };
  if (op.forma === "roundedRect") params.radii = Math.round(Math.min(caixa[2], caixa[3]) / 5);
  return { id: "shape.create", params };
}

export const passoDoTexto = ([x, y]: Ponto, op: Opcoes, doc: Documento): Passo => {
  const pixeis = Math.max(12, Math.round(Math.min(doc.largura, doc.altura) / 12));
  const size = (pixeis * 72) / (doc.ppp || 72);
  return { id: "type.create", params: { x: Math.round(x), y: Math.round(y), text: nome("f.texto.novo"), font: "Montserrat", weight: 700, size, color: op.cor } };
};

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

/** Os modos de mistura à escolha, com o nome que o motor lhes dá. */
export const MISTURAS: { id: string; nome: Chave }[] = [
  { id: "Normal", nome: "f.mis.normal" }, { id: "Darken", nome: "f.mis.escurecer" }, { id: "Multiply", nome: "f.mis.multiplicar" }, { id: "Color Burn", nome: "f.mis.queimar" },
  { id: "Lighten", nome: "f.mis.clarear" }, { id: "Screen", nome: "f.mis.ecra" }, { id: "Color Dodge", nome: "f.mis.subexpor" }, { id: "Overlay", nome: "f.mis.sobrepor" },
  { id: "Soft Light", nome: "f.mis.luz_suave" }, { id: "Hard Light", nome: "f.mis.luz_directa" }, { id: "Difference", nome: "f.mis.diferenca" },
  { id: "Hue", nome: "f.mis.matiz" }, { id: "Saturation", nome: "f.mis.saturacao" }, { id: "Color", nome: "f.mis.cor" }, { id: "Luminosity", nome: "f.mis.luminosidade" },
];
