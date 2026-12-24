// O que o motor escolheu sem a IA, posto no projecto: que parte se vê de cada plano (`ia/recortar.rs`) e os planos que se chegam um pouco
// para disfarçar um corte a meio da fala (`ia/saltos.rs`). Só funções puras; quem as chama é acabarOVideo.ts.
import { imagemDoPlano } from "../camaras/camaras.ts";
import { clipsDeVideo } from "../corte/edicao.ts";
import type { Movimento, Projecto, Recorte } from "../corte/projecto";
import { comImagem, imagemDoClip } from "../imagem/doClip.ts";
import { recorteDe } from "../imagem/medidas.ts";
import { movimentoLivre } from "./publicidade.ts";

/** `null` = volta ao meio. */
export interface RecorteDoPlano {
  clip_id: string;
  recorte: Recorte | null;
}
export interface Saltos {
  planos: { clip_id: string; movimento: Movimento }[];
  cortes: number;
}

/** O que o Davi escolheu entretanto fica. */
export const comRecortes = (p: Projecto, escolhidos: RecorteDoPlano[]): Projecto =>
  clipsDeVideo(p).reduce((q, c) => {
    const novo = escolhidos.find((x) => x.clip_id === c.id);
    if (!novo || recorteDe(imagemDoClip(q, c.id), imagemDoPlano(p, c))?.por === "davi") return q;
    return comImagem(q, c.id, ({ recorte: _, ...i }) => (novo.recorte ? { ...i, recorte: novo.recorte } : i));
  }, p);

export function comSaltos(p: Projecto, { planos }: Saltos): Projecto {
  const livre = movimentoLivre(p);
  return clipsDeVideo(p).reduce((q, c) => {
    const novo = planos.find((x) => x.clip_id === c.id);
    return novo && livre(c.id) ? comImagem(q, c.id, (i) => ({ ...i, movimento: novo.movimento })) : q;
  }, p);
}
