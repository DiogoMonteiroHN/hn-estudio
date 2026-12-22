// Imagem · A luz que segue a unha, no projecto. Só funções puras; as contas da luz estão em `imagem/luz.rs`.
import type { Clip, ImagemDoClip, Luz, Projecto, Seguimento } from "../corte/projecto";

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

/**
 * A luz com que se começa. A IA viu a caixa da unha (`foco`): a oval fica do tamanho dela, com folga. Sem cor nenhuma,
 * para o verniz ficar no tom dele, e mais fraca num vídeo de produto.
 */
export function proposta(p: Projecto, clip: Clip, foco: [number, number, number, number] | null, produto: boolean): Luz {
  const m = p.brutos.find((b) => b.id === clip.bruto_id)?.media;
  const [w, h] = [p.destino.largura, p.destino.altura];
  const [bw, bh] = m?.largura && m.altura ? [m.largura, m.altura] : [w, h];
  const s = Math.max(w / bw, h / bh);
  const [l, a] = foco ? [foco[2] * bw * s, foco[3] * bh * s] : [0, 0];
  return {
    zona: "unha", ligada: true, forca: produto ? 20 : 25, escurecer: 25, temperatura: 0, tinta: 0,
    tamanho: l > 0 ? entre((l / w) * 160, 18, 55) : 30, forma: l > 0 && a > 0 ? entre((a / l) * 100, 70, 170) : 120,
    angulo: 0, suavidade: 60, x: 0, y: 0, chaves: [],
  };
}
