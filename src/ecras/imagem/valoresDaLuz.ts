// Imagem · A luz que segue o assunto do plano (`assunto.ts`), no projecto. Só funções puras; as contas da luz estão em `imagem/luz.rs`.
import type { Clip, ImagemDoClip, Luz, Projecto, Seguimento } from "../corte/projecto";
import type { Assunto } from "./assunto";

export const luzDaUnha = (i: Pick<ImagemDoClip, "luz"> | null): Luz | null => i?.luz?.find((l) => l.zona === "unha") ?? null;

/** Há luz a desenhar? (o mesmo que `luz_da_unha` em `projecto/imagem.rs`) */
export function temLuz(i: ImagemDoClip | null): boolean {
  const l = luzDaUnha(i);
  return Boolean(l?.ligada && i?.seguir?.pontos.length && (l.forca > 0 || l.escurecer > 0 || l.temperatura !== 0 || l.tinta !== 0));
}

/** O caminho da unha, se for deste bruto. */
export const seguirDe = (i: ImagemDoClip | null, clip: Clip): Seguimento | null =>
  i?.seguir?.pontos.length && (!i.seguir.bruto_id || i.seguir.bruto_id === clip.bruto_id) ? i.seguir : null;

/** O caminho vai do princípio ao fim do plano? (um plano que cresceu fica com uma parte por seguir) */
export const cobre = (s: Seguimento, clip: Clip): boolean => s.pontos[0][0] <= clip.entrada_ms + 200 && s.pontos[s.pontos.length - 1][0] >= clip.saida_ms - 200;

/** Muda a luz da unha; as das outras zonas ficam. */
export const comLuz = (l: Luz) => (i: ImagemDoClip): ImagemDoClip => ({ ...i, luz: [...i.luz.filter((x) => x.zona !== l.zona), l] });

const entre = (v: number, min: number, max: number) => Math.round(Math.max(min, Math.min(max, v)));

/** Força, escurecer e suavidade com que se começa, e os limites do tamanho da oval. Numa cara, luz mais fraca e mais espalhada. */
const PARTIDA: Record<Assunto, { luz: [number, number, number]; tamanho: [min: number, max: number, sem: number]; forma: number }> = {
  unha: { luz: [25, 25, 60], tamanho: [18, 55, 30], forma: 120 },
  maos: { luz: [20, 20, 75], tamanho: [40, 130, 75], forma: 100 },
  cara: { luz: [15, 15, 80], tamanho: [30, 120, 60], forma: 130 },
  produto: { luz: [20, 25, 65], tamanho: [20, 110, 45], forma: 130 },
  quadro: { luz: [15, 25, 60], tamanho: [40, 150, 90], forma: 70 },
  zona: { luz: [20, 20, 70], tamanho: [18, 150, 45], forma: 100 },
};

/**
 * A luz com que se começa. A IA (ou o Davi) disse a caixa: a oval fica do tamanho dela, com folga. Sem cor nenhuma, para o
 * verniz e a pele ficarem no tom deles, e nunca forte num vídeo de produto.
 */
export function proposta(p: Projecto, clip: Clip, caixa: [number, number, number, number] | null, rigor: boolean, assunto: Assunto = "unha"): Luz {
  const m = p.brutos.find((b) => b.id === clip.bruto_id)?.media;
  const [w, h] = [p.destino.largura, p.destino.altura];
  const [bw, bh] = m?.largura && m.altura ? [m.largura, m.altura] : [w, h];
  const s = Math.max(w / bw, h / bh);
  const [l, a] = caixa ? [caixa[2] * bw * s, caixa[3] * bh * s] : [0, 0];
  const { luz: [forca, escurecer, suavidade], tamanho: [min, max, semCaixa], forma } = PARTIDA[assunto];
  return {
    zona: "unha", ligada: true, forca: rigor ? Math.min(20, forca) : forca, escurecer, temperatura: 0, tinta: 0,
    tamanho: l > 0 ? entre((l / w) * 160, min, max) : semCaixa, forma: l > 0 && a > 0 ? entre((a / l) * 100, 70, 170) : forma,
    angulo: 0, suavidade, x: 0, y: 0, chaves: [],
  };
}
