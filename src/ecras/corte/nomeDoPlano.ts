// Como se chama um plano no ecrã: pelo que se diz nele ou, sem fala, pelo nome do ficheiro.
import type { Clip, Projecto } from "./projecto";

/** As palavras ditas neste pedaço do bruto, como ficaram nas legendas. */
export function falaDoPlano(p: Projecto, c: Clip): string {
  const palavras = p.corte.transcricoes.find((t) => t.bruto_id === c.bruto_id)?.palavras ?? [];
  return palavras
    .filter((w) => (w.inicio_ms + w.fim_ms) / 2 >= c.entrada_ms && (w.inicio_ms + w.fim_ms) / 2 < c.saida_ms)
    .map((w) => p.legendas.textos.find((t) => t.bruto_id === c.bruto_id && t.inicio_ms === w.inicio_ms)?.texto ?? w.texto)
    .filter(Boolean)
    .join(" ");
}

export function nomeDoPlano(p: Projecto, c: Clip): string {
  const palavras = falaDoPlano(p, c).split(" ").filter(Boolean);
  if (palavras.length > 0) return palavras.slice(0, 4).join(" ") + (palavras.length > 4 ? "…" : "");
  return p.brutos.find((b) => b.id === c.bruto_id)?.nome.replace(/\.[^.]+$/, "") ?? "?";
}
