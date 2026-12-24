// O que o ritmo propõe para o objectivo do vídeo (o mesmo ficheiro que o motor lê: ritmo/objectivos.json). São propostas:
// nada muda sem o Davi carregar, e sem objectivo definido (projectos antigos) não há nenhuma.
import dados from "../../../src-tauri/src/ritmo/objectivos.json" with { type: "json" };
import type { Clip, Limpeza, Projecto } from "../corte/projecto";

export interface Proposta {
  codigo: string;
  receita: string | null;
  som: { limpar: Limpeza; realcar: boolean } | null;
  /** Papéis (o que a IA viu) que dão um bom começo, do melhor para o pior. */
  abre_com: string[];
  /** A montagem escreve por cima dos primeiros segundos, e o nome de quem fala (ia/doObjectivo.ts). */
  titulo: boolean;
  nome: boolean;
  titulos: string[];
  fecho: string;
}

const PROPOSTAS = dados as Proposta[];
export const propostaPara = (p: Projecto): Proposta | null => PROPOSTAS.find((x) => x.codigo === p.objectivo?.codigo) ?? null;

/** O som ainda está como veio: só então se propõe outro. */
export const somPorTocar = (p: Projecto): boolean => p.som.limpar === "nao" && !p.som.realcar;

/** Os planos para outro início, com os que melhor abrem um vídeo destes à frente. Sem nada visto pela IA, a ordem do vídeo. */
export function porInteresse(p: Projecto, clips: Clip[]): { clip: Clip; bom: boolean }[] {
  const papeis = propostaPara(p)?.abre_com ?? [];
  const lugar = (c: Clip) => {
    const sitios = (p.ia?.planos ?? [])
      .filter((x) => x.bruto_id === c.bruto_id && Math.min(x.fim_ms, c.saida_ms) - Math.max(x.inicio_ms, c.entrada_ms) > 0)
      .map((x) => papeis.indexOf(x.papel))
      .filter((i) => i >= 0);
    return sitios.length > 0 ? Math.min(...sitios) : papeis.length;
  };
  return clips
    .map((clip, i) => ({ clip, i, l: lugar(clip) }))
    .sort((a, b) => a.l - b.l || a.i - b.i)
    .map(({ clip, l }) => ({ clip, bom: l < papeis.length }));
}
