// Os códigos do motor em frases nossas. O que ele diz vem em inglês: só vai como detalhe.
import { PT, type Chave } from "../../lingua/textos.ts";
import type { ErroDoMotor } from "../../motores/erro";
import type { Aviso, EmEspera, Problema } from "./tipos";

type T = (chave: Chave, valores?: Record<string, string | number>) => string;

export function fraseDoErro(t: T, e: Pick<ErroDoMotor, "codigo" | "detalhe">): string {
  const k = [`pg.erro.${e.codigo}`, `f.erro.${e.codigo}`].find((x) => x in PT && e.codigo !== "outro") ?? "vt.g.nao_deu";
  return t(k as Chave, { detalhe: e.detalhe || e.codigo });
}
export const frasesDosAvisos = (t: T, avisos: Aviso[]) =>
  [...new Set(avisos.map((a) => t((`pg.aviso.${a.codigo}` in PT ? `pg.aviso.${a.codigo}` : "pg.aviso.outro") as Chave, { detalhe: a.detalhe })))];
/** Um problema do documento: o que é, quanto falta, e em que página. */
export function fraseDoProblema(t: T, p: Problema): string {
  if (p.mestra && p.codigo === "texto_nao_cabe" && p.detalhe === "#") return t("pg.pr.numero_nao_cabe", { mestra: p.mestra });
  const frase = t((`pg.pr.${p.codigo}` in PT ? `pg.pr.${p.codigo}` : "pg.aviso.outro") as Chave, { detalhe: p.detalhe, n: p.quantas });
  if (p.mestra) return `${frase} ${t("pg.pr.na_mestra", { mestra: p.mestra })}`;
  return p.pagina ? `${frase} ${t("pg.pr.onde", { pagina: p.pagina })}` : frase;
}
/** Com muitas imagens em falta, um visto por cada uma ninguém o lê: dizem-se numa vez, com os nomes todos. O resto vai um a um. */
export function gruposDeProblemas(v: Problema[]): Problema[][] {
  const imagens = v.filter((p) => p.codigo === "imagem_perdida");
  return imagens.length < 4 ? v.map((p) => [p]) : [...v.filter((p) => p.codigo !== "imagem_perdida").map((p) => [p]), imagens];
}
export const fraseDoGrupo = (t: T, g: Problema[]) => (g.length === 1 ? fraseDoProblema(t, g[0]) : t("pg.pr.imagens_perdidas", { n: g.length, detalhe: g.map((p) => p.detalhe).join(", ") }));
/** O que muda num ficheiro do InDesign ao abrir aqui: o que o motor avisa, as imagens que ficam ligadas, e as linhas que podem mudar. */
export const frasesDaEspera = (t: T, e: EmEspera) => [
  ...frasesDosAvisos(t, e.avisos),
  ...(e.justificados ? [t("pg.aviso.linhas", { n: e.justificados })] : []),
  ...(e.imagens.length ? [t("pg.aviso.por_guardar", { detalhe: e.imagens.map((c) => c.split(/[\\/]/).pop()).join(", ") })] : []),
];
/** Os avisos que não param nada dizem-se uma vez cada, com as páginas todas. */
export function frasesDosLeves(t: T, v: Problema[]): string[] {
  const porFrase = new Map<string, Set<string>>();
  for (const p of v) {
    const frase = fraseDoProblema(t, { ...p, pagina: null });
    porFrase.set(frase, (porFrase.get(frase) ?? new Set()).add(p.pagina ?? ""));
  }
  return [...porFrase].map(([frase, paginas]) => {
    const n = [...paginas].filter(Boolean);
    return n.length ? `${frase} ${t("pg.pr.onde", { pagina: n.join(", ") })}` : frase;
  });
}
/** O que a gravação em IDML não leva. */
export const frasesDoIdml = (t: T, idml: Record<string, number | boolean>) => Object.entries(idml).filter(([, n]) => n).map(([k]) => (`pg.idml.${k}` in PT ? t(`pg.idml.${k}` as Chave) : t("pg.aviso.outro", { detalhe: k })));

/** Os nomes que o motor traz vêm em inglês entre parênteses rectos; os que as pessoas deram ficam como estão. */
export function nomeDe(t: T, nome: string): string {
  const nivel = /^TOC Level (\d)$/.exec(nome);
  if (nivel) return t("pg.nome.toc_level", { n: nivel[1] });
  if (nome === "TOC Title") return t("pg.nome.toc_title");
  const k = `pg.nome.${nome.toLowerCase().replace(/[[\]]/g, "").replace(/\W+/g, "_")}`;
  return /^\[.*\]$/.test(nome) && k in PT ? t(k as Chave) : nome;
}
