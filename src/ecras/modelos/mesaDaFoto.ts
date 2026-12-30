// A Foto, num motor só do módulo Modelos: abrir, mudar, passar de medida e gravar, sem tocar no que está aberto na Foto.
import { invoke } from "@tauri-apps/api/core";
import { linguaAgora, traduzir } from "../../lingua/lingua";
import { paraErro } from "../../motores/erro";
import type { Camada, Documento, Limites, Passo, Resposta } from "../foto/tipos";
import { passarParaMedida, type Folha } from "./medir";
import type { Mesa } from "./mesa";
import { paraMedir, partesDaFoto } from "./partes";
import type { Aberto, ParteDoModelo } from "./tipos";

const pedir = <T,>(pedido: Record<string, unknown>) => invoke<T>("modelos_pedir", { ferramenta: "foto", pedido }).catch((e) => { throw paraErro(e); });
const visto = (d: Documento): Aberto => ({ largura: d.largura, altura: d.altura, partes: partesDaFoto(d.camadas) });
const estado = async () => (await pedir<Resposta>({ pedido: "estado" })).estado;
const fazer = async (passos: Passo[]) => (passos.length ? (await pedir<Resposta>({ pedido: "fazer", passos })).estado : estado());

const NENHUMA = { transparency: false, pixels: false, position: false, all: false };
/** O motor não dá mais do que isto de cada vez, em cada sentido (PEDACO_MAX em motor-foto). */
const PEDACO = 1024;
const nome = () => traduzir(linguaAgora().lingua, "f.camada.fotografia");
const todas = (v: Camada[]): Camada[] => v.flatMap((c) => [c, ...todas(c.filhas ?? [])]);
const destrancar = (camadas: Camada[]): Passo[] => camadas.filter((c) => c.trancas.tudo || c.trancas.posicao || c.trancas.pixeis).map((c) => ({ id: "layer.setProps", params: { layer: c.id, locks: NENHUMA } }));
/** Põe a camada como estava antes de se destrancar. */
const comoEstavam = (camadas: Camada[]): Passo[] => camadas.filter((c) => c.trancas.tudo || c.trancas.posicao || c.trancas.pixeis)
  .map((c) => ({ id: "layer.setProps", params: { layer: c.id, locks: { transparency: c.trancas.transparencia, pixels: c.trancas.pixeis, position: c.trancas.posicao, all: c.trancas.tudo } } }));

export const mesaDaFoto: Mesa = {
  abrir: async (caminho) => visto((await pedir<Resposta>({ pedido: "abrir", caminho, nomeDaCamada: nome() })).estado),
  async fabricar(folha, passos) {
    await pedir({ pedido: "novo", ...folha, cor: "#ffffff", nome: "Modelo", nomeDoFundo: traduzir(linguaAgora().lingua, "f.camada.fundo") });
    return visto(await fazer(passos));
  },
  estado: async () => visto(await estado()),
  mudarTexto: async (id, text) => visto(await fazer([{ id: "type.edit", params: { layer: id, text } }])),
  async mudarCor(id, cor) {
    const c = todas((await estado()).camadas).find((x) => x.id === id);
    return visto(await fazer([c?.tipo === "forma" ? { id: "shape.edit", params: { layer: id, fill: cor } } : { id: "layer.fill.solidColor.set", params: { layer: id, color: cor } }]));
  },
  /** A imagem nova enche a moldura da antiga, redonda ou recortada que seja, sem esticar: o que sobra fica escondido, e acerta-se depois na Foto. */
  async trocarImagem(id, caminho) {
    const d = await estado();
    const velha = todas(d.camadas).find((c) => c.id === id);
    if (!velha) throw paraErro({ codigo: "sem_camada", detalhe: "" });
    const [x, y, l, a] = velha.visto ?? velha.limites ?? [0, 0, d.largura, d.altura];
    await fazer([...destrancar([velha]), { id: "layer.select", params: { layer: id } }]);
    const com = (await pedir<Resposta>({ pedido: "colocar", caminho, nome: velha.nome })).estado;
    const nova = todas(com.camadas).find((c) => c.id === com.activa);
    if (!nova?.limites) throw paraErro({ codigo: "outro", detalhe: "colocar" });
    const [nx, ny, nl, na] = nova.limites;
    const s = Math.max(l / nl, a / na);
    const matrix = [s, 0, 0, s, x + l / 2 - (nx + nl / 2) * s, y + a / 2 - (ny + na / 2) * s];
    const fim = await fazer([
      { id: "edit.transform", params: { layer: nova.id, matrix } },
      velha.mascara !== null
        ? { id: "select.loadSelection", params: { channel: "layerMask", layer: id } }
        : { id: "select.rect", params: { x: Math.round(x), y: Math.round(y), width: Math.round(l), height: Math.round(a) } },
      { id: "layer.layerMask.revealSelection", params: { layer: nova.id } },
      { id: "layer.delete", params: { layer: id } },
    ]);
    return { ...visto(fim), nova: nova.id };
  },
  async passarPara(partes: ParteDoModelo[], para: Folha) {
    const d = await estado();
    const de = { largura: d.largura, altura: d.altura };
    if (de.largura === para.largura && de.altura === para.altura) return visto(d);
    const antes = visto(d);
    const lugares = passarParaMedida(paraMedir(antes.partes, partes, de), de, para);
    const mexem = new Map(lugares.map((l) => [l.id, l]));
    const deCima = d.camadas.filter((c) => mexem.has(c.id) && c.limites);
    const passos: Passo[] = [{ id: "image.canvasSize", params: { width: para.largura, height: para.altura, anchor: "topLeft" } }, ...destrancar(deCima)];
    for (const c of deCima) {
      const l = mexem.get(c.id)!;
      const [x, y] = (c.visto ?? c.limites) as Limites;
      passos.push({ id: "edit.transform", params: { layer: c.id, matrix: [l.escala, 0, 0, l.escala, l.limites[0] - x * l.escala, l.limites[1] - y * l.escala] } });
    }
    return visto(await fazer([...passos, ...comoEstavam(deCima)]));
  },
  /** O que fica preso tranca-se no trabalho novo: na Foto não se arrasta sem querer, e destranca-se nas camadas. */
  async prender(partes) {
    const ha = new Set(todas((await estado()).camadas).map((c) => c.id));
    return visto(await fazer(partes.filter((p) => !p.muda && ha.has(p.id)).map((p) => ({ id: "layer.setProps", params: { layer: p.id, locks: { ...NENHUMA, position: true } } }))));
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
