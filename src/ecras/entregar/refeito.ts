// Entregar · O que a última exportação teve de fazer. Só funções puras.

/** A frase para quem exportou; `null` se fez tudo, ou quase tudo, que é o que se espera. Uma mudança no princípio do vídeo mexe com
 *  tudo o que vem a seguir: dizer aí «só o que mudou», depois de esperar o tempo quase todo, era mentir. */
export function oQueSeRefez(r: { partes?: number; refeitas?: number }): string | null {
  if (!r.partes || r.refeitas === undefined) return null;
  if (r.refeitas === 0) return "O vídeo já estava feito: saiu logo.";
  return r.refeitas <= r.partes / 2 ? "Só refez o que mudou." : null;
}
