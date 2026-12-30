// A ligação do módulo Marcas à parte Rust (src-tauri/src/hub/marcas.rs), e a descarga: uma de cada vez, e continua a contar
// enquanto se anda pelos outros módulos.
import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { descarregaveis, porConfirmar, type Ficha, type Ficheiro } from "./dados";

export interface MarcaResumida {
  codigo: string;
  nome: string;
  sigla: string | null;
  cor_fundo: string | null;
  cor_letra: string | null;
  contas: string | null;
  cores: (string | null)[];
  seccoes_com_ficheiros: string[];
  licencas_a_caducar: number;
  licencas_caducadas: number;
}
export interface Erro { codigo: string; detalhe: string }
/** Uma falha que não venha com código (da ponte do Tauri, por exemplo) conta como erro do Hub, com o texto dela. */
export const lerErro = (e: unknown): Erro =>
  e && typeof e === "object" && "codigo" in e ? (e as Erro) : { codigo: "hub", detalhe: e instanceof Error ? e.message : String(e) };

export const lerLista = () => invoke<MarcaResumida[]>("hub_marcas_lista");
export const lerFicha = (codigo: string) => invoke<Ficha>("hub_marcas_ficha", { codigo });
export const lerAmostra = async (id: string) => new Uint8Array(await invoke<ArrayBuffer | number[]>("hub_marcas_amostra", { id }));
export const abrirPasta = (pasta: string) => invoke<void>("capa_abrir_pasta", { pasta });

// ── A descarga ──

export type SeExistir = "substituir" | "outro_nome" | "saltar";
export interface Resultado { id: string; nome: string; como: "descarregado" | "saltado" | "falhou" | "parado"; erro: Erro | null }
type Fim = { tipo: "ja_existem"; nomes: string[] } | { tipo: "acabou"; pasta: string; ficheiros: Resultado[] };

interface Pedido {
  marca: { codigo: string; nome: string };
  ficheiros: Ficheiro[];
  /** Vários vão para <marca>/<secção>; um só vai directo. Ao repetir os que faltam, vale o que foi da primeira vez. */
  subpasta: string | null;
  seccoes: Record<string, string>;
  tituloDaPasta: string;
  pasta?: string;
  /** Ao repetir os que faltam: os nomes que os outros desta descarga já têm, para nenhum lhes ficar com o lugar. */
  ocupados?: string[];
}
export type Descarga =
  | { fase: "licencas"; pedido: Pedido; ficheiros: Ficheiro[] }
  | { fase: "existem"; pedido: Pedido; nomes: string[] }
  | { fase: "a_correr"; pedido: Pedido; id: string; feitos: number; bytes: number; bytesTotal: number | null; aParar: boolean }
  | { fase: "acabou"; pedido: Pedido; pasta: string; ficheiros: Resultado[] }
  | { fase: "erro"; pedido: Pedido; erro: Erro }
  | null;

let descarga: Descarga = null;
const ouvintes = new Set<() => void>();
function mudar(d: Descarga) {
  descarga = d;
  ouvintes.forEach((f) => f());
}
export const useDescarga = () => useSyncExternalStore((f) => (ouvintes.add(f), () => void ouvintes.delete(f)), () => descarga);

/** Enquanto uma corre, ou espera por uma resposta, não começa outra. */
export const ocupada = (d: Descarga) => d !== null && d.fase !== "acabou" && d.fase !== "erro";

export function pedirDescarga(p: Omit<Pedido, "subpasta" | "pasta" | "ocupados">) {
  const ficheiros = descarregaveis(p.ficheiros);
  if (ocupada(descarga) || ficheiros.length === 0) return;
  const pedido: Pedido = { ...p, ficheiros, subpasta: ficheiros.length > 1 ? p.marca.nome : null };
  const avisar = ficheiros.filter((f) => porConfirmar(f));
  if (avisar.length) mudar({ fase: "licencas", pedido, ficheiros: avisar });
  else void escolherPasta(pedido);
}

export async function escolherPasta(pedido: Pedido) {
  mudar(null);
  try {
    const pasta = await open({ directory: true, multiple: false, title: pedido.tituloDaPasta });
    if (typeof pasta === "string" && !ocupada(descarga)) await correr({ ...pedido, pasta });
  } catch (e) {
    mudar({ fase: "erro", pedido, erro: lerErro(e) });
  }
}

export async function correr(pedido: Pedido, seExistir: SeExistir | null = null) {
  const id = crypto.randomUUID();
  mudar({ fase: "a_correr", pedido, id, feitos: 0, bytes: 0, bytesTotal: null, aParar: false });
  let deixar = () => {};
  try {
    deixar = await listen<{ descarga_id: string; feitos: number; bytes: number; bytes_total: number | null }>("hub://marcas-descarga", ({ payload: p }) => {
      if (p.descarga_id === id && descarga?.fase === "a_correr") mudar({ ...descarga, feitos: p.feitos, bytes: p.bytes, bytesTotal: p.bytes_total });
    });
    const fim = await invoke<Fim>("hub_marcas_descarregar", {
      pedido: { descarga_id: id, codigo: pedido.marca.codigo, ids: pedido.ficheiros.map((f) => f.id), ocupados: pedido.ocupados ?? [], pasta: pedido.pasta, subpasta: pedido.subpasta, seccoes: pedido.seccoes, se_existir: seExistir },
    });
    mudar(fim.tipo === "ja_existem" ? { fase: "existem", pedido, nomes: fim.nomes } : { fase: "acabou", pedido, pasta: fim.pasta, ficheiros: fim.ficheiros });
  } catch (e) {
    mudar({ fase: "erro", pedido, erro: lerErro(e) });
  } finally {
    deixar();
  }
}

export function pararDescarga() {
  if (descarga?.fase !== "a_correr") return;
  mudar({ ...descarga, aParar: true });
  void invoke("hub_marcas_parar", { descargaId: descarga.id }).catch(() => undefined);
}
export const fecharDescarga = () => mudar(null);

/** Repete só os que faltam, para a mesma pasta. */
export function repetirOsQueFaltam(d: Descarga) {
  const ficheiros = osQueFaltam(d);
  if (d?.fase !== "acabou" || !ficheiros.length) return;
  const dados = d.ficheiros.filter((r) => r.como === "descarregado" || r.como === "saltado").map((r) => r.nome);
  void correr({ ...d.pedido, pasta: d.pasta, ficheiros, ocupados: [...(d.pedido.ocupados ?? []), ...dados] });
}

/** Os que falharam ou ficaram por fazer e que vale a pena repetir. */
export function osQueFaltam(d: Descarga): Ficheiro[] {
  if (d?.fase !== "acabou") return [];
  const faltam = new Set(d.ficheiros.filter((r) => r.como === "parado" || (r.como === "falhou" && !["nao_existe", "so_ligacao"].includes(r.erro?.codigo ?? ""))).map((r) => r.id));
  return d.pedido.ficheiros.filter((f) => faltam.has(f.id));
}

// ── Miniaturas ──

const MEMORIA = 60 * 2 ** 20;
/** As imagens lidas do Drive, para voltar a mostrar sem as pedir outra vez. Serve também à Biblioteca. */
export function criarAmostras(ler: (id: string) => Promise<Uint8Array>) {
  /** No máximo quatro pedidos ao Drive de cada vez; os outros esperam. */
  const fila: (() => void)[] = [];
  let aPedir = 0;
  /** O que já se leu, para voltar a mostrar ao mudar de filtro. Acima deste tamanho largam-se as mais antigas. */
  const lidas = new Map<string, Promise<Uint8Array>>();
  const tamanhos = new Map<string, number>();
  function amostra(id: string): Promise<Uint8Array> {
    const ja = lidas.get(id);
    if (ja) return ja;
    const p = new Promise<void>((vez) => (aPedir < 4 ? (aPedir++, vez()) : fila.push(vez)))
      .then(() => ler(id))
      .finally(() => { const proximo = fila.shift(); if (proximo) proximo(); else aPedir--; });
    lidas.set(id, p);
    p.then((b) => {
      if (lidas.get(id) !== p) return; // já se esqueceu
      tamanhos.set(id, b.length);
      let total = [...tamanhos.values()].reduce((x, y) => x + y, 0);
      for (const [velha, t] of tamanhos) {
        if (total <= MEMORIA) break;
        total -= t;
        tamanhos.delete(velha);
        lidas.delete(velha);
      }
    }, () => lidas.get(id) === p && lidas.delete(id)); // uma falha pode repetir-se
    return p;
  }
  /** Outra marca, lida outra vez, ou fora do módulo: o que estava em memória larga-se. */
  function esquecer() {
    lidas.clear();
    tamanhos.clear();
  }
  return { amostra, esquecer };
}
export const { amostra, esquecer: esquecerAmostras } = criarAmostras(lerAmostra);
