import type { Clip, ImagemDoClip, Projecto } from "../corte/projecto";

type Ponto = [number, number];

/** Largura e altura do bruto como o vídeo se vê: um telemóvel grava deitado e pede que se rode (`Media::medidas`, em `projecto/modelo.rs`). */
export function medidasDoBruto(p: Projecto, brutoId: string): [number, number] {
  const m = p.brutos.find((b) => b.id === brutoId)?.media;
  if (!m?.largura || !m.altura) return [p.destino.largura, p.destino.altura];
  return Math.abs(m.rotacao ?? 0) % 180 === 90 ? [m.altura, m.largura] : [m.largura, m.altura];
}

/** Que parte do bruto se vê num plano, em cada eixo: que parte dele cabe no quadro (1 = toda) e que ponto (0 a 1 no bruto) fica ao meio. */
export interface ParteVista {
  parte: Ponto;
  meio: Ponto;
}

/**
 * O bruto enche o quadro e corta-se o que sobra à volta de `centro` (sem ele, ao meio), sem nunca passar da borda. Todas as contas do ecrã entre
 * o bruto e o quadro passam por aqui; as da exportação por `parte_vista`, em `imagem/realizar.rs`, com os mesmos números nos testes.
 */
export function parteDe(bruto: Ponto, quadro: Ponto, centro: Ponto | null = null): ParteVista {
  const s = Math.max(quadro[0] / bruto[0], quadro[1] / bruto[1]);
  const [cheio, parte] = [bruto.map((x) => x * s), bruto.map((x, k) => quadro[k] / (x * s)) as Ponto];
  const meio = (k: 0 | 1) => {
    const ha = Math.floor((cheio[k] - quadro[k]) / 2 + 1e-6);
    if (!centro?.every(Number.isFinite) || ha < 1) return 0.5;
    // De dois em dois píxeis do vídeo, que é como a exportação corta.
    const canto = 2 * Math.max(0, Math.min(ha, Math.round((centro[k] * cheio[k] - quadro[k] / 2) / 2)));
    return (canto + quadro[k] / 2) / cheio[k];
  };
  return { parte, meio: [meio(0), meio(1)] };
}

/** O recorte escolhido para este plano, se ainda é do bruto que ele mostra. `clip`: como se vê (`imagemDoPlano`). */
export const recorteDe = (i: ImagemDoClip | null | undefined, clip: Pick<Clip, "bruto_id">) => (i?.recorte?.bruto_id === clip.bruto_id ? i.recorte : null);

/** `imagem`: a do clip, se não for a que está no projecto (enquanto se arrasta). */
export const parteVista = (p: Projecto, clip: Pick<Clip, "id" | "bruto_id">, imagem: ImagemDoClip | null | undefined = p.imagem?.clips.find((i) => i.clip_id === clip.id)): ParteVista =>
  parteDe(medidasDoBruto(p, clip.bruto_id), [p.destino.largura, p.destino.altura], recorteDe(imagem, clip)?.centro ?? null);

/** Do fotograma do bruto para o quadro do vídeo, e ao contrário (0 a 1 nos dois). */
export const doBrutoAoQuadro = (v: ParteVista, [x, y]: Ponto): Ponto => [0.5 + (x - v.meio[0]) / v.parte[0], 0.5 + (y - v.meio[1]) / v.parte[1]];
export const doQuadroAoBruto = (v: ParteVista, [x, y]: Ponto): Ponto => [v.meio[0] + (x - 0.5) * v.parte[0], v.meio[1] + (y - 0.5) * v.parte[1]];

/** Do que se corta, que parte é a da esquerda e a de cima (0 a 1; 0,5 = o mesmo dos dois lados). É o que pede o `object-position`. */
export const sobraDe = (v: ParteVista): Ponto => {
  const um = (k: 0 | 1) => (v.parte[k] > 1 - 1e-6 ? 0.5 : Math.max(0, Math.min(1, 0.5 + (v.meio[k] - 0.5) / (1 - v.parte[k]))));
  return [um(0), um(1)];
};

/**
 * A parte que o Davi escolheu: `sobra` de 0 (a ponta da esquerda, ou a de cima) a 1, no eixo em que se corta. O que um movimento pôs num sítio
 * do quadro anda com ela: se ficasse, a câmara puxava a imagem para onde estava e parecia que não se tinha mexido.
 */
export const comParteEscolhida = (p: Projecto, clip: Pick<Clip, "id" | "bruto_id">, eixo: 0 | 1, sobra: number) => (i: ImagemDoClip): ImagemDoClip => {
  const antes = parteVista(p, clip, i);
  const centro: Ponto = [0.5, 0.5];
  centro[eixo] = Math.round((0.5 + (sobra - 0.5) * (1 - antes.parte[eixo])) * 10_000) / 10_000;
  const nova: ImagemDoClip = { ...i, recorte: { centro, bruto_id: clip.bruto_id, por: "davi" } };
  if (!i.movimento?.alvo) return nova;
  const { meio, parte } = parteVista(p, clip, nova);
  const alvo = i.movimento.alvo.map((x, k) => Math.max(0, Math.min(1, x + (antes.meio[k] - meio[k]) / parte[k]))) as Ponto;
  return { ...nova, movimento: { ...i.movimento, alvo } };
};
