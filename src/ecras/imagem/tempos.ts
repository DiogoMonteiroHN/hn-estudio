// Imagem · A velocidade dentro de um plano: o caminho para o visor e o que se escolhe no cartão. As contas são de
// `imagem/tempo.rs`; aqui só se pedem.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Clip, ImagemDoClip, Projecto } from "../corte/projecto";
import type { Tempo } from "../corte/visorTempo";

const soVelocidade = (p: Projecto) => p.imagem.clips.filter((i) => i.velocidade).map(({ clip_id, velocidade }) => ({ clip_id, velocidade }));

/** Para quem manda ao Rust um projecto aliviado: as velocidades dos planos (menos o `sem`) e o que as limita. */
export function doTempo(p: Projecto, sem?: string) {
  const com = soVelocidade(p);
  const brutos = new Set(clipsDe(p).filter((c) => com.some((i) => i.clip_id === c.id)).map((c) => c.bruto_id));
  return {
    clips: com.filter((i) => i.clip_id !== sem) as ImagemDoClip[],
    transcricoes: p.corte.transcricoes.filter((t) => brutos.has(t.bruto_id)),
    planos: com.length > 0 ? (p.ia?.planos ?? []) : [],
  };
}

/** Só o que decide a velocidade: a imagem de cada clip não vai, e as palavras só dos brutos que a têm. */
function leve(p: Projecto, clips: Pick<ImagemDoClip, "clip_id" | "velocidade">[], brutos: Set<string>): Projecto {
  return {
    ...p,
    corte: { transcricoes: p.corte.transcricoes.filter((t) => brutos.has(t.bruto_id)), sugestoes: [] },
    legendas: { ...p.legendas, blocos: [], textos: [] },
    imagem: { ...p.imagem, transicoes: [], clips: clips as ImagemDoClip[] },
  };
}
const clipsDe = (p: Projecto): Clip[] => p.linha_do_tempo.faixas.filter((f) => f.tipo === "video").flatMap((f) => f.clips);

/** Os caminhos dos planos que mudam de velocidade; `null` = nenhum. */
export function useTempos(p: Projecto): Record<string, Tempo> | null {
  const [tempos, setTempos] = useState<Record<string, Tempo> | null>(null);
  const com = soVelocidade(p);
  const clips = clipsDe(p).filter((c) => com.some((i) => i.clip_id === c.id));
  const brutos = new Set(clips.map((c) => c.bruto_id));
  const chave = clips.length === 0 ? "" : JSON.stringify([
    com, clips, p.destino.fps, p.gravacoes, p.brutos.filter((b) => brutos.has(b.id)).map((b) => b.media),
    (p.ia?.planos ?? []).filter((v) => brutos.has(v.bruto_id)).map((v) => [v.bruto_id, v.inicio_ms, v.fim_ms, v.papel]),
    p.corte.transcricoes.filter((t) => brutos.has(t.bruto_id)).map((t) => [t.bruto_id, t.palavras.length, t.palavras[0]?.inicio_ms]),
  ]);
  useEffect(() => {
    if (!chave) return setTempos(null);
    let vivo = true;
    invoke<Record<string, Tempo>>("imagem_tempos", { projecto: leve(p, com, brutos) })
      .then((x) => vivo && setTempos(x))
      .catch(() => vivo && setTempos(null));
    return () => void (vivo = false);
  }, [chave]); // eslint-disable-line react-hooks/exhaustive-deps
  return tempos;
}

/** Espelho de `LimiteDoTempo` em `imagem/tempo.rs`. */
export interface LimiteDoTempo {
  minimo: number;
  maximo: number;
  porque: "fala" | "por_ouvir" | "por_cima" | "camaras" | "duracao" | "imagens" | "";
  imagens: number;
}
export const pedirLimite = (p: Projecto, clip: Clip) =>
  invoke<LimiteDoTempo | null>("imagem_limite_do_tempo", { projecto: leve(p, [], new Set([clip.bruto_id])), clipId: clip.id });
