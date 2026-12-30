// A Foto, num motor só do módulo Modelos: abrir, mudar, passar de medida e gravar, sem tocar no que está aberto na Foto.
import { invoke } from "@tauri-apps/api/core";
import { linguaAgora, traduzir } from "../../lingua/lingua";
import { paraErro } from "../../motores/erro";
import type { Camada, Documento, Passo, Resposta } from "../foto/tipos";
import { passarParaMedida, type Folha, type Parte } from "./medir";
import type { Mesa } from "./mesa";
import { baseDe, encheAFolha, paraMedir, partesDaFoto, vistoDe } from "./partes";
import type { Aberto, ParteDoModelo } from "./tipos";

const pedir = <T,>(pedido: Record<string, unknown>) => invoke<T>("modelos_pedir", { ferramenta: "foto", pedido }).catch((e) => { throw paraErro(e); });
const visto = (d: Documento): Aberto => ({ largura: d.largura, altura: d.altura, partes: partesDaFoto(d.camadas) });
const estado = async () => (await pedir<Resposta>({ pedido: "estado" })).estado;
const fazer = async (passos: Passo[]) => (passos.length ? (await pedir<Resposta>({ pedido: "fazer", passos })).estado : estado());

/**
 * Fecha a camada e o corte dela num objecto inteligente, que é outra camada. `null` se ele não ficar do tamanho do corte, como num PNG
 * com transparência: a moldura encolhia para a troca seguinte, e fica antes o corte à vista.
 */
async function guardarOCorte(id: number): Promise<number | null> {
  const corte = todas((await estado()).camadas).find((c) => c.id === id)?.visto;
  if (!corte?.[2] || !corte[3]) return null;
  let d: Documento;
  try {
    d = await fazer([{ id: "layer.select", params: { layer: id } }, { id: "layer.smartObjects.convertToSmartObject", params: {} }]);
  } catch {
    return null; // nada para se ver dentro do corte
  }
  const feito = todas(d.camadas).find((c) => c.id === d.activa);
  if (feito?.limites && corte.every((v, i) => Math.abs(v - (feito.limites as number[])[i]) <= 1)) return feito.id;
  await pedir({ pedido: "desfazer" });
  return null;
}

const NENHUMA = { transparency: false, pixels: false, position: false, all: false };
/** O motor não dá mais do que isto de cada vez, em cada sentido (PEDACO_MAX em motor-foto). */
const PEDACO = 1024;
const nome = () => traduzir(linguaAgora().lingua, "f.camada.fotografia");
const todas = (v: Camada[]): Camada[] => v.flatMap((c) => [c, ...todas(c.filhas ?? [])]);
const asDe = (c: Camada) => ({ transparency: c.trancas.transparencia, pixels: c.trancas.pixeis, position: c.trancas.posicao, all: c.trancas.tudo });
const NADA_PRESO = (c: Camada) => !(c.trancas.tudo || c.trancas.posicao || c.trancas.pixeis);
/**
 * O motor recusa mexer numa camada se ela, um grupo em que está ou o que tem dentro estiver trancado; e uma máscara solta fica
 * para trás. Solta-se tudo, faz-se, e fica como estava. `menos`: a camada que se apagou pelo meio.
 */
function soltar(d: Documento, menos?: number): { antes: Passo[]; depois: Passo[] } {
  const camadas = todas(d.camadas);
  const presas = camadas.filter((c) => !NADA_PRESO(c));
  const mascaras = camadas.flatMap((c) => [
    ...(c.mascara !== null && c.mascaraPresa === false ? [{ id: "layer.layerMask.linked", layer: c.id }] : []),
    ...(c.mascaraVectorial?.presa === false ? [{ id: "layer.vectorMask.linked", layer: c.id }] : []),
  ]);
  const mascarasPresas = (linked: boolean, v = mascaras): Passo[] => v.map(({ id, layer }) => ({ id, params: { layer, linked } }));
  return {
    antes: [...presas.map((c) => ({ id: "layer.setProps", params: { layer: c.id, locks: NENHUMA } })), ...mascarasPresas(true)],
    depois: [...mascarasPresas(false, mascaras.filter((m) => m.layer !== menos)), ...presas.filter((c) => c.id !== menos).map((c) => ({ id: "layer.setProps", params: { layer: c.id, locks: asDe(c) } }))],
  };
}
const comTudoSolto = (d: Documento, passos: Passo[]): Passo[] => { const { antes, depois } = soltar(d); return [...antes, ...passos, ...depois]; };
/** A lista de camadas em que esta está, e o lugar dela. */
function onde(camadas: Camada[], id: number): { irmas: Camada[]; i: number } | null {
  const i = camadas.findIndex((c) => c.id === id);
  if (i >= 0) return { irmas: camadas, i };
  for (const c of camadas) { const r = c.filhas && onde(c.filhas, id); if (r) return r; }
  return null;
}

export const mesaDaFoto: Mesa = {
  abrir: async (caminho) => visto((await pedir<Resposta>({ pedido: "abrir", caminho, nomeDaCamada: nome() })).estado),
  async fabricar(folha, passos) {
    await pedir({ pedido: "novo", ...folha, cor: "#ffffff", nome: "Modelo", nomeDoFundo: traduzir(linguaAgora().lingua, "f.camada.fundo") });
    return visto(await fazer(passos));
  },
  estado: async () => visto(await estado()),
  mudarTexto: async (id, text) => visto(await fazer(comTudoSolto(await estado(), [{ id: "type.edit", params: { layer: id, text } }]))),
  async mudarCor(id, cor) {
    const d = await estado();
    const c = todas(d.camadas).find((x) => x.id === id);
    return visto(await fazer(comTudoSolto(d, [c?.tipo === "forma" ? { id: "shape.edit", params: { layer: id, fill: cor } } : { id: "layer.fill.solidColor.set", params: { layer: id, color: cor } }])));
  },
  /**
   * A imagem nova enche a moldura da antiga sem esticar, e fica com o que ela tinha: máscaras, recorte, efeitos, opacidade e
   * mistura. O que sobra fica escondido, e acerta-se depois na Foto.
   */
  async trocarImagem(id, caminho) {
    const d = await estado();
    const sitio = onde(d.camadas, id);
    if (!sitio) throw paraErro({ codigo: "sem_camada", detalhe: "" });
    const velha = sitio.irmas[sitio.i];
    const [x, y, l, a] = vistoDe(sitio.irmas, sitio.i) ?? [0, 0, d.largura, d.altura];
    // Solta-se só para pôr a nova; as trancas voltam no fim, quando a antiga já saiu.
    const { antes, depois } = soltar(d, id);
    await fazer([...antes, { id: "layer.select", params: { layer: id } }]);
    const com = (await pedir<Resposta>({ pedido: "colocar", caminho, nome: velha.nome })).estado;
    const nova = todas(com.camadas).find((c) => c.id === com.activa);
    if (!nova?.limites) throw paraErro({ codigo: "outro", detalhe: "colocar" });
    const [nx, ny, nl, na] = nova.limites;
    const s = Math.max(l / nl, a / na);
    const matrix = [s, 0, 0, s, x + l / 2 - (nx + nl / 2) * s, y + a / 2 - (ny + na / 2) * s];
    const esconde = !!velha.visto || velha.recortada;
    await fazer([
      { id: "edit.transform", params: { layers: [nova.id], matrix } },
      ...(esconde ? [] : [
        { id: "select.rect", params: { x: Math.round(x), y: Math.round(y), width: Math.round(l), height: Math.round(a) } },
        { id: "layer.layerMask.revealSelection", params: { layer: nova.id } },
      ]),
    ]);
    // A máscara antiga não esconde o que está à volta: o corte vai para dentro de um objecto inteligente, onde a imagem continua
    // inteira, e a máscara fica por cima com os acertos dela.
    const dentro = !esconde && velha.mascara !== null ? await guardarOCorte(nova.id) : null;
    const levaMascara = velha.mascara !== null && (esconde || dentro !== null);
    const fica = dentro ?? nova.id;
    const de = { layer: id, to: fica };
    const fim = await fazer([
      ...(levaMascara ? [{ id: "layer.layerMask.moveTo", params: de }] : []),
      ...(velha.mascaraVectorial ? [{ id: "layer.vectorMask.moveTo", params: de }] : []),
      ...(velha.efeitos?.lista.length ? [{ id: "layer.layerStyle.copyLayerStyle", params: { layer: id } }, { id: "layer.layerStyle.pasteLayerStyle", params: { layer: fica } }] : []),
      { id: "layer.setProps", params: { layer: fica, name: velha.nome, opacity: velha.opacidade, blend: velha.mistura, fill: velha.enchimento, clipped: velha.recortada } },
      { id: "layer.delete", params: { layer: id } },
      ...depois,
    ]);
    return { ...visto(fim), nova: fica };
  },
  async passarPara(partes: ParteDoModelo[], para: Folha) {
    const d = await estado();
    const de = { largura: d.largura, altura: d.altura };
    if (de.largura === para.largura && de.altura === para.altura) return visto(d);
    const vistas = paraMedir(visto(d).partes, partes, de);
    // O que não é parte também anda: uma camada escondida, ou um ajuste só num bocado da folha. Não conta para o sítio das outras.
    const ha = new Set(vistas.map((v) => v.id));
    const resto = d.camadas.flatMap((c, i): Parte[] => {
      const limites = c.visto ?? c.limites;
      if (ha.has(c.id) || !limites || baseDe(d.camadas, i)) return [];
      return [{ id: c.id, limites, papel: encheAFolha(limites, de) ? "fundo" : c.tipo === "texto" ? "texto" : "preso" }];
    });
    const lugares = new Map([...passarParaMedida([...vistas, ...resto], de, para).filter((l) => !ha.has(l.id)), ...passarParaMedida(vistas, de, para)].map((l) => [l.id, l]));
    const passos = d.camadas.flatMap((c, i): Passo[] => {
      // O que está recortado anda com a forma que o recorta, com a mesma conta.
      const guia = baseDe(d.camadas, i) ?? c;
      const [l, limites] = [lugares.get(guia.id), guia.visto ?? guia.limites];
      if (!l || !limites || !(c.visto ?? c.limites)) return [];
      return [{ id: "edit.transform", params: { layers: [c.id], matrix: [l.escala, 0, 0, l.escala, l.limites[0] - limites[0] * l.escala, l.limites[1] - limites[1] * l.escala] } }];
    });
    return visto(await fazer([{ id: "image.canvasSize", params: { width: para.largura, height: para.altura, anchor: "topLeft" } }, ...comTudoSolto(d, passos)]));
  },
  /** O que fica preso tranca-se no trabalho novo: na Foto não se arrasta sem querer, e destranca-se nas camadas. */
  async prender(partes) {
    const presas = new Set(partes.filter((p) => !p.muda).map((p) => p.id));
    return visto(await fazer(todas((await estado()).camadas).filter((c) => presas.has(c.id)).map((c) => ({ id: "layer.setProps", params: { layer: c.id, locks: { ...asDe(c), position: true } } }))));
  },
  async imagem(lado) {
    const { largura, altura } = await estado();
    const maior = Math.max(largura, altura);
    const f = Math.max(1, Math.round(maior / lado), Math.ceil(maior / PEDACO));
    const b = await invoke<ArrayBuffer | number[]>("modelos_pixeis", { ferramenta: "foto", pedido: { pedido: "tela", x: 0, y: 0, l: largura, a: altura, f } }).catch((e) => { throw paraErro(e); });
    const r = b instanceof ArrayBuffer ? b : new Uint8Array(b).buffer;
    const v = new DataView(r);
    return { largura: v.getUint32(0, true), altura: v.getUint32(4, true), pixeis: new Uint8ClampedArray(r, 8) };
  },
  exportar: async (caminho, sobrepor) => void (await pedir({ pedido: "exportar", caminho, qualidade: 92, sobrepor })),
};
