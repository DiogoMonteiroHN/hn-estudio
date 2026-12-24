export interface Palavra {
  texto: string;
  destaque: boolean;
}

/** «O erro que *estraga* a unha» → palavras, com destaque nas que estão entre asteriscos. A vírgula colada a uma delas fica com ela: sozinha, podia abrir a linha seguinte. */
export function partirTitulo(titulo: string): Palavra[] {
  const palavras: Palavra[] = [];
  let dentro = false;
  let colada = false;
  for (const bocado of titulo.split(/(\*)/)) {
    if (bocado === "*") {
      dentro = !dentro;
      continue;
    }
    if (!bocado) continue;
    bocado.split(/\s+/).forEach((p, i) => {
      if (!p) return;
      const texto = p.toLocaleUpperCase("pt-PT");
      const ultima = palavras[palavras.length - 1];
      if (i === 0 && colada && ultima) palavras[palavras.length - 1] = { texto: ultima.texto + texto, destaque: ultima.destaque || dentro };
      else palavras.push({ texto, destaque: dentro });
    });
    colada = !/\s$/.test(bocado);
  }
  return palavras;
}
