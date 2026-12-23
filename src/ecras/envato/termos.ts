// Envato · O que se propõe procurar em cada objectivo de vídeo, e o que nunca se gera com IA. Só funções puras.
import type { Uso } from "./api";

/** O nome é o que o Davi lê; o texto, em inglês, é o que se procura: o catálogo deles está em inglês. */
interface Termo {
  nome: string;
  texto: string;
}
type Termos = Partial<Record<Uso, Termo[]>>;
const t = (nome: string, texto: string): Termo => ({ nome, texto });

const PASSAGEM = t("Passagem", "whoosh transition");
const TOQUE = t("Toque suave", "soft click");
const SINO = t("Brilho", "sparkle chime");
const DESFOCADO = t("Luzes desfocadas", "soft bokeh lights background");
const TECIDO = t("Tecido suave", "soft fabric waves background");

const POR_OBJECTIVO: Record<string, Termos> = {
  tecnica: { musica: [t("Calma e limpa", "calm minimal background"), t("Lo-fi suave", "soft lofi")], efeito: [TOQUE, PASSAGEM], video: [DESFOCADO, TECIDO], imagem: [t("Mesa clara", "clean white desk background")] },
  produto: { musica: [t("Elegante", "elegant fashion"), t("Moderna", "modern upbeat")], efeito: [SINO, PASSAGEM], video: [DESFOCADO, t("Água em câmara lenta", "water ripples slow motion")], imagem: [t("Mármore claro", "white marble texture")] },
  falar: { musica: [t("Discreta", "subtle background corporate"), t("Acústica leve", "light acoustic")], efeito: [t("Aparecer texto", "pop up text"), PASSAGEM], video: [t("Cidade ao fim do dia", "city evening ambience")], imagem: [t("Parede clara", "plain wall texture")] },
  aula: { musica: [t("Muito discreta", "ambient study background")], efeito: [t("Mudança de assunto", "soft notification"), TOQUE], video: [t("Fundo de abertura", "abstract soft background")], imagem: [t("Fundo de caderno", "notebook paper texture")] },
  promocao: { musica: [t("Energia", "energetic upbeat promo"), t("Inspiradora", "inspiring uplifting")], efeito: [t("Impacto", "impact hit"), PASSAGEM], video: [t("Confetes", "confetti falling")], imagem: [t("Fundo de festa", "party background")] },
  evento: { musica: [t("Festa", "party dance"), t("Alegre", "happy celebration")], efeito: [t("Palmas", "applause crowd"), PASSAGEM], video: [t("Luzes de palco", "stage lights ambience"), t("Confetes", "confetti falling")], imagem: [t("Luzes de festa", "festive lights background")] },
  testemunho: { musica: [t("Emotiva", "emotional piano"), t("Esperançosa", "hopeful warm")], efeito: [PASSAGEM], video: [t("Luz da manhã", "morning sunlight window")], imagem: [t("Janela com luz", "sunlight window background")] },
  humor: { musica: [t("Divertida", "funny quirky"), t("Comédia", "comedy pizzicato")], efeito: [t("Cómico", "cartoon boing"), t("Disco riscado", "record scratch")], video: [t("Céu a correr", "clouds time lapse")], imagem: [t("Fundo de banda desenhada", "comic burst background")] },
  aviso: { musica: [t("Neutra", "neutral corporate")], efeito: [t("Aviso", "notification bell")], video: [t("Fundo simples", "simple gradient background")], imagem: [t("Fundo simples", "simple gradient background")] },
};
const DE_TODOS: Termos = {
  musica: [t("Calma", "calm background"), t("Alegre", "happy upbeat")],
  efeito: [PASSAGEM, TOQUE],
  video: [DESFOCADO, t("Natureza calma", "calm nature landscape")],
  imagem: [t("Textura clara", "light texture background")],
};
/** O que se propõe procurar para este vídeo. Sem objectivo definido, o que serve a todos. */
export const termosPara = (objectivo: string, uso: Uso): Termo[] => POR_OBJECTIVO[objectivo]?.[uso] ?? DE_TODOS[uso] ?? [];

/**
 * O que nunca se gera em imagem ou vídeo: filma-se (regra do Diogo). A mesma lista está no Hub, que é quem manda
 * (`_shared/editorEnvato.ts`); aqui avisa-se antes de pedir. São palavras: trava o engano, não a má vontade.
 */
const NUNCA: [string, RegExp][] = [
  ["unhas", /\b(unhas?|nails?|manicur\w*|pedicur\w*|verniz(es)?|gelinho|polish|cuticul\w*)\b/],
  ["produto", /\b(produtos?|products?|frascos?|bottles?|embalage(m|ns)|packaging|rotulos?|labels?|swatch(es)?|hit ?nails?|belessa)\b/],
  ["resultado", /\b(resultados?|results?|antes e depois|before and after)\b/],
  ["cor", /\b(cor|cores|colou?rs?|tom de|tons de)\b/],
  ["pessoas", /\b(pessoas?|people|persons?|mulher(es)?|wom[ae]n|home(m|ns)|m[ae]n|raparigas?|girls?|rapaz(es)?|boys?|criancas?|child(ren)?|bebes?|bab(y|ies)|clientes?|modelos?|models?|formadoras?|caras?|faces?|rostos?|maos?|hands?|dedos?|fingers?|retratos?|portraits?|selfies?|celebridades?|influencers?)\b/],
];
export function nuncaSeGera(uso: Uso, texto: string): string | null {
  if (uso !== "imagem" && uso !== "video") return null;
  const limpo = texto.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return NUNCA.find(([, r]) => r.test(limpo))?.[0] ?? null;
}
export const porqueNaoSeGera = (que: string) => `Aqui não se gera nada com ${que === "cor" ? "cor pedida" : que}: isso filma-se. A IA serve só para ambiente (neve, luzes, texturas, paisagens).`;

const creditos = (n: number) => `${String(n).replace(".", ",")} ${n === 1 ? "crédito" : "créditos"}`;
/** O que se diz antes de gerar. */
export function fraseDoCusto(c: { creditos: number | null; restam: number | null } | null): { texto: string; chega: boolean } {
  const restam = c?.restam ?? null;
  if (c?.creditos == null) {
    const antes = "Gerar gasta créditos da tua conta Envato. Quantos, ela não disse.";
    return { texto: restam === null ? antes : `${antes} Tens ${creditos(restam)}.`, chega: restam === null || restam > 0 };
  }
  if (restam !== null && restam < c.creditos) return { texto: `Isto custa ${creditos(c.creditos)} e só tens ${creditos(restam)}.`, chega: false };
  return { texto: `Gasta ${creditos(c.creditos)} da tua conta Envato.${restam === null ? "" : ` Ficas com ${String(restam - c.creditos).replace(".", ",")}.`}`, chega: true };
}
export const fraseDoGasto = (n: number | null) => (n === null ? "" : ` Gastou ${creditos(n)}.`);

/** O formato do vídeo onde vai entrar, para uma imagem ou um vídeo gerado não vir deitado num Reel. */
export type Formato = "9:16" | "16:9" | "1:1";
export const formatoDe = (d: { largura: number; altura: number }): Formato => (d.altura > d.largura ? "9:16" : d.altura < d.largura ? "16:9" : "1:1");
