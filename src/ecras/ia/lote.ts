// Montar em lote: várias peças numa fila, uma de cada vez. Uma que falhe não pára as outras. Vive fora do ecrã.
import { useSyncExternalStore } from "react";
import { projectoAbrir, type Projecto } from "../corte/projecto";
import { iaEstado, iaMontarCusto } from "./api";
import { iaDisponivel } from "./disponivel";
import { correrFila } from "./fila";
import { montarPeca } from "./montarPeca"; // ecrã
import { porPagar } from "./planos";
import { pararDeVer } from "./VerBrutos";

export interface Peca {
  caminho: string;
  projecto: Projecto;
}
export type EstadoNaFila = "a_espera" | "a_ouvir" | "a_ver" | "a_montar" | "a_acabar" | "feita" | "falhou" | "parada";
export interface NaFila {
  caminho: string;
  titulo: string;
  estado: EstadoNaFila;
  /** Porque falhou, ou o que há a rever. */
  nota: string;
  custou: number;
}

/** Os projectos deste computador (os das peças e o último aberto). */
function caminhos(): string[] {
  try {
    const pecas = Object.values(JSON.parse(localStorage.getItem("hn-estudio.corte.projectos-das-pecas") ?? "{}") as Record<string, string>);
    const ultimo = localStorage.getItem("hn-estudio.corte.ultimo-projecto");
    return [...new Set([...pecas, ...(ultimo ? [ultimo] : [])])];
  } catch {
    return [];
  }
}

/** Uma peça serve ao lote se tem vídeos e ainda ninguém a montou: nem a IA nem o Davi. */
export const porMontar = (p: Projecto): boolean =>
  p.brutos.length > 0 && !p.linha_do_tempo.editada_a_mao && !p.ia.decisoes.some((d) => d.area === "corte") && !p.corte.sugestoes.some((s) => s.estado !== "pendente");

export async function pecasPorMontar(): Promise<Peca[]> {
  const lidas = await Promise.allSettled(caminhos().map(async (caminho) => ({ caminho, projecto: await projectoAbrir(caminho) })));
  return lidas.flatMap((r) => (r.status === "fulfilled" && porMontar(r.value.projecto) ? [r.value] : []));
}

/** Quanto custa ver e montar uma peça, em dólares. A transcrição do ElevenLabs paga-se à parte. */
export async function custoDaPeca(p: Projecto): Promise<number> {
  const [e, m] = await Promise.all([iaEstado(p), iaMontarCusto(p)]);
  return e.reduce((s, x) => s + porPagar(x), m);
}

let fila: NaFila[] = [];
let aCorrer = false;
let aParar = false;
/** O projecto que se está a fazer agora, para se poder parar a meio de ver os brutos. */
let actual: string | null = null;
let foto = { fila, aCorrer, aParar };
const ouvintes = new Set<() => void>();
function avisar() {
  foto = { fila, aCorrer, aParar };
  ouvintes.forEach((f) => f());
}
const mudar = (caminho: string, m: Partial<NaFila>) => {
  fila = fila.map((x) => (x.caminho === caminho ? { ...x, ...m } : x));
  avisar();
};
export const useLote = () =>
  useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => void ouvintes.delete(f);
    },
    () => foto,
  );

export function pararLote() {
  aParar = true;
  if (actual) pararDeVer(actual);
  avisar();
}

async function montarUma(caminho: string, dito: number, comIa: boolean) {
  const { notas, feito, custou, visto } = await montarPeca(caminho, dito, comIa, {
    passo: (estado) => mudar(caminho, { estado }),
    custou: (custou) => mudar(caminho, { custou }),
    parou: () => aParar,
    aberto: (p) => {
      // Entre pôr na fila e chegar a vez dela, o Davi pode ter pegado na peça.
      if (!porMontar(p)) throw new Error("já alguém mexeu nesta peça");
      actual = p.id;
    },
  });
  // «Feita» quer dizer montada; se falta decidir ou ninguém a viu, diz-se primeiro.
  const porVer = visto && visto.estado !== "bom" ? [visto.porque ? `${visto.titulo}: ${visto.porque}` : visto.titulo] : [];
  mudar(caminho, { estado: "feita", nota: [...porVer, ...notas, ...feito].join(". "), custou });
}

/** `dito`: o custo que se mostrou para cada peça. */
export async function montarLote(pecas: (Peca & { dito: number })[]): Promise<void> {
  if (aCorrer || pecas.length === 0) return;
  aCorrer = true;
  aParar = false;
  fila = pecas.map((x) => ({ caminho: x.caminho, titulo: x.projecto.peca.titulo || "Peça sem título", estado: "a_espera", nota: "", custou: 0 }));
  avisar();
  try {
    const comIa = (await iaDisponivel().catch(() => null))?.ia === null;
    await correrFila(
      pecas,
      (x) => montarUma(x.caminho, x.dito, comIa).finally(() => {
        actual = null;
      }),
      () => aParar,
      (x, r) => mudar(x.caminho, r),
    );
  } finally {
    aCorrer = false;
    avisar();
  }
}
