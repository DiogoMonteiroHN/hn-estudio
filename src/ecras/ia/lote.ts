// Montar em lote: várias peças numa fila, uma de cada vez. Uma que falhe não pára as outras. Vive fora do ecrã.
import { useSyncExternalStore } from "react";
import { lerMotor } from "../corte/PrimeiroCorte";
import { projectoAbrir, type Projecto } from "../corte/projecto";
import { iaCustoTotal, iaEstado, iaMontarCusto } from "./api";
import { RESERVA_DO_HUB } from "./curtos";
import { correrFila } from "./fila";
import { montarPeca } from "./montarPeca"; // ecrã
import { dolares, porPagar } from "./planos";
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
  /** O que se disse que custava; zero sem a IA. */
  dito: number;
  /** Pediu-se para parar este, e só este. */
  aParar?: boolean;
  /** Um vídeo curto tirado de uma gravação: não está na lista das peças, por isso abre-se daqui. */
  curto: boolean;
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
/** O caminho dele, e se se pediu para parar só esse. */
let emCurso: string | null = null;
let pararEste = false;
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

let paragens = 0;
/** Quantas vezes se pediu para parar: quem ainda estiver a preparar vídeos para a fila vê por aqui que é com ele. */
export const quantasParagens = () => paragens;

export function pararLote() {
  paragens++;
  aParar = aCorrer;
  if (actual) pararDeVer(actual);
  avisar();
}

/** Pára só estes, e a fila continua com os outros. */
export function pararSo(caminhos: string[]) {
  for (const x of fila.filter((y) => caminhos.includes(y.caminho))) {
    if (x.caminho === emCurso) {
      pararEste = true;
      if (actual) pararDeVer(actual);
      mudar(x.caminho, { aParar: true });
    } else if (x.estado === "a_espera") {
      // O último com este caminho: o mesmo pode já lá ter estado antes, e falhado.
      aFazer.splice(aFazer.map((y) => y.caminho).lastIndexOf(x.caminho), 1);
      mudar(x.caminho, { estado: "parada" });
    }
  }
}

/** Um vídeo curto não se começa sem dinheiro que chegue até ao fim: ficava a meio até ao dia seguinte. Uma peça grande pode custar mais do que o
 * dia todo, e essa continua no dia seguinte de onde ficou. */
async function seChega(caminho: string) {
  const p = await projectoAbrir(caminho).catch(() => null);
  const c = p?.origem ? await iaCustoTotal(p, lerMotor()).catch(() => null) : null;
  if (c && c.resta_hoje !== null && c.total + RESERVA_DO_HUB > c.resta_hoje) {
    throw new Error(`Custa cerca de ${dolares(c.total)}, com uma folga de ${dolares(RESERVA_DO_HUB)}, e hoje só restam ${dolares(c.resta_hoje)} para todos. Amanhã está aqui para continuares`);
  }
}

async function montarUma({ caminho, dito, comIa }: PorFazer) {
  if (comIa) await seChega(caminho);
  const { notas, feito, custou, visto } = await montarPeca(caminho, dito, comIa, {
    passo: (estado) => mudar(caminho, { estado }),
    custou: (custou) => mudar(caminho, { custou }),
    parou: () => aParar || pararEste,
    aberto: (p) => {
      // Entre pôr na fila e chegar a vez dela, o Davi pode ter pegado na peça.
      if (!porMontar(p)) throw new Error("já alguém mexeu nesta peça");
      actual = p.id;
    },
  }, "fila");
  // «Feita» quer dizer montada; se falta decidir ou ninguém a viu, diz-se primeiro.
  const porVer = visto && visto.estado !== "bom" ? [visto.porque ? `${visto.titulo}: ${visto.porque}` : visto.titulo] : [];
  mudar(caminho, { estado: "feita", nota: [...new Set([...porVer, ...notas, ...feito].map((x) => x.replace(/\.$/, "")))].join(". "), custou });
}

type PorFazer = Peca & { dito: number; comIa: boolean };
/** As que estão a correr: `correrFila` apanha as que entrarem a meio. */
let aFazer: PorFazer[] = [];

/** `dito` e `comIa`: o custo que se mostrou para cada peça, e se se disse que era com a IA. Com a fila a correr, entram no fim dela. */
export async function montarLote(pecas: PorFazer[]): Promise<void> {
  const novas = pecas.filter((x) => !(aCorrer && fila.some((y) => y.caminho === x.caminho && y.estado.startsWith("a_"))));
  if (novas.length === 0) return;
  const linhas = novas.map((x): NaFila => ({ caminho: x.caminho, titulo: x.projecto.peca.titulo || "Peça sem título", estado: "a_espera", nota: "", custou: 0, dito: x.comIa ? x.dito : 0, curto: Boolean(x.projecto.origem) }));
  if (aCorrer) {
    fila = [...fila.filter((x) => !novas.some((y) => y.caminho === x.caminho)), ...linhas];
    aFazer.push(...novas);
    avisar();
    return;
  }
  aCorrer = true;
  aParar = false;
  // Os curtos entram um a um, à medida que se cortam, sem ninguém começar um lote novo: o que lá está fica, com o «Abrir» ou com a razão por que falhou.
  fila = [...(novas.every((x) => x.projecto.origem) ? fila.filter((x) => !novas.some((y) => y.caminho === x.caminho)) : []), ...linhas];
  aFazer = novas;
  avisar();
  try {
    await correrFila(
      aFazer,
      (x) => {
        pararEste = false;
        emCurso = x.caminho;
        return montarUma(x).finally(() => {
          actual = emCurso = null;
        });
      },
      () => aParar,
      (x, r) => mudar(x.caminho, r),
    );
  } finally {
    aCorrer = aParar = false;
    avisar();
  }
}
