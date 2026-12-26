// Liga o último passo do clique (`verECorrigir.ts`) ao projecto, à exportação e à IA, e o botão «A IA vê agora» do vídeo pronto.
import { useSyncExternalStore } from "react";
import { edicaoDe } from "../corte/edicaoDoProjecto";
import { alterarProjecto, type Projecto } from "../corte/projecto";
import { estabilizarTodos } from "../imagem/estabilizarPlanos";
import { iaCorrigirAcabado, iaVerAcabado } from "./api";
import { soVer, verECorrigir, type Maos } from "./verECorrigir";

const doProjecto = (caminho: string, id: string): Pick<Maos, "ler" | "gravar" | "ver"> => ({
  ler: async (): Promise<Projecto> => {
    const p = await alterarProjecto(caminho, id, (x) => x);
    if (!p) throw new Error("o ficheiro já é de outra peça");
    return p;
  },
  gravar: (f) => alterarProjecto(caminho, id, f),
  ver: iaVerAcabado,
});

export const verOAcabado = (a: { id: string; caminho: string; comIa: boolean; parou?: () => boolean; dizer?: (texto: string) => void }, acabarOutraVez: Maos["acabarOutraVez"]) =>
  verECorrigir(a.comIa, {
    ...doProjecto(a.caminho, a.id),
    mudarCorte: edicaoDe(a.caminho, a.id).mudarCorte,
    corrigir: iaCorrigirAcabado,
    acabarOutraVez,
    parou: a.parou ?? (() => false),
    dizer: a.dizer ?? (() => undefined),
  });

// ── A pedido, fora do componente: sair do ecrã não pára o que já se pediu ──

export interface AVer {
  aVer: boolean;
  custou: number | null;
  /** Porque é que não chegou a ver só o que mudou; o resto continua visto. */
  falhou: string;
}
const NADA: AVer = { aVer: false, custou: null, falhou: "" };
const todos = new Map<string, AVer>();
const ouvintes = new Set<() => void>();
function mudar(id: string, m: AVer) {
  todos.set(id, m);
  ouvintes.forEach((f) => f());
}
export const useAVer = (id: string) =>
  useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => void ouvintes.delete(f);
    },
    () => todos.get(id) ?? NADA,
  );

export async function verAgora(caminho: string, id: string): Promise<void> {
  if (todos.get(id)?.aVer) return;
  mudar(id, { ...NADA, aVer: true });
  let r: Omit<AVer, "aVer"> = NADA;
  try {
    const m = doProjecto(caminho, id);
    // O tremor não se vê em imagens paradas: mede-se nos planos em que ainda ninguém o mediu.
    await estabilizarTodos(await m.ler(), caminho, "ia").catch(() => undefined);
    r = await soVer(m);
  } finally {
    mudar(id, { ...r, aVer: false });
  }
}
