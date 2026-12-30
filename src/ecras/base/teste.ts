// Ganchos para os testes ponta a ponta (e2e/). Não mudam nada para quem usa a app:
// - window.__hnErros: erros de JavaScript e console.error desde o arranque (o WebView2 não dá
//   os registos da consola ao WebDriver, por isso recolhem-se aqui);
// - window.__hnTeste.vetor(): a vista do Vetor e se o motor tem o que fazer, para o rato dos testes saber onde carrega; .vetorFeito() espera
//   que o motor acabe o que se lhe pediu; .vetorAbrir: o ficheiro que «Trazer um ficheiro» abre em vez da janela do sistema; .vetorSemMemoria: porque
//   é que as telas não passam pela memória partilhada. Os da Página são iguais (pagina, paginaFeito, paginaAbrir, paginaSemMemoria);
// - window.__hnTeste.ir(ecra, peca?), .ecra() («montar/cor») e .tema(nome): navegar e mudar o tema sem depender de cliques.

import type { NomeTema } from "../../tema/tokens";
import type { PecaNaFila } from "./tipos";

declare global {
  interface Window {
    __hnErros?: string[];
    __hnTeste?: { ir: (ecra: string, peca?: PecaNaFila | null) => void; tema: (t: NomeTema) => void; ecra: () => string; vetor?: () => unknown; vetorFeito?: () => Promise<void>; vetorAbrir?: string | null; vetorSemMemoria?: string; pagina?: () => unknown; paginaFeito?: () => Promise<void>; paginaAbrir?: string | null; paginaSemMemoria?: string };
  }
}

export function recolherErros() {
  if (window.__hnErros) return;
  const erros: string[] = [];
  window.__hnErros = erros;
  const original = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    erros.push(args.map((a) => (a instanceof Error ? a.message : String(a))).join(" "));
    original(...args);
  };
  window.addEventListener("error", (e) => erros.push(`erro: ${e.message} ${String((e.error as Error | undefined)?.stack ?? "").split("\n").slice(1, 4).join(" ")}`));
  window.addEventListener("unhandledrejection", (e) => erros.push(`promessa rejeitada: ${String(e.reason)}`));
}

export function exporNavegacao(ir: (ecra: string, peca?: PecaNaFila | null) => void, tema: (t: NomeTema) => void, ecra: () => string) {
  window.__hnTeste = { ...window.__hnTeste, ir, tema, ecra };
}
