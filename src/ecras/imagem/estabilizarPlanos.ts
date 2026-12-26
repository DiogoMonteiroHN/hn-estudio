// Imagem · O trabalho de estabilizar, fora do ecrã: continua ao mudar de plano, de separador ou de peça.
import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { imagemDoPlano, imagensSeguidas } from "../camaras/camaras";
import { clipsDeVideo } from "../corte/edicao";
import { edicaoDe } from "../corte/edicaoDoProjecto";
import type { Clip, Estabilizacao, Projecto } from "../corte/projecto";
import { cobreOPlano, comMedida, comMedidaNova, comMedidos, comNivel, cresceram, medidaDe, nivelPara, porMedir, treme, tremeSemRemedio, type Nivel } from "./firme";
import { imagemDoClip } from "./doClip";

export interface AEstabilizar {
  /** O plano que se está a medir; `null` = parado. */
  clip_id: string | null;
  /** Em todos os planos: quantos já foram. */
  feitos: number;
  total: number;
  aParar: boolean;
  nota: string | null;
  /** O plano de que a nota fala; `null` = de todos. */
  nota_de: string | null;
}
const NADA: AEstabilizar = { clip_id: null, feitos: 0, total: 0, aParar: false, nota: null, nota_de: null };
const todos = new Map<string, AEstabilizar>();
const ouvintes = new Set<() => void>();
const ler = (id: string) => todos.get(id) ?? NADA;
function mudar(id: string, m: Partial<AEstabilizar>) {
  todos.set(id, { ...ler(id), ...m });
  ouvintes.forEach((f) => f());
}
export const useEstabilizar = (id: string) =>
  useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => void ouvintes.delete(f);
    },
    () => ler(id),
  );

function medir(p: Projecto, visto: Clip): Promise<Estabilizacao> {
  const bruto = p.brutos.find((b) => b.id === visto.bruto_id);
  if (!bruto) return Promise.reject("falta o bruto deste plano");
  return invoke<Estabilizacao>("imagem_estabilizar", { bruto, deMs: Math.round(visto.entrada_ms), ateMs: Math.round(visto.saida_ms) });
}

const existeEm = (p: Projecto) => (id: string, bruto: string) => {
  const c = clipsDeVideo(p).find((x) => x.id === id);
  return Boolean(c && imagemDoPlano(p, c).bruto_id === bruto);
};

/** Um plano. Só se mede se ainda não se mediu, ou se o plano cresceu para fora do que se mediu. */
export async function estabilizarPlano(p: Projecto, caminho: string, clip: Clip, nivel: Nivel | null): Promise<void> {
  if (ler(p.id).clip_id) return;
  const visto = imagensSeguidas(p).find((x) => x.clips.some((c) => c.id === clip.id))?.visto ?? imagemDoPlano(p, clip);
  const nome = nivel ? "Estabilizar o plano" : "Tirar a estabilização";
  try {
    let e = medidaDe(imagemDoClip(p, clip.id), visto);
    if (nivel && !(e && cobreOPlano(e, visto))) {
      mudar(p.id, { ...NADA, clip_id: clip.id });
      e = await medir(p, visto);
    }
    if (!e) return;
    const certa = e;
    await edicaoDe(caminho, p.id).editar(nome, (q) => (existeEm(q)(clip.id, certa.bruto_id) ? comMedida(q, clip.id, comNivel(certa, nivel, "davi")) : q));
    mudar(p.id, NADA);
  } catch (x) {
    mudar(p.id, { ...NADA, nota: `Não consegui estabilizar: ${String(x)}`, nota_de: clip.id });
  }
}

/** `p` com os planos que cresceram medidos outra vez. Um que não se consiga medir fica como estava, e diz-se no separador dele. */
export async function medirOsQueCresceram(antes: Projecto, p: Projecto): Promise<Projecto> {
  let q = p;
  for (const { clip_id, visto, e } of cresceram(antes, p)) {
    try {
      q = comMedidaNova(q, clip_id, e, await medir(p, visto));
    } catch (x) {
      mudar(p.id, { nota: `Não consegui ver outra vez o tremor deste plano: ${String(x)}`, nota_de: clip_id });
    }
  }
  return q;
}

/** `p` com estes planos medidos, se ainda não o foram, e firmes se tremem. Um que não se consiga medir faz falhar tudo: quem chama é que diz. */
export async function comEstesFirmes(p: Projecto, ids: Set<string>): Promise<Projecto> {
  let q = p;
  for (const { clips, visto } of porMedir(p, imagensSeguidas(p).filter((x) => x.clips.some((c) => ids.has(c.id))))) {
    const e = await medir(p, visto);
    q = comMedida(q, clips[0].id, comNivel(e, nivelPara(e), "ia"));
  }
  return q;
}

export function pararDeEstabilizar(id: string) {
  if (ler(id).clip_id) mudar(id, { aParar: true });
}

/** Mede os planos todos e estabiliza os que tremem. Devolve quantos estabilizou agora, quantos tremem sem se conseguir tratar, e quantos não se mediram: desses não se sabe. */
export async function estabilizarTodos(p: Projecto, caminho: string, por: "ia" | "davi", parou: () => boolean = () => false): Promise<{ firmes: number; aTremer: number; porMedir: number }> {
  if (ler(p.id).clip_id) return { firmes: 0, aTremer: 0, porMedir: porMedir(p, imagensSeguidas(p)).length };
  const lista = porMedir(p, imagensSeguidas(p));
  if (lista.length === 0) {
    mudar(p.id, { ...NADA, nota: "Os planos já estavam todos vistos. Os de mais de um minuto escolhem-se um a um." });
    return { firmes: 0, aTremer: 0, porMedir: 0 };
  }
  const medidos: { clip_id: string; e: Estabilizacao }[] = [];
  let falhas = 0;
  for (const [k, { clips: [clip], visto }] of lista.entries()) {
    if (ler(p.id).aParar || parou()) break;
    mudar(p.id, { clip_id: clip.id, feitos: k, total: lista.length, nota: null, nota_de: null });
    try {
      medidos.push({ clip_id: clip.id, e: await medir(p, visto) });
    } catch {
      falhas++;
    }
  }
  const parado = ler(p.id).aParar;
  try {
    if (medidos.length > 0) await edicaoDe(caminho, p.id).editar("Estabilizar os planos que tremem", (q) => comMedidos(q, medidos, existeEm(q), por));
  } catch (x) {
    mudar(p.id, { ...NADA, nota: `Não ficou feito: ${String(x)}` });
    throw x;
  }
  const n = medidos.filter((x) => treme(x.e)).length;
  const aTremer = medidos.filter((x) => tremeSemRemedio(x.e)).length;
  const frase = n === 0 ? "Nenhum dos planos que vi treme ao ponto de se notar." : n === 1 ? "Estabilizei 1 plano." : `Estabilizei ${n} planos.`;
  mudar(p.id, { ...NADA, nota: [parado ? "Paraste a meio." : null, frase, falhas > 0 ? `${falhas === 1 ? "1 plano não se conseguiu" : `${falhas} planos não se conseguiram`} medir.` : null].filter(Boolean).join(" ") });
  return { firmes: n, aTremer, porMedir: lista.length - medidos.length };
}
