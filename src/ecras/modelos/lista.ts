// Procurar na lista dos modelos, e o nome de uma cópia.
import type { Ferramenta, IdDaMedida, Modelo } from "./tipos";

export interface Filtros { nome: string; marca: string; medida: IdDaMedida | ""; ferramenta: Ferramenta | "" }
const simples = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Os do programa são neutros: aparecem em qualquer marca. */
export const filtrar = (lista: Modelo[], f: Filtros) => lista.filter((m) =>
  simples(m.nome).includes(simples(f.nome.trim())) && (!f.marca || m.marca === f.marca || m.de === "programa")
  && (!f.medida || !!m.ficha?.medidas.includes(f.medida)) && (!f.ferramenta || m.ficha?.ferramenta === f.ferramenta));

/** «Cartaz», «Cartaz (cópia)», «Cartaz (cópia 2)». */
export function nomeDaCopia(nome: string, usados: string[], copia: string): string {
  const base = `${nome} (${copia}`;
  for (let n = 1; ; n++) {
    const novo = n === 1 ? `${base})` : `${base} ${n})`;
    if (!usados.includes(novo)) return novo;
  }
}
