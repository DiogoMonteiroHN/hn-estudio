// O que o ecrã da Biblioteca decide sozinho: tipos, ordem, procura e onde cada ficheiro se abre. Sem React nem Tauri.
import { condiz } from "../marcas/dados.ts";

/** Como a parte Rust o dá (src-tauri/src/hub/biblioteca.rs). */
export interface Item {
  id: string;
  nome: string;
  especie: "pasta" | "ficheiro" | "do_google" | "atalho";
  mime: string;
  /** `PNG`, `MP4`… ou `?`. */
  formato: string;
  tamanho: number | null;
  criado: string | null;
  modificado: string | null;
  no_drive: string;
  /** As pastas até lá, a partir da que se está a ver. */
  caminho: string[];
  /** A pasta onde está. */
  pai: string;
}

export const TIPOS = ["imagem", "vetor", "video", "som", "documento", "outro"] as const;
export type Tipo = (typeof TIPOS)[number];

/** O que cada módulo abre. As listas são as deles; testes/biblioteca.test.ts confere que não se afastam. */
const NA_FOTO = ["JPG", "JPEG", "PNG", "WEBP", "PSD", "PSB"];
const NO_VETOR = ["SVG", "AI", "EPS", "PDF"];
const NO_VETOR_COLOCAR = [...NO_VETOR, "PNG", "JPG", "JPEG", "WEBP"];
const NO_VIDEO = ["MP4", "MOV", "MXF", "M4V", "MTS"];
const SOM_NO_VIDEO = ["WAV", "MP3", "M4A", "AAC", "FLAC"];
export type Modulo = "foto" | "vetor" | "video";

export function moduloDe(i: Item): Modulo | null {
  if (i.especie !== "ficheiro") return null;
  if (NA_FOTO.includes(i.formato)) return "foto";
  if (NO_VETOR.includes(i.formato)) return "vetor";
  return NO_VIDEO.includes(i.formato) || SOM_NO_VIDEO.includes(i.formato) ? "video" : null;
}
/** No trabalho que já está aberto na Foto ou no Vetor. */
export const colocaSe = (i: Item, em: "foto" | "vetor") => i.especie === "ficheiro" && (em === "foto" ? NA_FOTO : NO_VETOR_COLOCAR).includes(i.formato);

const OUTRAS_IMAGENS = ["GIF", "TIF", "TIFF", "HEIC", "BMP", "AVIF", "ARW", "CR2", "NEF", "DNG"];
const OUTROS_VIDEOS = ["AVI", "MKV", "WEBM", "MPG", "MPEG", "WMV"];
const OUTROS_SONS = ["OGG", "AIFF", "AIF", "WMA"];
const DOCUMENTOS = ["DOC", "DOCX", "XLS", "XLSX", "PPT", "PPTX", "TXT", "CSV", "RTF", "ODT", "ODS", "ODP", "MD"];
/** Pelo formato e, quando ele não diz, pelo que o Drive sabe. */
export function tipoDe(i: Item): Tipo {
  if (i.especie === "do_google") return "documento";
  if (i.especie !== "ficheiro") return "outro";
  const m = moduloDe(i);
  if (m === "vetor") return "vetor";
  if (m === "foto" || OUTRAS_IMAGENS.includes(i.formato)) return "imagem";
  if (SOM_NO_VIDEO.includes(i.formato) || OUTROS_SONS.includes(i.formato)) return "som";
  if (m === "video" || OUTROS_VIDEOS.includes(i.formato)) return "video";
  if (DOCUMENTOS.includes(i.formato)) return "documento";
  const doDrive = { image: "imagem", video: "video", audio: "som", text: "documento" } as const;
  return doDrive[i.mime.split("/")[0] as keyof typeof doDrive] ?? "outro";
}
/** De um som ou de um ZIP não há imagem: nem se pede. */
export const temImagem = (i: Item) => i.especie === "do_google" || (i.especie === "ficheiro" && !["som", "outro"].includes(tipoDe(i)));

export const ORDENS = ["nome", "recentes", "antigos", "maiores", "tipo"] as const;
export type Ordem = (typeof ORDENS)[number];

export function ordenar(itens: Item[], ordem: Ordem, lingua: string): Item[] {
  // «Foto 2» vem antes de «Foto 10».
  const letras = new Intl.Collator(lingua, { numeric: true, sensitivity: "base" });
  const nome = (a: Item, b: Item) => letras.compare(a.nome, b.nome) || letras.compare(a.caminho.join("/"), b.caminho.join("/"));
  const quando = (i: Item) => Date.parse(i.modificado ?? "") || 0;
  const por: Record<Ordem, (a: Item, b: Item) => number> = {
    nome: () => 0,
    recentes: (a, b) => quando(b) - quando(a),
    // Sem data vai para o fim, e não para o princípio.
    antigos: (a, b) => (quando(a) || Infinity) - (quando(b) || Infinity) || 0,
    maiores: (a, b) => (b.tamanho ?? -1) - (a.tamanho ?? -1),
    tipo: (a, b) => TIPOS.indexOf(tipoDe(a)) - TIPOS.indexOf(tipoDe(b)) || a.formato.localeCompare(b.formato),
  };
  return [...itens].sort((a, b) => por[ordem](a, b) || nome(a, b));
}

export interface Filtros { procura: string; tipo: Tipo | null }
export function filtrar(pastas: Item[], ficheiros: Item[], f: Filtros) {
  const nome = (i: Item) => condiz(f.procura, i.nome);
  const achados = ficheiros.filter(nome);
  const conta = Object.fromEntries(TIPOS.map((t) => [t, 0])) as Record<Tipo, number>;
  for (const i of achados) conta[tipoDe(i)]++;
  // Um tipo é de ficheiros: com ele escolhido, as pastas não entram.
  return { pastas: f.tipo ? [] : pastas.filter(nome), ficheiros: f.tipo ? achados.filter((i) => tipoDe(i) === f.tipo) : achados, conta, total: achados.length };
}

/** O que se pede para descarregar: sem o que já vai dentro de uma pasta também escolhida. */
export function semRepetidos(escolhidos: Item[], pastas: Item[]): Item[] {
  const pai = new Map([...pastas, ...escolhidos].map((p) => [p.id, p.pai]));
  const levadas = new Set(escolhidos.filter((i) => i.especie === "pasta").map((i) => i.id));
  return escolhidos.filter((i) => {
    const vistos = new Set<string>();
    for (let p: string | undefined = i.pai; p && !vistos.has(p); p = pai.get(p)) {
      if (levadas.has(p) && p !== i.id) return false;
      vistos.add(p);
    }
    return true;
  });
}
/** Uma pasta aberta: `id` é `null` na primeira, a do Marketing. */
export interface Passo { id: string | null; nome: string }
/** O caminho até uma pasta encontrada mais abaixo, a partir da que se está a ver. */
export function trilhoAte(pasta: Item, pastas: Item[], ate: Passo[]): Passo[] {
  const porId = new Map(pastas.map((p) => [p.id, p]));
  const meio: Passo[] = [];
  for (let p: Item | undefined = pasta; p && meio.length < 100; p = porId.get(p.pai)) meio.unshift({ id: p.id, nome: p.nome });
  return [...ate, ...meio];
}
/** Parou-se a meio das subpastas: o que se leu delas, sem perder o que já se via na pasta. */
export function comAPasta<T extends { pastas: Item[]; ficheiros: Item[] }>(percurso: T, lida: { pastas: Item[]; ficheiros: Item[] }): T {
  const junta = (a: Item[], b: Item[]) => { const ha = new Set(a.map((i) => i.id)); return [...a, ...b.filter((i) => !ha.has(i.id))]; };
  return { ...percurso, pastas: junta(percurso.pastas, lida.pastas), ficheiros: junta(percurso.ficheiros, lida.ficheiros) };
}
/** O que continua escolhido depois de ler outra vez. Com a lista incompleta, não se larga o que nela falta. */
export function aindaEscolhidos(marcados: Map<string, Item>, lista: Item[], completa: boolean): Map<string, Item> {
  const ha = new Map(lista.map((i) => [i.id, i]));
  return new Map([...marcados].flatMap(([id, i]) => (ha.has(id) || !completa ? [[id, ha.get(id) ?? i] as const] : [])));
}
/** Só isto se descarrega: um documento do Google e um atalho não são ficheiros. */
export const descarregaSe = (i: Item) => i.especie === "pasta" || i.especie === "ficheiro";

export interface PorVer { id: string; caminho: string[]; codigo: string }
interface Feito { id: string; nome: string; como: string; erro: { codigo: string } | null }
const SEM_REMEDIO = ["nao_existe", "so_no_drive"];
/** O que vale a pena repetir, e a pasta onde cada um fica: o mesmo sítio da primeira vez. */
export function osQueFaltam(ficheiros: Feito[], porVer: PorVer[]): { id: string; dentro: string }[] {
  const f = ficheiros.filter((r) => r.como === "parado" || (r.como === "falhou" && !SEM_REMEDIO.includes(r.erro?.codigo ?? "")));
  // Uma lista cheia dava outra vez os mesmos cem.
  const p = porVer.filter((v) => v.codigo !== "cortada" && !SEM_REMEDIO.includes(v.codigo));
  return [...f.map((r) => ({ id: r.id, dentro: r.nome.split(/[\\/]/).slice(0, -1).join("/") })), ...p.map((v) => ({ id: v.id, dentro: v.caminho.slice(0, -1).join("/") }))];
}

export function dataEHora(iso: string | null, lingua: string): string | null {
  const d = new Date(iso ?? "");
  return iso && !Number.isNaN(d.getTime()) ? new Intl.DateTimeFormat(lingua, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d) : null;
}
