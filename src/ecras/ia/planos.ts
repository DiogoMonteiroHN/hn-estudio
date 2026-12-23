// O que se faz com os planos vistos, sem ecrã: juntar ao projecto e dizer o que há a dizer de cada um. Só funções puras.
import { temImagem } from "../camaras/camaras.ts"; // ritmo: um gravador só de som não se vê
import type { PlanoVisto, Projecto } from "../corte/projecto";
import type { EstadoDoBruto } from "./api";

/** Troca os planos destes brutos pelos novos. Os de brutos que já não estão no projecto saem. */
export function comPlanos(p: Projecto, vistos: Pick<EstadoDoBruto, "bruto_id" | "planos">[]): Projecto {
  const existe = new Set(p.brutos.map((b) => b.id));
  const novos = vistos.filter((v) => existe.has(v.bruto_id) && v.planos.length > 0);
  const troca = new Set(novos.map((v) => v.bruto_id));
  const ficam = p.ia.planos.filter((x) => existe.has(x.bruto_id) && !troca.has(x.bruto_id));
  return { ...p, ia: { ...p.ia, planos: [...ficam, ...novos.flatMap((v) => v.planos)] } };
}

/** Brutos já vistos (nesta ou noutra peça) de que o projecto ainda não tem tudo, ou só tem o que se viu antes. */
export function porJuntar(p: Projecto, estados: EstadoDoBruto[]): EstadoDoBruto[] {
  return estados.filter((e) => {
    const ha = new Set(p.ia.planos.filter((x) => x.bruto_id === e.bruto_id).map((x) => x.id));
    // Visto outra vez noutra peça: os planos são outros, e valem os novos. Um visto antigo nunca tira o lugar a um novo.
    return e.planos.length > ha.size || (e.antigo === false && e.por_ver === 0 && e.planos.some((x) => !ha.has(x.id)));
  });
}

/** Brutos que a IA ainda não viu (os pretos marcam-se sozinhos: não contam como vistos). */
export const porVerNoProjecto = (p: Projecto): number =>
  p.brutos.filter((b) => (!b.media || temImagem(b)) && !p.ia.planos.some((x) => x.bruto_id === b.id && x.papel !== "" && !x.etiquetas.includes("preto"))).length;

/** 1,25 → «1,25 dólares»; menos de um cêntimo diz-se assim. */
export function dolares(v: number): string {
  if (v > 0 && v < 0.01) return "menos de 1 cêntimo de dólar";
  return `${v.toFixed(2).replace(".", ",")} dólares`;
}

/** O que se paga por este bruto ao montar com a IA: o que falta ver e o que se viu antes de ela dar uma nota a cada imagem. */
export const porPagar = (e: EstadoDoBruto): number => e.custo + (e.antigo ? e.custo_de_rever : 0);

/** Pede-se outra vez licença quando a conta certa passa bastante do que se tinha dito. */
export const passouDoDito = (dito: number, certo: number) => certo > dito * 1.25 && certo - dito > 0.05;

export interface Nota {
  tipo: "aviso" | "pergunta" | "info";
  texto: string;
}

const segundos = (ms: number) => `${(ms / 1000).toFixed(1).replace(".", ",")} s`;

/** O que o Davi precisa de saber de um plano, do mais grave para o menos. */
export function notas(x: PlanoVisto): Nota[] {
  const v: Nota[] = [];
  const mau = x.desfocado.reduce((s, d) => s + d.fim_ms - d.inicio_ms, 0);
  if (x.assunto_desfocado) v.push({ tipo: "aviso", texto: "O que interessa está desfocado" });
  if (mau > 0) v.push({ tipo: "aviso", texto: mau >= 0.8 * (x.fim_ms - x.inicio_ms) ? "Desfocado ou tremido" : `${segundos(mau)} desfocados ou tremidos` });
  const prepara = (x.preparacao ?? []).reduce((s, d) => s + d.fim_ms - d.inicio_ms, 0);
  if (prepara > 0) v.push({ tipo: "aviso", texto: prepara >= 0.8 * (x.fim_ms - x.inicio_ms) ? "Ainda a preparar a filmagem" : `${segundos(prepara)} ainda a preparar a filmagem` });
  if (x.marcas_de_outros.length > 0) v.push({ tipo: "pergunta", texto: `Lê-se ${x.marcas_de_outros.map((m) => `«${m}»`).join(", ")}` });
  const fraco = (x.fraco ?? []).reduce((s, d) => s + d.fim_ms - d.inicio_ms, 0);
  if (fraco > 0) v.push({ tipo: "info", texto: `${segundos(fraco)} fracos: só entram à falta de melhor` });
  if (x.duvida) v.push({ tipo: "info", texto: x.duvida });
  return v;
}
