// Que partes tem uma arte e o que se faz com cada uma. São só contas.
import { MEDIDAS } from "../foto/medidas";
import type { Camada, Limites } from "../foto/tipos";
import { avisosDaMedida, type AvisoDaMedida, type Folha, type Papel, type Parte } from "./medir";
import type { Aberto, Conjunto, IdDaMedida, ParteDoModelo, ParteVista, TipoDeParte } from "./tipos";

const TIPO: Partial<Record<Camada["tipo"], TipoDeParte>> = { texto: "texto", objecto: "imagem", pixeis: "imagem", cor: "cor", forma: "cor" };

/** As camadas da Foto que se vêem, de cima para baixo. De um grupo vão ele e o que tem dentro. */
export function partesDaFoto(camadas: Camada[], dentroDe: number | null = null): ParteVista[] {
  return camadas.filter((c) => c.visivel).flatMap((c) => {
    // Um ajuste ou um filtro não tem sítio na folha: vale para tudo o que está por baixo.
    if (c.tipo === "ajuste" || c.tipo === "filtro") return [];
    const p: ParteVista = {
      id: c.id, nome: c.nome, tipo: TIPO[c.tipo] ?? "outra", limites: c.visto ?? c.limites, dentroDe, preso: c.trancas.tudo || c.trancas.posicao,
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

/** A proposta que a pessoa acerta antes de guardar: textos, fotografias e o fundo mudam-se; o logótipo e as formas não. */
export const partesDoModelo = (vistas: ParteVista[], folha: Folha): ParteDoModelo[] =>
  vistas.filter((p) => p.tipo !== "outra" || p.dentroDe === null).map((p) => {
    const papel = papelDe(p, folha);
    return { id: p.id, nome: p.nome, tipo: p.tipo, papel, muda: !p.preso && p.tipo !== "outra" && papel !== "preso" };
  });

/** Uma imagem que se prende passa a tratar-se como o logótipo; solta, volta a ser fotografia. O fundo é sempre fundo. */
export const marcar = (p: ParteDoModelo, muda: boolean): ParteDoModelo =>
  ({ ...p, muda, papel: p.papel === "fundo" || p.papel === "texto" ? p.papel : muda && p.tipo === "imagem" ? "imagem" : "preso" });

/** O que anda e estica: as camadas de cima. Um grupo leva o que tem dentro, para um logótipo em bocados não se desmanchar. */
export function paraMedir(vistas: ParteVista[], partes: ParteDoModelo[], folha: Folha): Parte[] {
  const papeis = new Map(partes.map((p) => [p.id, p.papel]));
  return vistas.filter((p) => p.dentroDe === null).map((p) => ({ id: p.id, papel: papeis.get(p.id) ?? papelDe(p, folha), limites: p.limites ?? [0, 0, folha.largura, folha.altura] }));
}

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
  return [...v.filter((x) => !cores.has(x.id)), ...naoCabem.filter((id) => !ditos.has(id)).map((id) => ({ tipo: "texto_nao_cabe" as const, id }))];
}
