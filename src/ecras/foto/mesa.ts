// A mesa de trabalho da Foto: a ferramenta na mão, o que cada uma tem regulado, as duas cores, a vista (réguas, guias, grelha,
// encaixe) e o que está a meio e espera por um «Aplicar»: recortar, endireitar em perspectiva e transformar.
// Vive fora dos componentes, como o trabalho: a barra, a tela, as opções e os atalhos mexem todos na mesma.
import { useSyncExternalStore } from "react";
import { CATALOGO, deBase, type Ferramenta, type Valor, type Valores } from "./catalogo";
import { molduraDoRecorte } from "./medidas";
import { encontrar, girar, malhaDe, quadroDe, type ModoDeTransformar, type Ponto, type Quadro, type Recorte } from "./geometria";
import type { Contexto, Dinamica } from "./passos";
import type { Documento, Limites, Passo } from "./tipos";
import { emCurso, esperarPrevia, fazer, fotoAgora, largarPrevia, novoGesto, previa } from "./trabalho";

export interface Transformacao {
  /** A caixa de partida e o que se transforma: a camada (ou a selecção dela), só o contorno da selecção, ou o caminho. */
  caixa: Limites;
  que: "camada" | "seleccao" | "caminho";
  quadro: Quadro;
  /** Deformar por uma malha de 4 por 4 pontos, em vez do quadro. */
  malha: Ponto[] | null;
  modo: ModoDeTransformar;
  chave: string;
  mexeu: boolean;
}
export interface Mesa {
  ferramenta: Ferramenta;
  /** A última usada em cada grupo: é a que a barra mostra. */
  ultimas: Partial<Record<string, Ferramenta>>;
  valores: Partial<Record<Ferramenta, Valores>>;
  dinamica: Partial<Record<Ferramenta, Dinamica>>;
  frente: string;
  fundo: string;
  angulo: number;
  reguas: boolean;
  guias: boolean;
  grelha: boolean;
  passoDaGrelha: number;
  encaixe: boolean;
  recorte: Recorte | null;
  endireitar: boolean;
  perspectiva: Quadro | null;
  transformar: Transformacao | null;
  /** O texto provisório que vai passar a selecção. */
  textoParaSeleccao: number | null;
  /** A janela aberta por um menu: o que está regulado, e como estava o trabalho quando se abriu. */
  accao: AccaoAberta | null;
  /** Já se copiou alguma coisa daqui. */
  copiado: boolean;
}
export interface AccaoAberta { id: string; valores: Record<string, unknown>; antes: Documento; chave: string; previa: boolean; /** O filtro inteligente que se está a regular, em vez de um novo. */ filtro?: { layer: number; index: number } }
const VAZIA: Mesa = {
  ferramenta: "mover", ultimas: {}, valores: {}, dinamica: {}, frente: "#E60F7D", fundo: "#FFFFFF", angulo: 0,
  reguas: false, guias: true, grelha: false, passoDaGrelha: 54, encaixe: true, recorte: null, endireitar: false, perspectiva: null, transformar: null, textoParaSeleccao: null, accao: null, copiado: false,
};
let m: Mesa = VAZIA;
const ouvintes = new Set<() => void>();
export function mudarMesa(x: Partial<Mesa>) {
  m = { ...m, ...x };
  ouvintes.forEach((f) => f());
}
export const mesaAgora = () => m;
export const useMesa = () => useSyncExternalStore((f) => (ouvintes.add(f), () => void ouvintes.delete(f)), mesaAgora);
/** Outro trabalho: fica o que a pessoa regulou, sai o que estava a meio. */
export const arrumarMesa = () => mudarMesa({ recorte: null, perspectiva: null, transformar: null, textoParaSeleccao: null, accao: null, endireitar: false, angulo: 0, ...(m.recorte || m.perspectiva ? { ferramenta: "mover" as const } : {}) });

export const valoresDe = (f: Ferramenta): Valores => ({ ...deBase(f), ...m.valores[f] });
export const mudarValor = (k: string, v: Valor, f: Ferramenta = m.ferramenta) => mudarMesa({ valores: { ...m.valores, [f]: { ...m.valores[f], [k]: v } } });
export const trocarCores = () => mudarMesa({ frente: m.fundo, fundo: m.frente });

export const proporcaoDe = (v: unknown): number | null => {
  const [l, a] = String(v ?? "").split(":").map(Number);
  return l && a ? l / a : null;
};

/** A proporção como a lista a escreve («9:16»); a que não está na lista vai em milésimos. */
export function escreverProporcao(p: number): string {
  const o = CATALOGO.recortar.opcoes.find((x) => x.k === "proporcao");
  const daLista = o?.t === "lista" ? o.itens.find(([id]) => Math.abs((proporcaoDe(id) ?? 0) - p) < 0.002)?.[0] : null;
  return daLista ?? `${Math.round(p * 1000)}:1000`;
}

export function escolherFerramenta(f: Ferramenta, proporcao?: string) {
  if (m.transformar || (m.textoParaSeleccao !== null && f !== m.ferramenta)) void aplicar();
  if (proporcao !== undefined) mudarValor("proporcao", proporcao, f);
  const doc = fotoAgora().doc;
  mudarMesa({
    ferramenta: f, ultimas: { ...m.ultimas, [CATALOGO[f].grupo]: f }, perspectiva: null, endireitar: false,
    recorte: f === "recortar" && doc ? { caixa: molduraDoRecorte(doc.largura, doc.altura, proporcaoDe(valoresDe(f).proporcao)), angulo: 0 } : null,
  });
}

export function contexto(doc: Documento, m2: { alt?: boolean; zoom?: number; clonagem?: Contexto["clonagem"] } = {}): Contexto {
  return {
    doc, activa: encontrar(doc.camadas, doc.activa), v: valoresDe(m.ferramenta), frente: m.frente, fundo: m.fundo, dinamica: m.dinamica[m.ferramenta] ?? {},
    alt: m2.alt ?? false, zoom: m2.zoom ?? 1, angulo: m.angulo, clonagem: m2.clonagem ?? {},
  };
}

// ── O que espera por «Aplicar» ──
export function passoDaTransformacao(x: Transformacao): Passo {
  const [l, t, w, h] = x.caixa;
  const rect = [l, t, l + w, t + h];
  if (x.malha) return { id: "edit.transform.warp", params: { rect, style: "custom", mesh: { us: [0, 1], vs: [0, 1], points: x.malha } } };
  if (x.que === "seleccao") return { id: "select.transformSelection", params: { rect, quad: x.quadro } };
  if (x.que === "caminho") return { id: "path.transform", params: { name: "work", rect, quad: x.quadro } };
  return { id: "edit.transform", params: { rect, quad: x.quadro } };
}
export function transformar(caixa: Limites, que: Transformacao["que"], modo: ModoDeTransformar = "livre", malha = false) {
  if (caixa[2] < 1 || caixa[3] < 1) return;
  mudarMesa({ transformar: { caixa, que, quadro: quadroDe(caixa), malha: malha ? malhaDe(caixa) : null, modo, chave: novoGesto("transformar"), mexeu: false } });
}
export function mudarTransformacao(x: Partial<Transformacao>) {
  if (!m.transformar) return;
  const novo = { ...m.transformar, ...x, mexeu: true };
  mudarMesa({ transformar: novo });
  void previa(novo.chave, [passoDaTransformacao(novo)]);
}
export const haPorAplicar = () => m.recorte !== null || m.perspectiva !== null || m.transformar !== null || m.textoParaSeleccao !== null;

export async function aplicar() {
  const { recorte, perspectiva, transformar: x, textoParaSeleccao: layer } = m;
  if (x) {
    mudarMesa({ transformar: null });
    await esperarPrevia();
  } else if (recorte) {
    const v = valoresDe("recortar");
    const [x0, y0, width, height] = recorte.caixa;
    mudarMesa({ recorte: null, endireitar: false, ferramenta: "mover" });
    const r = await fazer({ id: "image.crop", params: { x: x0, y: y0, width, height, angle: recorte.angulo, deleteCroppedPixels: v.apagar, contentAware: v.preencher } });
    // Recusado, a moldura volta como estava: a mensagem diz o que falta e tenta-se outra vez.
    if (!r && fotoAgora().fase === "aberto") mudarMesa({ recorte, ferramenta: "recortar" });
  } else if (perspectiva) {
    mudarMesa({ perspectiva: null, ferramenta: "mover" });
    const r = await fazer({ id: "image.perspectiveCrop", params: { corners: perspectiva } });
    if (!r && fotoAgora().fase === "aberto") mudarMesa({ perspectiva, ferramenta: "recortar_perspectiva" });
  } else if (layer !== null) {
    mudarMesa({ textoParaSeleccao: null });
    if (emCurso()) await esperarPrevia();
    await fazer({ id: "type.createSelection", params: { layer, removeLayer: true, operation: "new" } });
  }
}
export async function cancelar() {
  const { transformar: x, textoParaSeleccao: layer } = m;
  if (layer !== null) {
    mudarMesa({ textoParaSeleccao: null });
    return void (await fazer({ id: "layer.delete", params: { layer } }));
  }
  mudarMesa({ transformar: null, recorte: null, perspectiva: null, endireitar: false, ...(x ? {} : { ferramenta: "mover" as const }) });
  if (x?.mexeu) await largarPrevia(x.chave);
}
/** O quadro é o das camadas que estavam escolhidas: se passam a ser outras, a transformação fica como está e acaba ali. */
export const mudouOAlvo = () => void (m.transformar && mudarMesa({ transformar: null }));

/** A caixa do recorte, desenhada: os quatro cantos já rodados. */
export const cantosDoRecorte = (r: Recorte): Quadro => {
  const [x, y, l, a] = r.caixa;
  return quadroDe(r.caixa).map((p) => girar(p, [x + l / 2, y + a / 2], r.angulo)) as Quadro;
};
