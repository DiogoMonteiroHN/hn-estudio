// O Vetor, num motor só do módulo Modelos: o mesmo que a mesa da Foto, com objectos em vez de camadas e pontos em vez de píxeis.
import { invoke } from "@tauri-apps/api/core";
import { paraErro } from "../../motores/erro";
import type { Limites } from "../foto/tipos";
import { passarParaMedida, type Folha } from "./medir";
import type { Mesa } from "./mesa";
import { paraMedir } from "./partes";
import type { Aberto, ParteDoModelo, ParteVista } from "./tipos";

interface ParteDoVetor extends ParteVista {
  /** Trancado ele próprio, e não a camada em que está. */
  trancado: boolean;
  pai: number | null;
  indice: number;
  /** A imagem que mostra: ela própria, ou a que está dentro da moldura. */
  imagem: number | null;
  limitesDaImagem: Limites | null;
}
interface Partes extends Folha { x: number; y: number; pranchetas: number; camadasPresas: number[]; partes: ParteDoVetor[] }

const pedir = <T,>(pedido: Record<string, unknown>) => invoke<T>("modelos_pedir", { ferramenta: "vetor", pedido }).catch((e) => { throw paraErro(e); });
const fazer = async <T,>(id: string, p: Record<string, unknown> = {}) => (await pedir<{ resultado: T }>({ pedido: "fazer", id, p })).resultado;
/** Aqui ninguém está a ver a tela: a mais pequena, para não se perder tempo a desenhá-la. */
const VISTA = { x: 0, y: 0, zoom: 0.01, largura: 16, altura: 16, densidade: 1 };

async function ver(): Promise<Partes> {
  const v = await pedir<Partes>({ pedido: "partes" });
  // Cada medida é uma folha: com mais do que uma, não se sabe qual é a peça.
  if (v.pranchetas !== 1) throw paraErro({ codigo: "varias_pranchetas", detalhe: String(v.pranchetas) });
  return v;
}
const visto = (v: Partes): Aberto => ({
  largura: v.largura, altura: v.altura,
  partes: v.partes.map(({ id, nome, tipo, limites, dentroDe, preso, texto, naoCabe, cor }) => ({ id, nome, tipo, limites, dentroDe, preso, ...(texto !== undefined && { texto, naoCabe }), ...(cor !== undefined && { cor }) })),
});
const trancar = async (ids: number[], locked: boolean) => { if (ids.length) await fazer("object.setProps", { ids, locked }); };
/** Um objecto trancado, ou numa camada trancada, não se deixa mexer: destranca-se, faz-se, e fica como estava. */
async function comTudoSolto<T>(v: Partes, ids: number[], f: () => Promise<T>): Promise<T> {
  const presos = v.partes.filter((p) => p.trancado && ids.includes(p.id)).map((p) => p.id);
  if (v.camadasPresas.length) await fazer("layer.setProps", { ids: v.camadasPresas, locked: false });
  await trancar(presos, false);
  const r = await f();
  const ha = new Set((await ver()).partes.map((p) => p.id));
  await trancar(presos.filter((id) => ha.has(id)), true);
  if (v.camadasPresas.length) await fazer("layer.setProps", { ids: v.camadasPresas, locked: true });
  return r;
}
/** Os traços e os cantos redondos crescem com o resto: é a mesma forma, maior ou mais pequena. */
const escalar = (id: number, s: number, dx: number, dy: number) => fazer("object.transform", { ids: [id], matrix: [s, 0, 0, s, dx, dy], strokes: true, corners: true });

export const mesaDoVetor: Mesa = {
  async abrir(caminho) {
    await pedir({ pedido: "abrir", caminho, vista: VISTA });
    return visto(await ver());
  },
  // Os modelos do programa são todos da Foto.
  fabricar: () => Promise.reject(paraErro({ codigo: "pedido_invalido", detalhe: "fabricar" })),
  estado: async () => visto(await ver()),
  async mudarTexto(id, text) {
    const v = await ver();
    await comTudoSolto(v, [id], () => fazer("text.setText", { id, text }));
    return visto(await ver());
  },
  async mudarCor(id, color) {
    const v = await ver();
    await comTudoSolto(v, [id], () => fazer("paint.setFill", { ids: [id], color }));
    return visto(await ver());
  },
  /** A imagem nova enche a moldura da antiga sem esticar, e fica no mesmo lugar da pilha. */
  async trocarImagem(id, caminho) {
    const v = await ver();
    const velha = v.partes.find((p) => p.id === id);
    if (!velha?.imagem || !velha.limites) throw paraErro({ codigo: "sem_camada", detalhe: "" });
    const [x, y, l, a] = velha.limites;
    const nova = await comTudoSolto(v, [id], async () => {
      await fazer("select.set", { ids: [velha.imagem] });
      await pedir({ pedido: "colocar", caminho, params: { replace: true } });
      const posta = (await ver()).partes.find((p) => p.pai === velha.pai && p.indice === velha.indice);
      if (!posta?.imagem || !posta.limitesDaImagem) throw paraErro({ codigo: "outro", detalhe: "colocar" });
      const [ix, iy, il, ia] = posta.limitesDaImagem;
      const s = Math.max(l / il, a / ia);
      // As partes contam-se do canto da prancheta; o motor conta do canto do documento.
      await escalar(posta.imagem, s, v.x + x + l / 2 - (v.x + ix + il / 2) * s, v.y + y + a / 2 - (v.y + iy + ia / 2) * s);
      // Já estava numa moldura: é a mesma, com outra imagem dentro.
      if (posta.imagem !== posta.id) return posta.id;
      if (Math.abs(il * s - l) < 0.5 && Math.abs(ia * s - a) < 0.5) return posta.id;
      const moldura = await fazer<{ id: number }>("shape.rectangle", { x: v.x + x, y: v.y + y, width: l, height: a, parent: velha.pai, align: false });
      await fazer("select.set", { ids: [posta.imagem, moldura.id] });
      const grupo = await fazer<{ id: number }>("object.clippingMask.make");
      await fazer("node.move", { id: grupo.id, parent: velha.pai, index: velha.indice });
      await fazer("object.setProps", { ids: [grupo.id], name: velha.nome });
      return grupo.id;
    });
    await fazer("select.none");
    return { ...visto(await ver()), nova };
  },
  async passarPara(partes: ParteDoModelo[], para: Folha) {
    const v = await ver();
    const de = { largura: v.largura, altura: v.altura };
    if (de.largura === para.largura && de.altura === para.altura) return visto(v);
    const lugares = passarParaMedida(paraMedir(v.partes, partes, de), de, para);
    await comTudoSolto(v, lugares.map((l) => l.id), async () => {
      for (const { id, escala, limites } of lugares) {
        const antes = v.partes.find((p) => p.id === id)?.limites;
        if (antes) await escalar(id, escala, v.x + limites[0] - (v.x + antes[0]) * escala, v.y + limites[1] - (v.y + antes[1]) * escala);
      }
      await fazer("artboard.setProps", { index: 0, width: para.largura, height: para.altura });
    });
    return visto(await ver());
  },
  async prender(partes) {
    const ha = new Set((await ver()).partes.map((p) => p.id));
    await trancar(partes.filter((p) => !p.muda && ha.has(p.id)).map((p) => p.id), true);
    return visto(await ver());
  },
  async imagem(lado) {
    const b = await invoke<ArrayBuffer | number[]>("modelos_pixeis", { ferramenta: "vetor", pedido: { pedido: "miniatura", lado } }).catch((e) => { throw paraErro(e); });
    const r = b instanceof ArrayBuffer ? b : new Uint8Array(b).buffer;
    const d = new DataView(r);
    return { largura: d.getUint32(0, true), altura: d.getUint32(4, true), pixeis: new Uint8ClampedArray(r, 8) };
  },
  /** Um píxel por ponto: um story sai com 1080 × 1920. */
  exportar: async (caminho, sobrepor) => void (await pedir({ pedido: "exportar", caminho, opcoes: { ppi: 72 }, sobrepor: sobrepor ? [caminho] : [] })),
};
