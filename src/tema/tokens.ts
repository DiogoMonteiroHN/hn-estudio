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

const CHAVE = "hn-estudio.tema";

/** Tema guardado neste computador; sem escolha, segue o do Windows. */
export function temaInicial(): NomeTema {
  try {
    const guardado = localStorage.getItem(CHAVE);
    if (guardado === "claro" || guardado === "escuro") return guardado;
  } catch {
    /* sem armazenamento: segue o sistema */
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "escuro" : "claro";
}

export function aplicarTema(tema: NomeTema) {
  document.documentElement.dataset.tema = tema;
  try {
    localStorage.setItem(CHAVE, tema);
  } catch {
    /* fica só nesta sessão */
  }
}
