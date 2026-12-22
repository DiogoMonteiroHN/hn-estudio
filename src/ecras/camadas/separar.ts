// Camadas · Pedir a separação de um plano. Continua mesmo que se mude de plano ou de separador, e guarda-se no projecto ao acabar.
import { useEffect, useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { imagemDoPlano } from "../camaras/camaras";
import type { Clip, Projecto, Separacao } from "../corte/projecto";
import { camadasFeitas, quadroNaTela } from "../imagem/ImagemNoVisor";
import { comImagem, imagemDoClip } from "../imagem/doClip";
import type { NoMontar } from "../montar/contexto";
import { mascaras } from "./mascaras";
import { comAmbiente, propor } from "./valores";

interface Feita {
  de_ms: number;
  ate_ms: number;
  qualidade: { estado: string; porque: string; tipo: string; frente: boolean };
  nota: string;
}
interface Modelos {
  prontos: boolean;
  falta: number;
  total: number;
}
export type ADecorrer = { clip_id: string; passo: "descarregar" | "separar"; fraccao: number } | null;

let aDecorrer: ADecorrer = null;
let erro: { clip_id: string; texto: string } | null = null;
let modelos: Modelos | null = null;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());
const ouvir = (f: () => void) => {
  ouvintes.add(f);
  return () => void ouvintes.delete(f);
};
export const useADecorrer = () => useSyncExternalStore(ouvir, () => aDecorrer);
export const useErro = (clipId: string) => useSyncExternalStore(ouvir, () => (erro?.clip_id === clipId ? erro.texto : null));
export const useModelos = () => useSyncExternalStore(ouvir, () => modelos);

export function verModelos() {
  invoke<Modelos>("camadas_modelos").then((m) => {
    modelos = m;
    avisar();
  }, () => undefined);
}

const VAZIA: Separacao = { ligada: true, bruto_id: "", de_ms: 0, ate_ms: 0, qualidade: "", porque: "", ambiente: "", forca: 0, desfocar: 0, luzes: [], por: "ia" };

/** O plano com a análise feita: fica com o que já tinha escolhido ou, sem nada, com o ambiente proposto. */
export function comAnalise(p: Projecto, clip: Clip, f: Feita): Projecto {
  return comImagem(p, clip.id, (i) => {
    const antes = i.separacao ?? VAZIA;
    const s: Separacao = { ...antes, ligada: f.qualidade.estado !== "ma", bruto_id: clip.bruto_id, de_ms: f.de_ms, ate_ms: f.ate_ms, qualidade: f.qualidade.estado, porque: f.qualidade.porque, tipo: f.qualidade.tipo, frente: f.qualidade.frente };
    // O que se escolheu fica, se as camadas ainda são as mesmas.
    const iguais = s.luzes.length > 0 && (antes.tipo || "pessoa") === (s.tipo || "pessoa") && Boolean(antes.frente) === s.frente;
    return { ...i, separacao: iguais ? s : comAmbiente(s, propor(p.objectivo?.codigo).codigo, "ia") };
  });
}

export async function separar(m: NoMontar, doSom: Clip) {
  // Com várias câmaras, separa-se a que se vê neste plano.
  const clip = imagemDoPlano(m.projecto, doSom);
  const bruto = m.projecto.brutos.find((b) => b.id === clip.bruto_id);
  if (!bruto || aDecorrer) return;
  const andar = (passo: "descarregar" | "separar", fraccao: number) => {
    aDecorrer = { clip_id: clip.id, passo, fraccao };
    avisar();
  };
  erro = null;
  andar(modelos && !modelos.prontos ? "descarregar" : "separar", 0);
  const parar = await Promise.all([
    listen<{ bytes: number; total: number }>("camadas-modelos", (e) => andar("descarregar", e.payload.bytes / Math.max(1, e.payload.total))),
    listen<{ fraccao: number }>("camadas-andou", (e) => andar("separar", e.payload.fraccao)),
  ]);
  try {
    const f = await invoke<Feita>("camadas_analisar", { bruto, deMs: clip.entrada_ms, ateMs: clip.saida_ms });
    mascaras.esquecer({ bruto, de_ms: f.de_ms, ate_ms: f.ate_ms });
    camadasFeitas();
    await m.edicao.editar("Separar a pessoa do fundo", (p) => (p.linha_do_tempo.faixas.some((x) => x.clips.some((c) => c.id === clip.id)) ? comAnalise(p, clip, f) : p));
  } catch (e) {
    if (String(e) !== "cancelado") erro = { clip_id: clip.id, texto: String(e) };
  } finally {
    parar.forEach((f) => f());
    aDecorrer = null;
    verModelos();
    avisar();
  }
}

/** Falta a análise neste computador (projecto feito noutro, ou cache limpa): o visor mostra o plano sem camadas. */
export function useFalta(p: Projecto, clip: Clip, s: Separacao | null): boolean {
  const [falta, setFalta] = useState(false);
  const bruto = p.brutos.find((b) => b.id === imagemDoPlano(p, clip).bruto_id);
  const [id, de, ate] = [bruto?.id, s?.de_ms, s?.ate_ms];
  useEffect(() => {
    let vivo = true;
    setFalta(false);
    if (bruto && s && s.qualidade !== "ma") invoke("camadas_tempos", { bruto, deMs: s.de_ms, ateMs: s.ate_ms }).catch(() => vivo && setFalta(true));
    return () => void (vivo = false);
    // Só quando muda o trecho: o resto do projecto não conta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, de, ate]);
  return falta;
}

/** A distância do que está em `ponto` (0 a 1 no fotograma do bruto) ou, sem ponto, do fundo, em `t` ms do clip. */
export async function distanciaEm(p: Projecto, doSom: Clip, s: Separacao, t: number, ponto: [number, number] | null): Promise<number> {
  const clip = imagemDoPlano(p, doSom);
  const bruto = p.brutos.find((b) => b.id === clip.bruto_id);
  // O fotograma que está à vista; com o plano ainda por desenhar, pela conta simples.
  const ms = quadroNaTela()?.separacao?.ms ?? clip.entrada_ms + t * clip.velocidade;
  return invoke<number>("camadas_distancia", { bruto, deMs: s.de_ms, ateMs: s.ate_ms, ms, ponto });
}

export const cancelar = () => void invoke("camadas_cancelar");
export const separacaoDe = (p: Projecto, clip: Clip): Separacao | null => {
  const s = imagemDoClip(p, clip.id)?.separacao;
  return s && s.bruto_id === imagemDoPlano(p, clip).bruto_id ? s : null;
};
