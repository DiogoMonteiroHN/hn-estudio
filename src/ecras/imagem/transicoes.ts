// Imagem · As transições no projecto: as que há, com que valores nascem, e pôr ou tirar. Só funções puras; a janela que cabe
// e as contas de cada fotograma são de `imagem/transicoes.rs`.
import type { Clip, Projecto, Transicao } from "../corte/projecto";
import { proporAssunto, vistoEm } from "./assunto.ts";

export type TipoDePassagem = "movimento" | "aproximacao" | "foco" | "luz";
export const PASSAGENS: { id: TipoDePassagem; nome: string; frase: string; duracao_ms: number }[] = [
  { id: "movimento", nome: "Movimento", frase: "A câmara corre para o lado e pára no outro", duracao_ms: 600 },
  { id: "aproximacao", nome: "Aproximação", frase: "Mergulha num plano e trava no outro", duracao_ms: 700 },
  { id: "foco", nome: "Foco", frase: "Desfoca e volta a focar no outro", duracao_ms: 900 },
  { id: "luz", nome: "Luz", frase: "Uma luz passa e revela o outro. Para dois planos iguais", duracao_ms: 1000 },
];
export const nomeDaPassagem = (codigo: string) => PASSAGENS.find((x) => x.id === codigo)?.nome ?? codigo;

/** Para onde a imagem anda. */
export const DIRECOES = [
  { id: "180", nome: "←" }, { id: "0", nome: "→" }, { id: "270", nome: "↑" }, { id: "90", nome: "↓" },
] as const;

export const passagemDe = (p: Projecto, clipId: string): Transicao | null => p.imagem.transicoes?.find((t) => t.clip_id === clipId) ?? null;

/** Do fotograma do bruto (0 a 1) para o quadro: o vídeo enche-o e corta-se ao centro. */
function noQuadro(p: Projecto, clip: Clip, x: number, y: number): [number, number] {
  const m = p.brutos.find((b) => b.id === clip.bruto_id)?.media;
  const [w, h] = [p.destino.largura, p.destino.altura];
  const [bw, bh] = m?.largura && m.altura ? [m.largura, m.altura] : [w, h];
  const s = Math.max(w / bw, h / bh);
  const dentro = (v: number) => Math.round(Math.max(0.1, Math.min(0.9, v)) * 100) / 100;
  return [dentro(0.5 + ((x - 0.5) * bw * s) / w), dentro(0.5 + ((y - 0.5) * bh * s) / h)];
}

/** Uma passagem nova para `entra`. A aproximação vai ao que a IA viu no plano que sai; a direcção junta-se depois. */
export function novaPassagem(p: Projecto, codigo: TipoDePassagem, sai: Clip, entra: Clip, direcao: number | null = null): Transicao {
  const f = vistoEm(p, sai) ? proporAssunto(p, sai).onde?.caixa : undefined;
  return {
    clip_id: entra.id, codigo, duracao_ms: PASSAGENS.find((x) => x.id === codigo)!.duracao_ms, corte: 0.5,
    direcao: codigo === "luz" ? 20 : (direcao ?? 180), centro: f ? noQuadro(p, sai, f[0] + f[2] / 2, f[1] + f[3] / 2) : [0.5, 0.5],
    aceleracao: 4, por: "davi", som: { ligado: true, volume_db: 0 },
  };
}

/** Com esta passagem, ou sem nenhuma (corte seco). */
export function comPassagem(p: Projecto, clipId: string, t: Transicao | null): Projecto {
  const outras = (p.imagem.transicoes ?? []).filter((x) => x.clip_id !== clipId);
  return { ...p, imagem: { ...p.imagem, transicoes: t ? [...outras, t] : outras } };
}
