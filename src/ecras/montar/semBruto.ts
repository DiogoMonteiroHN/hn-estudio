// Tirar um bruto do projecto. Só funções puras.
import { gravacoesSem } from "../camaras/camaras.ts";
import { clipsDeVideo, comClips, encostar } from "../corte/edicao.ts";
import type { Clip, Projecto } from "../corte/projecto";

/** O projecto sem o bruto `id`: sai dos brutos, das transcrições, das sugestões e dos clips. */
export function semBruto(p: Projecto, id: string): Projecto {
  const tinhaClips = p.linha_do_tempo.faixas.some((f) => f.clips.some((c) => c.bruto_id === id));
  const ficam = p.linha_do_tempo.faixas.flatMap((f) => f.clips).filter((c) => c.bruto_id !== id);
  const nomes = new Set(ficam.map((c) => c.id));
  // Onde ele estava por cima de quem fala, volta a ver-se a pessoa, com o nome e os efeitos dela.
  const destapado = (c: Clip): Clip => {
    if (c.por_cima?.bruto_id !== id) return c;
    const { plano, cor } = c.por_cima;
    const nome = plano && !nomes.has(plano) ? plano : crypto.randomUUID();
    nomes.add(nome);
    return { ...c, id: nome, cor: cor ?? null, por_cima: null };
  };
  const sem = (clips: Clip[]) => clips.filter((c) => c.bruto_id !== id).map(destapado);
  const ia = { ...p.ia, decisoes: p.ia.decisoes.filter((d) => d.por_cima?.de.bruto_id !== id) };
  const q = p.linha_do_tempo.faixas.some((f) => f.tipo === "video") ? comClips({ ...p, ia }, encostar(sem(clipsDeVideo(p))), p.linha_do_tempo.editada_a_mao) : p;
  return {
    ...q,
    brutos: p.brutos.filter((b) => b.id !== id),
    ...(p.gravacoes ? { gravacoes: gravacoesSem(p, id) } : {}),
    corte: {
      ...p.corte,
      transcricoes: p.corte.transcricoes.filter((t) => t.bruto_id !== id),
      sugestoes: p.corte.sugestoes.filter((s) => s.bruto_id !== id),
    },
    linha_do_tempo: { ...q.linha_do_tempo, faixas: q.linha_do_tempo.faixas.map((f) => ({ ...f, clips: f.clips.filter((c) => c.bruto_id !== id) })) },
    ia,
    // As legendas são da linha do tempo decidida; sem os clips dele ficariam com frases que já não estão lá.
    legendas: tinhaClips ? { ...p.legendas, blocos: [] } : p.legendas,
  };
}
