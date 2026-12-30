// Que partes tem uma arte e o que se faz com cada uma. São só contas.
import { MEDIDAS } from "../foto/medidas";
import type { Camada, Limites } from "../foto/tipos";
import { avisosDaMedida, type AvisoDaMedida, type Folha, type Papel, type Parte } from "./medir";
import type { Aberto, Conjunto, IdDaMedida, ParteDoModelo, ParteVista, TipoDeParte } from "./tipos";

export const TIPO: Partial<Record<Camada["tipo"], TipoDeParte>> = { texto: "texto", objecto: "imagem", pixeis: "imagem", cor: "cor", forma: "cor" };

/** A camada que recorta esta (a primeira de baixo que não é ela mesma recortada); `null` se não está recortada em nenhuma. */
export function baseDe(camadas: Camada[], i: number): Camada | null {
  if (!camadas[i].recortada) return null;
  return camadas.slice(i + 1).find((c) => !c.recortada) ?? null;
}
const cruzar = (a: Limites | null, b: Limites | null): Limites | null => {
  if (!a || !b) return a ?? b;
  const [x, y] = [Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  return [x, y, Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - x), Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - y)];
};
const juntar = (v: Limites[]): Limites | null => {
  if (!v.length) return null;
  const [x, y] = [Math.min(...v.map((l) => l[0])), Math.min(...v.map((l) => l[1]))];
  return [x, y, Math.max(...v.map((l) => l[0] + l[2])) - x, Math.max(...v.map((l) => l[1] + l[3])) - y];
};
/** Uma máscara que esconde tudo deixa um rectângulo sem tamanho: disso não se tira escala nenhuma. */
const comArea = (l: Limites | null | undefined) => (l && l[2] > 0 && l[3] > 0 ? l : null);
/** Onde está uma camada; toda escondida pela máscara, é onde ela própria está. De um grupo o motor não diz: é o que se vê dentro dele, e o que o enche todo (uma cor) não conta. */
export function sitioDe(c: Camada): Limites | null {
  if (!c.filhas) return comArea(c.visto) ?? comArea(c.limites) ?? c.visto ?? c.limites; // um texto em branco só tem o ponto onde está
  const f = c.filhas;
  // Com tudo escondido lá dentro, conta o que está escondido: o grupo tem de andar na mesma.
  const contam = f.some((x) => x.visivel) ? f.filter((x) => x.visivel) : f;
  const dentro = contam.map((x) => vistoDe(f, f.indexOf(x))).filter((l) => l !== null);
  return cruzar(juntar(dentro), c.visto ?? null);
}
/** O que se vê de uma camada: a máscara e a forma que a recorta tapam o resto. */
export function vistoDe(camadas: Camada[], i: number): Limites | null {
  const c = camadas[i];
  const base = baseDe(camadas, i);
  return comArea(cruzar(sitioDe(c), base && sitioDe(base))) ?? sitioDe(c);
}

/** As camadas da Foto que se vêem, de cima para baixo. De um grupo vão ele e o que tem dentro; o recortado anda com a forma que o recorta. */
export function partesDaFoto(camadas: Camada[], dentroDe: number | null = null): ParteVista[] {
  return camadas.flatMap((c, i) => {
    const base = baseDe(camadas, i);
    if (!c.visivel || base?.visivel === false) return [];
    // Um ajuste ou um filtro não tem sítio na folha: vale para tudo o que está por baixo.
    if (c.tipo === "ajuste" || c.tipo === "filtro") return [];
    const p: ParteVista = {
      id: c.id, nome: c.nome, tipo: c.tipo === "cor" && !c.cor ? "outra" : TIPO[c.tipo] ?? "outra", limites: vistoDe(camadas, i), dentroDe: dentroDe ?? base?.id ?? null, preso: c.trancas.tudo || c.trancas.posicao,
      ...(c.texto && { texto: c.texto.texto, naoCabe: c.texto.naoCabe }), ...((c.tipo === "cor" || c.tipo === "forma") && { cor: c.cor ?? null }),
    };
    return [p, ...partesDaFoto(c.filhas ?? [], dentroDe ?? c.id)];
  });
}

/** Tapa a folha toda, ou quase: é o fundo. */
export const encheAFolha = (l: ParteVista["limites"], f: Folha) =>
  !l || (l[0] <= f.largura * 0.01 && l[1] <= f.altura * 0.01 && l[0] + l[2] >= f.largura * 0.99 && l[1] + l[3] >= f.altura * 0.99);

const E_LOGOTIPO = /log[oó]/i;
export function papelDe(p: ParteVista, folha: Folha): Papel {
  if (p.tipo === "texto") return "texto";
  if (encheAFolha(p.limites, folha)) return "fundo";
  return p.tipo === "imagem" && !p.preso && !E_LOGOTIPO.test(p.nome) ? "imagem" : "preso";
}

/** Um texto sem nome próprio chama-se, no Vetor, pelas primeiras 32 letras do que lá está escrito (`display_name`). */
const semNome = (p: ParteVista) => p.tipo === "texto" && p.nome === ([...(p.texto ?? "")].slice(0, 32).join("") || "<Text>");

/** A proposta que a pessoa acerta antes de guardar: textos, fotografias e o fundo mudam-se; o logótipo e as formas não. */
export const partesDoModelo = (vistas: ParteVista[], folha: Folha): ParteDoModelo[] =>
  vistas.filter((p) => p.tipo !== "outra" || p.dentroDe === null).map((p) => {
    const papel = papelDe(p, folha);
    return { id: p.id, nome: p.nome, tipo: p.tipo, papel, muda: !p.preso && p.tipo !== "outra" && papel !== "preso", ...(semNome(p) && { semNome: true }) };
  });

/** O que já se tinha marcado neste trabalho, ou no modelo de que se faz outra versão, não se volta a propor. */
export const comoEstava = (partes: ParteDoModelo[], antes: ParteDoModelo[]): ParteDoModelo[] => {
  const mesmoNumero = (p: ParteDoModelo, q: ParteDoModelo) => q.id === p.id && (q.tipo === p.tipo || (q.tipo === "imagem" && p.tipo === "cor"));
  const igual = (p: ParteDoModelo) => antes.find((q) => mesmoNumero(p, q) && q.nome === p.nome);
  // O nome de um texto por baptizar mudou com as letras: só vale o número se outra parte disser que é o mesmo trabalho.
  const mesmoTrabalho = partes.some(igual) || (partes.length === 1 && antes.length === 1);
  return partes.map((p) => {
    // Os números das camadas repetem-se de um trabalho para outro: o nome diz se é mesmo a mesma.
    // Uma fotografia por preencher é, para o motor, uma forma de cor: na ficha é que se sabe que é o lugar de uma imagem.
    const era = igual(p) ?? (mesmoTrabalho && p.semNome ? antes.find((q) => q.semNome && mesmoNumero(p, q)) : undefined);
    return era ? { ...p, tipo: era.tipo, papel: era.papel, muda: era.muda, lugar: p.lugar ?? era.lugar } : p;
  });
};

/** Uma imagem que se prende passa a tratar-se como o logótipo; solta, volta a ser fotografia. O fundo é sempre fundo. */
export const marcar = (p: ParteDoModelo, muda: boolean): ParteDoModelo =>
  ({ ...p, muda, papel: p.papel === "fundo" || p.papel === "texto" ? p.papel : muda && p.tipo === "imagem" ? "imagem" : "preso" });

/** Passar para outra medida leva também a moldura guardada de cada imagem, com a mesma escala. Se já não valia, cai. A de um fundo é a folha. */
export const levarLugares = (partes: ParteDoModelo[], antes: Folha & { partes: ParteVista[] }, depois: Folha & { partes: ParteVista[] }): ParteDoModelo[] =>
  partes.map(({ lugar, ...p }) => {
    const [de, para] = [antes, depois].map((v) => v.partes.find((q) => q.id === p.id)?.limites);
    if (!lugar || !de || !para || lugar.ficou.some((v, i) => Math.abs(v - de[i]) > 1)) return p;
    if (encheAFolha(lugar.moldura, antes)) return { ...p, lugar: { moldura: [0, 0, depois.largura, depois.altura], ficou: para } };
    const s = Math.max(para[2], para[3]) / Math.max(de[2], de[3]);
    const [x, y, l, a] = lugar.moldura;
    return { ...p, lugar: { moldura: [para[0] + (x - de[0]) * s, para[1] + (y - de[1]) * s, l * s, a * s], ficou: para } };
  });

/** O que anda e estica: as camadas de cima. Um grupo leva o que tem dentro, para um logótipo em bocados não se desmanchar. */
export function paraMedir(vistas: ParteVista[], partes: ParteDoModelo[], folha: Folha): Parte[] {
  const papeis = new Map(partes.map((p) => [p.id, p.papel]));
  return vistas.filter((p) => p.dentroDe === null).map((p) => ({ id: p.id, papel: papeis.get(p.id) ?? papelDe(p, folha), limites: p.limites ?? [0, 0, folha.largura, folha.altura] }));
}

/** O que está escondido anda como se estivesse à vista: uma fotografia tem de caber na folha no dia em que se mostrar. */
export const paraMedirEscondida = (p: Pick<ParteVista, "id" | "nome" | "tipo" | "preso"> & { limites: Limites }, partes: ParteDoModelo[], folha: Folha): Parte =>
  ({ id: p.id, limites: p.limites, papel: partes.find((q) => q.id === p.id)?.papel ?? papelDe({ ...p, dentroDe: null }, folha) });

/** Os textos que não cabem na caixa, incluindo os de dentro de um grupo. */
export const textosQueNaoCabem = (vistas: ParteVista[]) => vistas.filter((p) => p.naoCabe).map((p) => p.id);

/** Que medida nossa é esta folha; `null` se não for nenhuma. */
export const medidaDaFolha = (f: Folha): IdDaMedida | null =>
  MEDIDAS.find((m) => Math.abs(m.largura / m.altura / (f.largura / f.altura) - 1) <= 0.005)?.id ?? null;
export const folhaDa = (id: IdDaMedida): Folha => {
  const { largura, altura } = MEDIDAS.find((m) => m.id === id) as (typeof MEDIDAS)[number];
  return { largura, altura };
};

/** Os avisos contra o que estava no modelo, e mais os textos que não cabem e que o modelo não tinha (postos à mão, ou num grupo). */
export function avisosDe(a: Aberto, c: Pick<Conjunto, "antes" | "partes">): AvisoDaMedida[] {
  const naoCabem = textosQueNaoCabem(a.partes);
  const depois = a.partes.filter((p) => p.dentroDe === null).map((p) => ({ id: p.id, limites: p.limites ?? ([0, 0, a.largura, a.altura] as Limites) }));
  const v = avisosDaMedida(c.antes.partes, c.antes, depois, a, naoCabem);
  const ditos = new Set(v.filter((x) => x.tipo === "texto_nao_cabe").map((x) => x.id));
  // De um fundo de cor não se perde nada por ele passar da folha.
  const cores = new Set(c.partes.filter((p) => p.tipo === "cor" && p.papel === "fundo").map((p) => p.id));
  return [...v.filter((x) => !cores.has(x.id)), ...naoCabem.filter((id) => !ditos.has(id)).map((id) => ({ tipo: "texto_nao_cabe" as const, id })), ...a.letras.map((letra) => ({ tipo: "letra_em_falta" as const, id: 0 as const, letra }))];
}
