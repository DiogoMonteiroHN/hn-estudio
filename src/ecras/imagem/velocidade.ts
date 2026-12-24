// Imagem · Abrandar ou acelerar um trecho do plano: com que valores nasce e o que se diz ao Davi. Só funções puras.
import type { Clip, ImagemDoClip, Velocidade } from "../corte/projecto";
import type { LimiteDoTempo } from "./tempos";

const RAZOES: Record<string, string> = {
  fala: "Aqui há fala: a velocidade não se mexe, senão a boca deixava de bater com a voz.",
  por_ouvir: "Este vídeo ainda não foi ouvido. Primeiro ouve-se, para não mexer onde há fala.",
  por_cima: "Por cima de quem fala, um plano anda sempre à velocidade normal.",
  camaras: "Numa gravação com várias câmaras a velocidade não se mexe: a imagem perdia o som.",
  duracao: "Este plano é curto ou comprido demais para mudar de velocidade a meio.",
};
const numero = (v: number) => String(Math.round(v * 100) / 100).replace(".", ",");

export const podeAbrandar = (l: LimiteDoTempo) => l.minimo < 1;
export const podeAcelerar = (l: LimiteDoTempo) => l.maximo > 1;

export function fraseDoTempo(l: LimiteDoTempo, fps: number): string {
  if (RAZOES[l.porque]) return RAZOES[l.porque];
  const filmado = l.imagens > 0 ? `Foi filmado a ${numero(l.imagens)} imagens por segundo e o vídeo sai a ${numero(fps)}` : "Não se sabe a quantas imagens por segundo foi filmado";
  return podeAbrandar(l) ? `${filmado}: abranda até ${numero(l.minimo)}× sem repetir imagens.` : `${filmado}: para câmara lenta, filma a 50 ou mais. Acelerar dá.`;
}

/** Um segundo à volta do cursor a abrandar; dois a acelerar. Sempre dentro do plano. */
export function novaVelocidade(clip: Clip, tipo: "abrandar" | "acelerar", l: LimiteDoTempo, t: number): Velocidade {
  const dura = Math.round((clip.saida_ms - clip.entrada_ms) / clip.velocidade);
  const tamanho = Math.min(dura, tipo === "abrandar" ? 1200 : 2000);
  const inicio = Math.round(Math.max(0, Math.min(dura - tamanho, t - tamanho / 2)));
  return { inicio_ms: inicio, fim_ms: inicio + tamanho, quanto: tipo === "abrandar" ? Math.max(0.5, l.minimo) : Math.min(2, l.maximo), porque: "", por: "davi" };
}

export const comVelocidade = (v: Velocidade | null) => (i: ImagemDoClip): ImagemDoClip => ({ ...i, velocidade: v });
