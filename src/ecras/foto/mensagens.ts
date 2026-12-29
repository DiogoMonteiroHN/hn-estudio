// Os códigos do motor em frases nossas. O texto dele vem em inglês: só se mostra como detalhe, e só quando não há frase.
import { PT, type Chave } from "../../lingua/textos";
import type { ErroDaFoto } from "./motor";
import type { Aviso } from "./tipos";

type T = (chave: Chave, valores?: Record<string, string | number>) => string;
const chave = (prefixo: "f.erro" | "f.aviso", codigo: string) => (`${prefixo}.${codigo}` in PT ? `${prefixo}.${codigo}` : `${prefixo}.outro`) as Chave;

export function fraseDoErro(t: T, e: Pick<ErroDaFoto, "codigo" | "detalhe">): string {
  const k = chave("f.erro", e.codigo);
  return k === "f.erro.outro" ? t(k, { detalhe: e.detalhe || e.codigo }) : t(k);
}

/** Uma frase por problema, com as camadas onde acontece: vinte textos com a mesma letra em falta são um aviso, não vinte. */
export function frasesDosAvisos(t: T, avisos: Aviso[]): string[] {
  const grupos = new Map<string, { k: Chave; valores: Record<string, string>; onde: Set<string> }>();
  for (const a of avisos) {
    const k = chave("f.aviso", a.codigo);
    const valores = { fonte: a.fonte ?? "", detalhe: a.detalhe };
    const id = k === "f.aviso.outro" ? `${k}${a.detalhe}` : `${k}${a.fonte ?? ""}`;
    const g = grupos.get(id) ?? { k, valores, onde: new Set<string>() };
    if (a.camada) g.onde.add(a.camada);
    grupos.set(id, g);
  }
  return [...grupos.values()].map(({ k, valores, onde }) => {
    const nomes = [...onde];
    const lista = nomes.slice(0, 4).map((n) => `«${n}»`).join(", ") + (nomes.length > 4 ? ` +${nomes.length - 4}` : "");
    return `${t(k, valores)}${lista ? ` ${t("f.aviso.onde", { camadas: lista })}` : ""}`;
  });
}
