// O Vetor, num motor só do módulo Modelos: o mesmo que a mesa da Foto, com objectos em vez de camadas e pontos em vez de píxeis.
import { invoke } from "@tauri-apps/api/core";
import { paraErro } from "../../motores/erro";
import type { Limites } from "../foto/tipos";
import { passarParaMedida, type Folha, type Parte } from "./medir";
import type { Mesa } from "./mesa";
import { encheAFolha, paraMedir, paraMedirEscondida } from "./partes";
import type { Aberto, ParteDoModelo, ParteVista, TipoDeParte } from "./tipos";

interface ParteDoVetor extends ParteVista {
  /** Trancado ele próprio, e não a camada em que está. */
  trancado: boolean;
  pai: number | null;
  indice: number;
  /** A imagem que mostra: ela própria, ou a que está dentro da moldura. */
  imagem: number | null; imagemTrancada?: boolean;
  limitesDaImagem: Limites | null;
  imagemInclinada: boolean;
}
interface Partes extends Folha { x: number; y: number; pranchetas: number; camadasPresas: number[]; partes: ParteDoVetor[]; escondidos: { id: number; nome: string; tipo: TipoDeParte; trancado: boolean; limites: Limites | null }[]; porMostrar: { id: number; objectos: number[]; camadas: number[] }[] }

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
/** As letras que faltam ao que está aberto. */
let letras: string[] = [];
const visto = (v: Partes): Aberto => ({
  largura: v.largura, altura: v.altura, letras,
  partes: v.partes.map(({ id, nome, tipo, limites, dentroDe, preso, texto, naoCabe, cor }) => ({ id, nome, tipo, limites, dentroDe, preso, ...(texto !== undefined && { texto, naoCabe }), ...(cor !== undefined && { cor }) })),
});
const trancar = async (ids: number[], locked: boolean) => { if (ids.length) await fazer("object.setProps", { ids, locked }); };
/** Um objecto trancado, ou num grupo ou numa camada trancados, não se deixa mexer: solta-se tudo, faz-se, e fica como estava. */
async function comTudoSolto<T>(v: Partes, f: () => Promise<T>): Promise<T> {
  const presos = [...[...v.partes, ...v.escondidos].filter((p) => p.trancado).map((p) => p.id), ...v.partes.flatMap((p) => (p.imagemTrancada && p.imagem && p.imagem !== p.id ? [p.imagem] : []))];
  if (v.camadasPresas.length) await fazer("layer.setProps", { ids: v.camadasPresas, locked: false });
  await trancar(presos, false);
  const r = await f();
  const agora = await ver();
  const ha = new Set([...agora.partes, ...agora.escondidos].flatMap((p) => ("imagem" in p && p.imagem ? [p.id, p.imagem] : [p.id])));
  await trancar(presos.filter((id) => ha.has(id)), true);
  if (v.camadasPresas.length) await fazer("layer.setProps", { ids: v.camadasPresas, locked: true });
  return r;
}
/** Os traços e os cantos redondos crescem com o resto: é a mesma forma, maior ou mais pequena. */
const escalar = (id: number, s: number, dx: number, dy: number) => fazer("object.transform", { ids: [id], matrix: [s, 0, 0, s, dx, dy], strokes: true, corners: true });

export const mesaDoVetor: Mesa = {
  async abrir(caminho) {
    await pedir({ pedido: "abrir", caminho, vista: VISTA });
    letras = [...new Set((await fazer<{ fonts: { family: string }[] }>("text.missingFonts")).fonts.map((f) => f.family))];
    return visto(await ver());
  },
  // Os modelos do programa são todos da Foto.
  fabricar: () => Promise.reject(paraErro({ codigo: "pedido_invalido", detalhe: "fabricar" })),
  estado: async () => visto(await ver()),
  async mudarTexto(id, text) {
    const v = await ver();
    const era = v.partes.find((p) => p.id === id)?.texto ?? "";
    // Só o bocado que mudou: pôr o texto todo de novo perdia as cores e os pesos que lá houvesse.
    const [a, b] = [[...era], [...text]];
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    let f = 0;
    while (f < a.length - i && f < b.length - i && a[a.length - 1 - f] === b[b.length - 1 - f]) f++;
    const bytes = (x: string[]) => new TextEncoder().encode(x.join("")).length;
    await comTudoSolto(v, () => fazer("text.editRange", { id, start: bytes(a.slice(0, i)), end: bytes(a.slice(0, a.length - f)), insert: b.slice(i, b.length - f).join("") }));
    return visto(await ver());
  },
  async mudarCor(id, color) {
    const v = await ver();
    await comTudoSolto(v, () => fazer("paint.setFill", { ids: [id], color }));
    return visto(await ver());
  },
  /** A imagem nova enche a moldura da antiga sem esticar, e fica no mesmo lugar da pilha. */
  async trocarImagem(id, caminho) {
    const v = await ver();
    const velha = v.partes.find((p) => p.id === id);
    if (!velha?.imagem || !velha.limites) throw paraErro({ codigo: "sem_camada", detalhe: "" });
    if (velha.imagemInclinada) throw paraErro({ codigo: "imagem_inclinada", detalhe: velha.nome });
    // Um fundo sem moldura enche a folha: o que a antiga tinha para fora dela não é tamanho a que a nova tenha de chegar.
    const fundo = velha.imagem === velha.id && encheAFolha(velha.limites, v);
    const [x, y, l, a] = fundo ? [0, 0, v.largura, v.altura] : velha.limites;
    const porNoLugar = async (): Promise<{ nova: number; imagem: number }> => {
      // A nova entra sem nada do que a antiga tinha: fica uma cópia para lhe passar a opacidade, a mistura, os efeitos e a máscara.
      const { ids: [copia] } = await fazer<{ ids: number[] }>("edit.duplicate", { ids: [velha.imagem] });
      // Fora da moldura, que só pode ter uma imagem dentro.
      await fazer("node.move", { id: copia, parent: velha.pai, index: velha.indice + 1 });
      await fazer("select.set", { ids: [velha.imagem] });
      await pedir({ pedido: "colocar", caminho, params: { replace: true } });
      const posta = (await ver()).partes.find((p) => p.pai === velha.pai && p.indice === velha.indice);
      if (!posta?.imagem || !posta.limitesDaImagem) throw paraErro({ codigo: "outro", detalhe: "colocar" });
      const [ix, iy, il, ia] = posta.limitesDaImagem;
      const s = Math.max(l / il, a / ia);
      // As partes contam-se do canto da prancheta; o motor conta do canto do documento.
      await escalar(posta.imagem, s, v.x + x + l / 2 - (v.x + ix + il / 2) * s, v.y + y + a / 2 - (v.y + iy + ia / 2) * s);
      await pedir({ pedido: "herdar", de: copia, para: posta.imagem });
      // Já estava numa moldura: é a mesma, com outra imagem dentro.
      const { imagem } = posta;
      if (imagem !== posta.id) return { nova: posta.id, imagem };
      if (fundo || (Math.abs(il * s - l) < 0.5 && Math.abs(ia * s - a) < 0.5)) {
        await fazer("object.setProps", { ids: [posta.id], name: velha.nome });
        return { nova: posta.id, imagem };
      }
      const moldura = await fazer<{ id: number }>("shape.rectangle", { x: v.x + x, y: v.y + y, width: l, height: a, parent: velha.pai, align: false });
      await fazer("select.set", { ids: [posta.imagem, moldura.id] });
      const grupo = await fazer<{ id: number }>("object.clippingMask.make");
      await fazer("node.move", { id: grupo.id, parent: velha.pai, index: velha.indice });
      await fazer("object.setProps", { ids: [grupo.id], name: velha.nome });
      return { nova: grupo.id, imagem };
    };
    const nova = await comTudoSolto(v, async () => {
      const posto = await porNoLugar();
      // O que era da antiga não volta sozinho: o número é outro.
      await trancar([...(velha.trancado ? [posto.nova] : []), ...(velha.imagem !== velha.id && velha.imagemTrancada ? [posto.imagem] : [])], true);
      return posto.nova;
    });
    await fazer("select.none");
    return { ...visto(await ver()), nova };
  },
  async mostrar(id) {
    const v = await ver();
    const p = v.porMostrar.find((x) => x.id === id);
    if (!p) return v.partes.some((x) => x.id === id) ? async () => visto(await ver()) : null;
    const por = async (objectos: number[], visible: boolean) => {
      if (p.camadas.length) await fazer("layer.setProps", { ids: p.camadas, visible });
      if (objectos.length) await fazer("object.setProps", { ids: objectos, visible });
    };
    await por(p.objectos, true);
    return async (agora) => { await por(p.objectos.map((x) => (x === id ? agora : x)), false); return visto(await ver()); };
  },
  async passarPara(partes: ParteDoModelo[], para: Folha, modelo?: Folha) {
    const v = await ver();
    const de = { largura: v.largura, altura: v.altura };
    if (de.largura === para.largura && de.altura === para.altura) return visto(v);
    const vistas = paraMedir(v.partes, partes, de);
    // O que está escondido também anda, sem contar para o sítio do que se vê: quando se mostrar, tem de estar na folha.
    const porVer = v.escondidos.flatMap((p): Parte[] => (p.limites ? [paraMedirEscondida({ ...p, preso: p.trancado, limites: p.limites }, partes, de)] : []));
    const dosPorVer = new Set(porVer.map((p) => p.id));
    const lugares = [...passarParaMedida(vistas, de, para, modelo), ...(porVer.length ? passarParaMedida([...vistas, ...porVer], de, para, modelo).filter((l) => dosPorVer.has(l.id)) : [])];
    await comTudoSolto(v, async () => {
      for (const { id, escala, limites } of lugares) {
        const antes = [...v.partes, ...v.escondidos].find((p) => p.id === id)?.limites;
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
  /** A folha está em pontos, e a 72 por polegada um ponto é um píxel: um story sai com 1080 × 1920. A folha é branca, como o ecrã a mostra. */
  exportar: async (caminho, sobrepor) => void (await pedir({ pedido: "exportar", caminho, opcoes: { ppi: 72, background: "white" }, sobrepor: sobrepor ? [caminho] : [] })),
};
