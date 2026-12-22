// Imagem · O que se segue e se ilumina num plano: uma unha, uma cara, um produto… E o que cada objectivo pede em efeitos e
// visuais. Só funções puras. O objectivo do vídeo é o de `projecto.objectivo` (`ia/objectivos.json`).
import type { Clip, ImagemDoClip, PlanoVisto, Projecto } from "../corte/projecto";
import type { TipoDeEfeito } from "./camadas.ts";
import { seguirDe } from "./valoresDaLuz.ts";

export type Assunto = "unha" | "cara" | "maos" | "produto" | "quadro" | "zona";
/** De que é a cor que a luz não pode estragar. */
export type Trava = "verniz" | "pele" | "produto" | "nenhuma";

export interface DadosDoAssunto {
  id: Assunto;
  nome: string;
  /** «a unha», «na unha». */
  o: string;
  no: string;
  outro: string;
  trava: Trava;
  /** Lado da caixa à volta do sítio onde se carrega, em parte da largura do vídeo. */
  lado: number;
}

export const ASSUNTOS: DadosDoAssunto[] = [
  { id: "unha", nome: "Unha", o: "a unha", no: "na unha", outro: "Escolher outra unha", trava: "verniz", lado: 0.15 },
  { id: "maos", nome: "Mãos", o: "as mãos", no: "nas mãos", outro: "Escolher outra vez", trava: "pele", lado: 0.4 },
  { id: "cara", nome: "Cara", o: "a cara", no: "na cara", outro: "Escolher outra cara", trava: "pele", lado: 0.32 },
  { id: "produto", nome: "Produto", o: "o produto", no: "no produto", outro: "Escolher outro produto", trava: "produto", lado: 0.28 },
  { id: "quadro", nome: "Quadro ou ecrã", o: "o quadro", no: "no quadro", outro: "Escolher outra vez", trava: "nenhuma", lado: 0.45 },
  { id: "zona", nome: "Outra zona", o: "a zona", no: "na zona escolhida", outro: "Escolher outra zona", trava: "nenhuma", lado: 0.25 },
];
/** Um projecto de antes não diz o que seguia: era sempre uma unha. */
export const dadosDe = (id: string | undefined): DadosDoAssunto => ASSUNTOS.find((a) => a.id === (id || "unha")) ?? ASSUNTOS[ASSUNTOS.length - 1];

const DO_PAPEL: Record<string, Assunto> = {
  fala: "cara", reaccao: "cara", publico: "cara", produto: "produto", quadro: "quadro", demonstracao: "maos", espaco: "zona", ambiente: "zona",
};
const DO_OBJECTIVO: Record<string, Assunto> = {
  tecnica: "unha", produto: "produto", falar: "cara", aula: "cara", promocao: "cara", evento: "cara", testemunho: "cara", humor: "cara", aviso: "cara", outro: "zona",
};
const sem = (t: string) => t.toLocaleLowerCase("pt-PT").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const texto = (v: PlanoVisto) => sem([v.descricao, ...(v.etiquetas ?? [])].join(" "));

/** O plano visto pela IA que mais se sobrepõe a este clip. */
export function vistoEm(p: Projecto, clip: Clip): PlanoVisto | null {
  const comum = (v: PlanoVisto) => Math.min(v.fim_ms, clip.saida_ms) - Math.max(v.inicio_ms, clip.entrada_ms);
  return (p.ia?.planos ?? []).filter((x) => x.bruto_id === clip.bruto_id && comum(x) > 0).sort((a, b) => comum(b) - comum(a))[0] ?? null;
}

export interface Proposta {
  assunto: Assunto;
  /** Onde a IA o viu: a caixa, e o instante do bruto em que ela vale (o meio do plano visto). */
  onde: { caixa: [number, number, number, number]; ms: number } | null;
  /** Há verniz neste plano: a cor dele é a do frasco, seja qual for o assunto. */
  verniz: boolean;
}

/** O assunto deste plano: pelo que a IA viu nele e, sem isso, pelo objectivo do vídeo. */
export function proporAssunto(p: Projecto, clip: Clip): Proposta {
  const objectivo = p.objectivo?.codigo ?? "";
  const v = vistoEm(p, clip);
  const t = v ? texto(v) : "";
  const unhas = /\b(unhas?|verniz|gelinho|nails?)\b/.test(t);
  // Mãos a trabalhar: é a unha quando o vídeo é de técnica (ou antigo, sem objectivo), ou quando a IA falou nela.
  const trabalho: Assunto = unhas || objectivo === "tecnica" || objectivo === "" ? "unha" : "maos";
  const assunto = !v?.papel ? (DO_OBJECTIVO[objectivo] ?? "unha") : v.papel === "processo" || v.papel === "resultado" ? trabalho : (DO_PAPEL[v.papel] ?? "zona");
  return {
    assunto,
    onde: v?.foco ? { caixa: v.foco, ms: Math.round((v.inicio_ms + v.fim_ms) / 2) } : null,
    verniz: unhas || assunto === "unha",
  };
}

/** O que este plano está a seguir; enquanto não seguir nada, o que se propõe. */
export const assuntoDe = (i: ImagemDoClip | null, clip: Clip, p: Proposta): Assunto => {
  const s = seguirDe(i, clip);
  return s ? dadosDe(s.assunto).id : p.assunto;
};

// ── Efeitos e visuais, por objectivo ──

interface Sugestao {
  efeitos: TipoDeEfeito[];
  visuais: string[];
  /** Porquê, quando não se sugere efeito nenhum. */
  semEfeitos?: string;
}
/** Nada disto se aplica sozinho: é só o que aparece à frente. */
export const SUGESTOES: Record<string, Sugestao> = {
  tecnica: { efeitos: ["brilho", "nome", "zoom"], visuais: ["natural"] },
  produto: { efeitos: ["nome", "brilho", "flash"], visuais: ["natural", "revista"] },
  falar: { efeitos: [], visuais: ["natural", "quente"], semEfeitos: "Com uma pessoa a falar, o melhor é não pôr efeitos." },
  aula: { efeitos: [], visuais: ["natural"], semEfeitos: "Numa aula, o melhor é não pôr efeitos." },
  promocao: { efeitos: ["zoom", "flash"], visuais: ["natural", "quente"] },
  evento: { efeitos: ["zoom", "flash"], visuais: ["quente", "cinema"] },
  testemunho: { efeitos: [], visuais: ["natural", "quente"], semEfeitos: "Num testemunho, o melhor é não pôr efeitos." },
  humor: { efeitos: ["zoom", "flash"], visuais: ["natural"] },
  aviso: { efeitos: [], visuais: ["natural"], semEfeitos: "Num aviso, o melhor é não pôr efeitos." },
};
/** `null` = sem objectivo definido, ou outro: mostra-se tudo, como sempre. */
export const sugestaoDe = (p: Projecto): Sugestao | null => SUGESTOES[p.objectivo?.codigo ?? ""] ?? null;
