// O rato anda mais depressa do que o motor desenha. Enquanto um pedido vai e vem, os movimentos juntam-se e seguem todos
// no pedido seguinte: ao desenhar à mão livre nenhum ponto se perde; ao passar sem carregar só interessa o último.
import type { Evento } from "./tipos";

export function juntar(espera: Evento[], e: Evento): Evento[] {
  const ultimo = espera[espera.length - 1];
  return e.t === "passa" && ultimo?.t === "passa" ? [...espera.slice(0, -1), e] : [...espera, e];
}

/** Cada movimento vai com a vista em que se fez: se ela mudar entretanto, o clique não muda de sítio. */
export function criarPonteiro<V>(mandar: (eventos: Evento[], vista: V) => Promise<void>) {
  type Passo = { eventos: Evento[]; vista: V } | { fazer: () => void };
  const espera: Passo[] = [];
  let aMandar: Promise<void> | null = null;
  const volta = async () => {
    try {
      for (let p = espera.shift(); p; p = espera.shift()) {
        if ("fazer" in p) p.fazer();
        else await mandar(p.eventos, p.vista);
      }
    } finally {
      aMandar = null; // no mesmo instante em que a espera se esgota
    }
  };
  return {
    por(e: Evento, vista: V) {
      const ultimo = espera[espera.length - 1];
      if (ultimo && "eventos" in ultimo && ultimo.vista === vista) ultimo.eventos = juntar(ultimo.eventos, e);
      else espera.push({ eventos: [e], vista });
      return (aMandar ??= volta());
    },
    /** Na ordem em que se pediu: depois do que o rato já fez, e antes do que ele fizer a seguir. */
    depois<T>(f: () => Promise<T>): Promise<T> {
      if (!aMandar) return f();
      return new Promise<T>((ok, nao) => espera.push({ fazer: () => void f().then(ok, nao) }));
    },
    /** Até o motor ter visto tudo o que o rato fez. */
    emDia: () => aMandar ?? Promise.resolve(),
  };
}
