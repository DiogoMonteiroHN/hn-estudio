// Tokens do tema, para quem precisa das cores fora do CSS (ex.: a Capa, desenhada em canvas).
// Os mesmos valores estão em tema.css — mudar nos dois sítios.

export type NomeTema = "claro" | "escuro";

/** Cores da marca Hit Nails (Manual de Marca). Não mudam com o tema. */
export const marca = {
  rosa: "#E60F7D",
  rosaClaro: "#FBB3CB",
  rosaPalido: "#FFE3EC",
  tinta: "#17171C",
  branco: "#FFFFFF",
} as const;

export const letra = '"Montserrat", "Segoe UI", system-ui, sans-serif';

/**
 * Só tem valor depois de a pessoa carregar no botão do tema. A chave antiga (`hn-estudio.tema`) não serve: gravava o tema
 * do Windows em cada arranque, como se tivesse sido escolhido.
 */
const CHAVE = "hn-estudio.tema-escolhido";

/** Claro, a não ser que neste computador se tenha escolhido o escuro. Não segue o tema do Windows. */
export function temaInicial(): NomeTema {
  try {
    return localStorage.getItem(CHAVE) === "escuro" ? "escuro" : "claro";
  } catch {
    return "claro";
  }
}

export function aplicarTema(tema: NomeTema) {
  document.documentElement.dataset.tema = tema;
}

/** A escolha da pessoa: aplica-se e fica guardada neste computador. */
export function escolherTema(tema: NomeTema) {
  aplicarTema(tema);
  try {
    localStorage.setItem(CHAVE, tema);
  } catch {
    /* fica só nesta sessão */
  }
}
