import type { Projecto } from "../corte/projecto";

/** Largura e altura do bruto como o vídeo se vê: um telemóvel grava deitado e pede que se rode (`Media::medidas`, em `projecto/modelo.rs`). */
export function medidasDoBruto(p: Projecto, brutoId: string): [number, number] {
  const m = p.brutos.find((b) => b.id === brutoId)?.media;
  if (!m?.largura || !m.altura) return [p.destino.largura, p.destino.altura];
  return Math.abs(m.rotacao ?? 0) % 180 === 90 ? [m.altura, m.largura] : [m.largura, m.altura];
}
