// O que o ecrã das Marcas decide sozinho: secções, procura, licenças e tamanhos. Sem React nem Tauri, para se poder testar.

/** As secções com ficheiros são as do Hub; «cores» e «voz» são dados. A ordem é a do ecrã. */
export const SECCOES = ["logotipos", "cores", "fontes", "icones", "padroes", "manual", "voz", "videos", "musica", "fotografias", "modelos", "mockups", "medidas"] as const;
export type Seccao = (typeof SECCOES)[number];
/** Onde o Hub pede ou aceita uma licença. */
const COM_LICENCA = ["fontes", "musica", "videos", "fotografias"];

export interface Ficheiro {
  id: string;
  seccao: string;
  nome: string;
  uso: string | null;
  formato: string;
  tamanho: number | null;
  /** A página no Drive; sem ela o registo é só uma ligação. */
  no_drive: string | null;
  ligacao: string | null;
  licenca_url: string | null;
  /** AAAA-MM-DD */
  licenca_valida_ate: string | null;
  licenca_nota: string | null;
}
export interface Cor {
  id: string;
  nome: string | null;
  grupo: string | null;
  hex: string | null;
  rgb: string | null;
  cmyk: string | null;
  pantone: string | null;
}
export interface CampoDaVoz { codigo: string; nome: string; texto: string }
export interface Ficha {
  codigo: string;
  nome: string;
  sigla: string | null;
  cor_fundo: string | null;
  cor_letra: string | null;
  voz: CampoDaVoz[];
  cores: Cor[];
  ficheiros: Ficheiro[];
}

export type EstadoDaLicenca = "passou" | "a_acabar" | "valida" | "sem_data" | "falta";
const escrito = (v: string | null) => !!v?.trim();

/** O que o Hub sabe da licença; `null` onde não se aplica. É só um aviso: quem decide se usa é a pessoa. */
export function licenca(f: Ficheiro, hoje = new Date()): EstadoDaLicenca | null {
  const [a, m, d] = (f.licenca_valida_ate ?? "").split("-").map(Number);
  if (a && m && d) {
    const dias = Math.round((Date.UTC(a, m - 1, d) - Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate())) / 86_400_000);
    return dias < 0 ? "passou" : dias <= 30 ? "a_acabar" : "valida";
  }
  if (!COM_LICENCA.includes(f.seccao)) return null;
  return escrito(f.licenca_url) || escrito(f.licenca_nota) ? "sem_data" : "falta";
}
/** As que se dizem antes de descarregar. */
export const porConfirmar = (f: Ficheiro, hoje = new Date()) => ["passou", "falta"].includes(licenca(f, hoje) ?? "");

const simples = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Todas as palavras têm de lá estar, sem ligar a acentos nem a maiúsculas. */
export function condiz(procura: string, ...onde: (string | null)[]) {
  const texto = simples(onde.filter(Boolean).join(" "));
  return simples(procura).split(/\s+/).every((p) => texto.includes(p));
}

export interface Filtros { procura: string; seccao: Seccao | null; formato: string | null }
export const SEM_FILTROS: Filtros = { procura: "", seccao: null, formato: null };

/** Uma secção que este editor não conheça (nova no Hub) mostra-se na mesma, no fim. */
export const ordemDaSeccao = (s: string) => { const i = SECCOES.indexOf(s as Seccao); return i < 0 ? SECCOES.length : i; };

export function filtrar(ficha: Ficha, f: Filtros) {
  const da = (s: string) => f.seccao === null || f.seccao === s;
  const seccoes = [...new Set(ficha.ficheiros.map((x) => x.seccao))].sort((a, b) => ordemDaSeccao(a) - ordemDaSeccao(b));
  return {
    // Um formato é de ficheiros: com ele escolhido, as cores e a voz não entram.
    cores: da("cores") && !f.formato ? ficha.cores.filter((c) => condiz(f.procura, c.nome, c.hex, c.rgb, c.cmyk, c.pantone)) : [],
    voz: da("voz") && !f.formato ? ficha.voz.filter((v) => condiz(f.procura, v.nome, v.texto)) : [],
    porSeccao: seccoes.filter(da)
      .map((s) => ({ seccao: s, ficheiros: ficha.ficheiros.filter((x) => x.seccao === s && (!f.formato || x.formato === f.formato) && condiz(f.procura, x.nome, x.uso, x.formato)) }))
      .filter((s) => s.ficheiros.length > 0),
  };
}

/** Quantas coisas tem cada secção, para os botões dos filtros. */
export function contagens(ficha: Ficha): Record<string, number> {
  const c: Record<string, number> = { cores: ficha.cores.length, voz: ficha.voz.length };
  for (const f of ficha.ficheiros) c[f.seccao] = (c[f.seccao] ?? 0) + 1;
  return c;
}

/** Os formatos que há na secção escolhida, por ordem alfabética. */
export const formatosDe = (ficha: Ficha, seccao: string | null) =>
  [...new Set(ficha.ficheiros.filter((f) => !seccao || f.seccao === seccao).map((f) => f.formato))].sort();

export const descarregaveis = (fs: Ficheiro[]) => fs.filter((f) => f.no_drive);

export function tamanho(bytes: number, lingua: string): string {
  const [v, u] = bytes >= 1e9 ? [bytes / 2 ** 30, "GB"] : bytes >= 1e6 ? [bytes / 2 ** 20, "MB"] : [Math.max(bytes > 0 ? 1 : 0, bytes / 1024), "KB"];
  return `${new Intl.NumberFormat(lingua, { maximumFractionDigits: u === "KB" ? 0 : 1 }).format(v)} ${u}`;
}
/** A soma do que se sabe; «+» quando falta saber o tamanho de algum. */
export const tamanhoDe = (fs: Ficheiro[], lingua: string) =>
  tamanho(fs.reduce((s, f) => s + (f.tamanho ?? 0), 0), lingua) + (fs.some((f) => f.tamanho === null) ? "+" : "");

export function data(aaaammdd: string, lingua: string): string {
  const [a, m, d] = aaaammdd.split("-").map(Number);
  return new Intl.DateTimeFormat(lingua, { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(a, m - 1, d)));
}

/** `#RRGGBB` para pintar, ou `null` se o que está no Hub não é uma cor. */
export function paraPintar(hex: string | null): string | null {
  const h = hex?.trim().replace(/^#/, "") ?? "";
  return /^[0-9a-f]{6}$/i.test(h) ? `#${h}` : null;
}
export const VALORES = [["HEX", "hex"], ["RGB", "rgb"], ["CMYK", "cmyk"], ["Pantone", "pantone"]] as const;
/** As cores em texto, uma por linha; só os valores que o Hub tem. */
export const coresEmTexto = (cores: Cor[]) =>
  cores.map((c) => [c.nome?.trim(), ...VALORES.map(([tipo, k]) => (escrito(c[k]) ? `${tipo} ${c[k]!.trim()}` : null))].filter(Boolean).join(" · ")).join("\n");

export type Vista = "imagem" | "letra" | "nada";
/** Como se mostra um ficheiro. De um som ou de um ZIP não há imagem: nem se pede. */
export function vistaDe(f: Ficheiro): Vista {
  if (!f.no_drive) return "nada";
  if (["TTF", "OTF", "WOFF", "WOFF2"].includes(f.formato)) return "letra";
  return ["WAV", "MP3", "M4A", "AAC", "OGG", "FLAC", "AIFF", "AIF", "ZIP", "RAR", "7Z", "?"].includes(f.formato) ? "nada" : "imagem";
}

/** O que o Estúdio pode abrir no navegador (o mesmo âmbito de capabilities/default.json); o resto copia-se. */
export const abreNoNavegador = (url: string) => /^https:\/\/(drive\.google\.com|hub\.hnhitnails\.com)\//.test(url);
