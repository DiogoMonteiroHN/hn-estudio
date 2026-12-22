// Onde fica agora cada ponto do espectador crítico: a marca anda com o plano, e sai se esse momento saiu do vídeo.
import { clipsDeVideo } from "../corte/edicao.ts";
import type { Projecto } from "../corte/projecto";

export function ondeFicamOsPontos(p: Projecto, total: number) {
  const clips = clipsDeVideo(p);
  return (p.ia.critica?.pontos ?? []).flatMap((x) => {
    if (x.estado !== "") return [];
    const { bruto_id, no_bruto_ms } = x;
    // As críticas antigas só sabem o tempo do vídeo que viram.
    if (!bruto_id || no_bruto_ms === undefined) return x.aos_ms < total ? [{ ...x, agora_ms: x.aos_ms }] : [];
    const c = clips.find((k) => k.bruto_id === bruto_id && no_bruto_ms >= k.entrada_ms && no_bruto_ms <= k.saida_ms);
    return c ? [{ ...x, agora_ms: Math.round(c.posicao_ms + (no_bruto_ms - c.entrada_ms) / c.velocidade) }] : [];
  });
}
