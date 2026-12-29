// O rato anda mais depressa do que o motor desenha. Enquanto um pedido vai e vem, os movimentos juntam-se e seguem todos
// no pedido seguinte: ao desenhar à mão livre nenhum ponto se perde; ao passar sem carregar só interessa o último.
import type { Evento } from "./tipos";

export function juntar(espera: Evento[], e: Evento): Evento[] {
  const ultimo = espera[espera.length - 1];
  return e.t === "passa" && ultimo?.t === "passa" ? [...espera.slice(0, -1), e] : [...espera, e];
}

export function criarPonteiro(mandar: (eventos: Evento[]) => Promise<void>) {
  let espera: Evento[] = [];
  let aMandar: Promise<void> | null = null;
  const volta = async () => {
    try {
      while (espera.length) {
        const agora = espera;
        espera = [];
        await mandar(agora);
      }
    } finally {
      aMandar = null; // no mesmo instante em que a espera se esgota
    }
  };
  return {
    por(e: Evento) {
      espera = juntar(espera, e);
      return (aMandar ??= volta());
    },
    /** Até o motor ter visto tudo o que o rato fez. */
    emDia: () => aMandar ?? Promise.resolve(),
  };
}
