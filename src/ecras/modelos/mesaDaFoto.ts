// A Foto, num motor só do módulo Modelos: abrir, mudar, passar de medida e gravar, sem tocar no que está aberto na Foto.
import { invoke } from "@tauri-apps/api/core";
import { linguaAgora, traduzir } from "../../lingua/lingua";
import { paraErro } from "../../motores/erro";
import type { Camada, Documento, Passo, Resposta } from "../foto/tipos";
import { passarParaMedida, type Folha, type Parte } from "./medir";
import type { Mesa } from "./mesa";
import { baseDe, encheAFolha, paraMedir, paraMedirEscondida, partesDaFoto, sitioDe, TIPO, vistoDe } from "./partes";
import type { Aberto, ParteDoModelo } from "./tipos";

const pedir = <T,>(pedido: Record<string, unknown>) => invoke<T>("modelos_pedir", { ferramenta: "foto", pedido }).catch((e) => { throw paraErro(e); });
const visto = (d: Documento): Aberto => ({ largura: d.largura, altura: d.altura, partes: partesDaFoto(d.camadas), letras });
/** As que faltam ao que está aberto: o motor só o diz ao abrir. */
let letras: string[] = [];
const estado = async () => (await pedir<Resposta>({ pedido: "estado" })).estado;
const fazer = async (passos: Passo[]) => (passos.length ? (await pedir<Resposta>({ pedido: "fazer", passos })).estado : estado());

const NENHUMA = { transparency: false, pixels: false, position: false, all: false };
/** O motor não dá mais do que isto de cada vez, em cada sentido (PEDACO_MAX em motor-foto). */
const PEDACO = 1024;
const nome = () => traduzir(linguaAgora().lingua, "f.camada.fotografia");
const todas = (v: Camada[]): Camada[] => v.flatMap((c) => [c, ...todas(c.filhas ?? [])]);
const asDe = (c: Camada) => ({ transparency: c.trancas.transparencia, pixels: c.trancas.pixeis, position: c.trancas.posicao, all: c.trancas.tudo });
const NADA_PRESO = (c: Camada) => !(c.trancas.tudo || c.trancas.posicao || c.trancas.pixeis);
/**
 * O motor recusa mexer numa camada se ela, um grupo em que está ou o que tem dentro estiver trancado; e uma máscara solta fica
 * para trás. Solta-se tudo, faz-se, e fica como estava. `depois(de, para)`: a camada `de` deu lugar à `para`, que fica como ela.
 */
function soltar(d: Documento): { antes: Passo[]; depois: (de?: number, para?: number) => Passo[] } {
  const camadas = todas(d.camadas);
  const presas = camadas.filter((c) => !NADA_PRESO(c));
  const mascaras = camadas.flatMap((c) => [
    ...(c.mascara !== null && c.mascaraPresa === false ? [{ id: "layer.layerMask.linked", layer: c.id }] : []),
    ...(c.mascaraVectorial?.presa === false ? [{ id: "layer.vectorMask.linked", layer: c.id }] : []),
  ]);
  const mascarasPresas = (linked: boolean, qual = (x: number) => x): Passo[] => mascaras.map(({ id, layer }) => ({ id, params: { layer: qual(layer), linked } }));
  return {
    antes: [...presas.map((c) => ({ id: "layer.setProps", params: { layer: c.id, locks: NENHUMA } })), ...mascarasPresas(true)],
    depois: (de, para) => {
      const qual = (x: number) => (x === de && para !== undefined ? para : x);
      return [...mascarasPresas(false, qual), ...presas.map((c) => ({ id: "layer.setProps", params: { layer: qual(c.id), locks: asDe(c) } }))];
    },
  };
}
const comTudoSolto = (d: Documento, passos: Passo[]): Passo[] => { const { antes, depois } = soltar(d); return [...antes, ...passos, ...depois()]; };
/** A lista de camadas em que esta está, e o lugar dela. */
function onde(camadas: Camada[], id: number): { irmas: Camada[]; i: number } | null {
  const i = camadas.findIndex((c) => c.id === id);
  if (i >= 0) return { irmas: camadas, i };
  for (const c of camadas) { const r = c.filhas && onde(c.filhas, id); if (r) return r; }
  return null;
}

export const mesaDaFoto: Mesa = {
  async abrir(caminho) {
    const { estado: d, resultado } = await pedir<Resposta<{ avisos?: { codigo: string; fonte?: string; detalhe: string }[] } | null>>({ pedido: "abrir", caminho, nomeDaCamada: nome() });
    letras = [...new Set((resultado?.avisos ?? []).flatMap((a) => (a.codigo === "fonte_em_falta" ? [a.fonte ?? a.detalhe] : [])))];
    // Com uma selecção esquecida, mexer numa camada só mexia no bocado seleccionado.
    return visto(d.seleccao ? await fazer([{ id: "select.deselect", params: {} }]) : d);
  },
  async fabricar(folha, passos) {
    letras = [];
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
   * A imagem nova enche a moldura da antiga sem esticar, e fica com o que ela tinha: filtros, máscaras, recorte, efeitos, opacidade e
   * mistura. O que sobra fica escondido, e acerta-se depois na Foto. Com uma máscara que não esconde o que está à volta, a imagem
   * cabe dentro da moldura em vez de a encher: o que sobrasse tapava o resto da arte.
   */
  async trocarImagem(id, caminho, lugar) {
    const d = await estado();
    const sitio = onde(d.camadas, id);
    if (!sitio) throw paraErro({ codigo: "sem_camada", detalhe: "" });
    const velha = sitio.irmas[sitio.i];
    if (velha.inclinada) throw paraErro({ codigo: "imagem_inclinada", detalhe: velha.nome });
    const agora = vistoDe(sitio.irmas, sitio.i) ?? [0, 0, d.largura, d.altura];
    // A moldura não se adivinha pelo que se vê, que muda com cada imagem. Se na Foto se mexeu nela, vale o que lá ficou.
    const naoMexida = lugar?.ficou.every((v, i) => Math.abs(v - agora[i]) <= 1);
    // Um fundo sem moldura enche a folha: o que a antiga tinha para fora dela não é tamanho a que a nova tenha de chegar.
    const fundo = velha.mascara === null && !velha.mascaraVectorial && !velha.recortada && encheAFolha(agora, d);
    const moldura = fundo ? [0, 0, d.largura, d.altura] as const : lugar && naoMexida ? lugar.moldura : agora;
    const [x, y, l, a] = moldura;
    // Solta-se só para pôr a nova; as trancas voltam no fim, quando a antiga já saiu.
    const { antes, depois } = soltar(d);
    await fazer([...antes, { id: "layer.select", params: { layer: id } }]);
    const com = (await pedir<Resposta>({ pedido: "colocar", caminho, nome: velha.nome })).estado;
    const nova = todas(com.camadas).find((c) => c.id === com.activa);
    if (!nova?.limites) throw paraErro({ codigo: "outro", detalhe: "colocar" });
    const [nx, ny, nl, na] = nova.limites;
    const temMascara = velha.mascara !== null;
    const naFolha = x < d.largura && y < d.altura && x + l > 0 && y + a > 0; // fora dela não há o que seleccionar
    // Sem nada que esconda o que sobra, a imagem cabe. Um fundo enche sempre: o que sobra dele fica fora da folha.
    const aSolta = !velha.mascaraVectorial && !velha.recortada && (temMascara ? !velha.visto : !naFolha) && !encheAFolha([x, y, l, a], d);
    const s = (aSolta ? Math.min : Math.max)(l / nl, a / na);
    const matrix = [s, 0, 0, s, x + l / 2 - (nx + nl / 2) * s, y + a / 2 - (ny + na / 2) * s];
    const de = { layer: id, to: nova.id };
    const fim = await fazer([
      { id: "edit.transform", params: { layers: [nova.id], matrix } },
      ...(velha.filtros?.length ? [{ id: "layer.smartFilter.transfer", params: { from: id, to: nova.id, copy: true } }] : []),
      ...(temMascara ? [{ id: "layer.layerMask.moveTo", params: de }] : []),
      ...(velha.mascaraVectorial ? [{ id: "layer.vectorMask.moveTo", params: de }] : []),
      ...(temMascara || velha.mascaraVectorial || velha.recortada || !naFolha || fundo ? [] : [
        { id: "select.rect", params: { x: Math.round(x), y: Math.round(y), width: Math.round(l), height: Math.round(a) } },
        { id: "layer.layerMask.revealSelection", params: { layer: nova.id } },
      ]),
      ...(velha.efeitos?.lista.length ? [{ id: "layer.layerStyle.copyLayerStyle", params: { layer: id } }, { id: "layer.layerStyle.pasteLayerStyle", params: { layer: nova.id } }] : []),
      { id: "layer.setProps", params: { layer: nova.id, opacity: velha.opacidade, blend: velha.mistura, fill: velha.enchimento, clipped: velha.recortada } },
      { id: "layer.delete", params: { layer: id } },
      ...depois(id, nova.id),
    ]);
    const novo = onde(fim.camadas, nova.id);
    const ficou = (novo && vistoDe(novo.irmas, novo.i)) ?? [x, y, l, a];
    return { ...visto(fim), nova: nova.id, lugar: { moldura: [x, y, l, a], ficou } };
  },
  async mostrar(id) {
    // Esconde-a ela própria, um grupo em que está, ou a forma que a recorta.
    const caminho = (v: Camada[]): Camada[] | null => {
      for (const [i, c] of v.entries()) {
        const abaixo = c.id === id ? [] : c.filhas && caminho(c.filhas);
        if (abaixo) return [c, ...[baseDe(v, i)].flatMap((b) => b ?? []), ...abaixo];
      }
      return null;
    };
    const ate = caminho((await estado()).camadas);
    if (!ate) return null;
    const escondidas = ate.filter((c) => !c.visivel).map((c) => c.id);
    const por = async (ids: number[], visible: boolean) => (!ids.length ? estado() : fazer(ids.map((layer) => ({ id: "layer.setProps", params: { layer, visible } }))));
    await por(escondidas, true);
    return async (agora) => visto(await por(escondidas.map((x) => (x === id ? agora : x)), false));
  },
  async passarPara(partes: ParteDoModelo[], para: Folha, modelo?: Folha) {
    const d = await estado();
    const de = { largura: d.largura, altura: d.altura };
    if (de.largura === para.largura && de.altura === para.altura) return visto(d);
    const vistas = paraMedir(visto(d).partes, partes, de);
    // O que não é parte também anda: uma camada escondida, ou um ajuste só num bocado da folha. Não conta para o sítio das outras.
    const ha = new Set(vistas.map((v) => v.id));
    const resto = d.camadas.flatMap((c, i): Parte[] => {
      const limites = sitioDe(c);
      if (ha.has(c.id) || !limites || baseDe(d.camadas, i)) return [];
      return [paraMedirEscondida({ id: c.id, nome: c.nome, tipo: TIPO[c.tipo] ?? "outra", preso: c.trancas.tudo || c.trancas.posicao, limites }, partes, de)];
    });
    const lugares = new Map([...passarParaMedida([...vistas, ...resto], de, para, modelo).filter((l) => !ha.has(l.id)), ...passarParaMedida(vistas, de, para, modelo)].map((l) => [l.id, l]));
    const passos = d.camadas.flatMap((c, i): Passo[] => {
      // O que está recortado anda com a forma que o recorta, com a mesma conta.
      const guia = baseDe(d.camadas, i) ?? c;
      const [l, limites] = [lugares.get(guia.id), sitioDe(guia)];
      if (!l || !limites || !sitioDe(c)) return [];
      return [{ id: "edit.transform", params: { layers: [c.id], matrix: [l.escala, 0, 0, l.escala, l.limites[0] - limites[0] * l.escala, l.limites[1] - limites[1] * l.escala] } }];
    });
    // A folha muda no fim: antes, cortava a camada Fundo de um PSD, e a fotografia chegava lá sem um bocado.
    return visto(await fazer(comTudoSolto(d, [...passos, { id: "image.canvasSize", params: { width: para.largura, height: para.altura, anchor: "topLeft" } }])));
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
