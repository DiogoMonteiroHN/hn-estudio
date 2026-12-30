// A ligação da Biblioteca à parte Rust (src-tauri/src/hub/biblioteca.rs). Uma tarefa de cada vez (descarregar para uma pasta,
// ou trazer uma cópia para a abrir num módulo), e continua enquanto se anda pelos outros módulos.
import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { criarAmostras, lerErro, type Erro, type Resultado, type SeExistir } from "../marcas/api";
import { osQueFaltam, type Item, type PorVer } from "./dados";

export interface Pasta { id: string; no_drive: string; pastas: Item[]; ficheiros: Item[]; pastas_cortadas: boolean; ficheiros_cortados: boolean }
export interface Percurso { pastas: Item[]; ficheiros: Item[]; por_ver: PorVer[]; parado: boolean }

export const lerPasta = (id: string | null) => invoke<Pasta>("hub_biblioteca_pasta", { id });
const parar = (id: string) => void invoke("hub_biblioteca_parar", { id }).catch(() => undefined);

/** Lê uma pasta com tudo o que tem dentro. `parar()` devolve o que já se tinha lido. */
export function percorrer(id: string | null, avisar: (a: { pastas: number; ficheiros: number }) => void) {
  const procura = crypto.randomUUID();
  const percurso = (async () => {
    const deixar = await listen<{ procura_id: string; pastas: number; ficheiros: number }>("hub://biblioteca-procura", ({ payload: p }) => p.procura_id === procura && avisar(p));
    try {
      return await invoke<Percurso>("hub_biblioteca_percorrer", { procuraId: procura, id });
    } finally {
      deixar();
    }
  })();
  return { percurso, parar: () => parar(procura) };
}

/** A chave leva a data: um ficheiro mudado no Drive pede-se outra vez. */
export const chaveDaImagem = (i: Item, grande = false) => `${i.id} ${i.modificado ?? ""} ${grande ? "grande" : ""}`;
export const { amostra, esquecer: esquecerAmostras } = criarAmostras(async (chave) => {
  const [id, , grande] = chave.split(" ");
  return new Uint8Array(await invoke<ArrayBuffer | number[]>("hub_biblioteca_amostra", { id, grande: grande === "grande" }));
});

// ── A tarefa ──

interface Pedido {
  itens: { id: string; dentro: string }[];
  /** Os nomes que o ecrã conhece, para o que falhou sem se chegar a saber o nome. */
  nomes: Record<string, string>;
  tituloDaPasta: string;
  pasta?: string;
  /** Ao repetir os que faltam: os nomes que os outros desta descarga já têm. */
  ocupados?: string[];
}
type Correr = { id: string; feitos: number; total: number; bytes: number; bytesTotal: number | null; aParar: boolean };
/** O que se faz com a cópia: abrir, pôr no trabalho que estava aberto (o ficheiro dele), ou (vídeo e som) num projecto. */
export type Destino = { em: "foto" | "vetor"; colocar: string | null } | { em: "video"; projecto: string | null };
export type Tarefa =
  | { fase: "existem"; pedido: Pedido; nomes: string[] }
  | ({ fase: "a_correr"; pedido: Pedido } & Correr)
  | { fase: "acabou"; pedido: Pedido; pasta: string; ficheiros: Resultado[]; porVer: PorVer[] }
  | { fase: "erro"; pedido: Pedido; erro: Erro }
  | ({ fase: "a_copiar"; item: Item; destino: Destino } & Correr)
  | { fase: "copiado"; item: Item; destino: Destino; caminho: string }
  | { fase: "a_abrir"; item: Item; destino: Destino }
  | { fase: "nao_abriu"; item: Item; destino: Destino; frase: string | null; erro: Erro | null }
  | null;

let tarefa: Tarefa = null;
const ouvintes = new Set<() => void>();
export function mudar(t: Tarefa) {
  tarefa = t;
  ouvintes.forEach((f) => f());
}
export const useTarefa = () => useSyncExternalStore((f) => (ouvintes.add(f), () => void ouvintes.delete(f)), () => tarefa);
export const fechar = () => mudar(null);
/** Enquanto uma corre, ou espera por uma resposta, não começa outra. */
export const ocupada = (t: Tarefa) => t !== null && !["acabou", "erro", "nao_abriu", "copiado"].includes(t.fase);

const NO_COMECO = { feitos: 0, total: 0, bytes: 0, bytesTotal: null, aParar: false };
async function comAndamento<T>(id: string, f: () => Promise<T>): Promise<T> {
  const deixar = await listen<{ descarga_id: string; feitos: number; total: number; bytes: number; bytes_total: number | null }>("hub://biblioteca-descarga", ({ payload: p }) => {
    if (p.descarga_id === id && (tarefa?.fase === "a_correr" || tarefa?.fase === "a_copiar")) mudar({ ...tarefa, feitos: p.feitos, total: p.total, bytes: p.bytes, bytesTotal: p.bytes_total });
  });
  try {
    return await f();
  } finally {
    deixar();
  }
}

export function descarregar(itens: { id: string; nome: string }[], tituloDaPasta: string) {
  if (ocupada(tarefa) || itens.length === 0) return;
  void escolherPasta({ itens: itens.map((i) => ({ id: i.id, dentro: "" })), nomes: Object.fromEntries(itens.map((i) => [i.id, i.nome])), tituloDaPasta });
}

let aEscolher = false;
export async function escolherPasta(pedido: Pedido) {
  if (aEscolher) return;
  aEscolher = true;
  mudar(null);
  try {
    const pasta = await open({ directory: true, multiple: false, title: pedido.tituloDaPasta });
    if (typeof pasta === "string" && !ocupada(tarefa)) void correr({ ...pedido, pasta });
  } catch (e) {
    mudar({ fase: "erro", pedido, erro: lerErro(e) });
  } finally {
    aEscolher = false;
  }
}

type Fim = ({ tipo: "ja_existem"; nomes: string[] } | { tipo: "acabou"; pasta: string; ficheiros: Resultado[] }) & { por_ver: PorVer[] };
export async function correr(pedido: Pedido, seExistir: SeExistir | null = null) {
  const id = crypto.randomUUID();
  mudar({ fase: "a_correr", pedido, id, ...NO_COMECO });
  try {
    const fim = await comAndamento(id, () =>
      invoke<Fim>("hub_biblioteca_descarregar", { pedido: { descarga_id: id, itens: pedido.itens, ocupados: pedido.ocupados ?? [], pasta: pedido.pasta, se_existir: seExistir } }));
    mudar(fim.tipo === "ja_existem" ? { fase: "existem", pedido, nomes: fim.nomes } : { fase: "acabou", pedido, pasta: fim.pasta, ficheiros: fim.ficheiros, porVer: fim.por_ver });
  } catch (e) {
    mudar({ fase: "erro", pedido, erro: lerErro(e) });
  }
}

/** Repete só os que faltam, para os mesmos sítios. */
export function repetir(t: Extract<Tarefa, { fase: "acabou" }>) {
  const dados = t.ficheiros.filter((r) => r.como === "descarregado" || r.como === "saltado").map((r) => r.nome);
  void correr({ ...t.pedido, pasta: t.pasta, itens: osQueFaltam(t.ficheiros, t.porVer), ocupados: [...(t.pedido.ocupados ?? []), ...dados] });
}

/** Traz uma cópia para este computador. Quem a abre é o ecrã, se ainda lá estiver (Tarefas.tsx). */
export async function copiar(item: Item, destino: Destino) {
  if (ocupada(tarefa) || aEscolher) return;
  const id = crypto.randomUUID();
  mudar({ fase: "a_copiar", item, destino, id, ...NO_COMECO });
  try {
    const { caminho } = await comAndamento(id, () => invoke<{ caminho: string | null }>("hub_biblioteca_copiar", { descargaId: id, id: item.id }));
    mudar(caminho ? { fase: "copiado", item, destino, caminho } : null);
  } catch (e) {
    mudar({ fase: "nao_abriu", item, destino, frase: null, erro: lerErro(e) });
  }
}

export function pararTarefa() {
  if (tarefa?.fase !== "a_correr" && tarefa?.fase !== "a_copiar") return;
  mudar({ ...tarefa, aParar: true });
  parar(tarefa.id);
}
