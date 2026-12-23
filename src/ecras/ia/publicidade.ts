// O que um vídeo com a luz de publicidade leva a mais: a câmara a andar devagar em todos os planos, e cortes secos na batida. Só
// funções puras; quem as chama é acabarOVideo.ts.
import { clipsDeVideo, duracaoDoClip } from "../corte/edicao.ts";
import type { Clip, Decisao, Projecto } from "../corte/projecto";
import { comImagem, imagemDoClip } from "../imagem/doClip.ts";

/** Quanto se aproxima ou recua num plano. Até 1,1 o motor deixa-o andar mesmo que o produto já esteja cortado (`imagem/realizar.rs`). */
const DEVAGAR = 1.07;
const SEMPRE_IGUAL: [number, number, number, number] = [0.33, 0.33, 0.67, 0.67];

/** Menos palavras do que isto não são uma explicação (`VOZ_PALAVRAS`, em `ia/publicidade.rs`). */
const VOZ_PALAVRAS = 10;
/** Há alguém a explicar no que ficou no vídeo: a luz de publicidade escurecia tudo à volta do produto, e a pessoa com isso. */
export const alguemExplica = (p: Projecto): boolean => {
  const clips = clipsDeVideo(p);
  const ditas = p.corte.transcricoes.flatMap((t) => t.palavras.filter((w) => clips.some((c) => c.bruto_id === t.bruto_id && w.inicio_ms < c.saida_ms && w.fim_ms > c.entrada_ms)));
  return ditas.length >= VOZ_PALAVRAS;
};

/** Onde está o produto em cada plano, medido na imagem. Mede-se em cada montagem: o trecho pode ser outro. */
export const comProdutos = (p: Projecto, clips: Pick<Clip, "id">[], caixas: ([number, number, number, number] | null)[]): Projecto =>
  clips.reduce<Projecto>((q, c, k) => comImagem(q, c.id, (i) => ({ ...i, produto: caixas[k] ?? null })), p);

/** Sem as transições, os movimentos e as mudanças de velocidade que a IA pôs e que ninguém trancou. */
export function semAsDaIa(p: Projecto): Projecto {
  const solta = (d: Decisao) => !d.trancada && ((["passagem", "movimento", "velocidade"].includes(d.area) && d.estado === "feita") || (d.area === "falta" && d.estado === "proposta"));
  const trancadas = new Set(p.ia.decisoes.filter((d) => d.trancada).flatMap((d) => [d.passagem?.clip_id && `t ${d.passagem.clip_id}`, d.movimento?.clip_id && `m ${d.movimento.clip_id}`, d.velocidade?.clip_id && `v ${d.velocidade.clip_id}`]));
  const q = p.imagem.clips.reduce((q, { clip_id: id, movimento: m, velocidade: v }) => {
    const [tiraM, tiraV] = [m?.por === "ia" && m.tipo !== "fixar" && !trancadas.has(`m ${id}`), v?.por === "ia" && !trancadas.has(`v ${id}`)];
    return tiraM || tiraV ? comImagem(q, id, (i) => ({ ...i, ...(tiraM && { movimento: null }), ...(tiraV && { velocidade: null }) })) : q;
  }, p);
  return {
    ...q,
    imagem: { ...q.imagem, transicoes: q.imagem.transicoes.filter((t) => t.por !== "ia" || trancadas.has(`t ${t.clip_id}`)) },
    ia: { ...q.ia, decisoes: q.ia.decisoes.filter((d) => !solta(d)) },
  };
}

/** Sem a câmara lenta de uma montagem de publicidade, quando o vídeo já não o é. */
export const semCamaraLenta = (p: Projecto): Projecto =>
  p.imagem.clips.filter((x) => x.movimento?.por === "montagem").reduce((q, x) => comImagem(q, x.clip_id, (i) => ({ ...i, movimento: null })), p);

/**
 * A câmara a andar devagar em cada plano, à volta do produto: ora se aproxima, ora recua, e no último aproxima-se. Um movimento escolhido fica,
 * e um plano que alguém quis parado também. */
export function comCamaraLenta(p: Projecto): Projecto {
  const clips = clipsDeVideo(p);
  const decididos = new Set(p.ia.decisoes.filter((d) => d.trancada || d.estado === "desfeita").flatMap((d) => (d.movimento ? [d.movimento.clip_id] : [])));
  return clips.reduce((q, c, k) => {
    const i = imagemDoClip(q, c.id);
    if ((i?.movimento && i.movimento.por !== "montagem") || i?.parada || decididos.has(c.id)) return q;
    const foco: [number, number] = i?.produto ? [i.produto[0] + i.produto[2] / 2, i.produto[1] + i.produto[3] / 2] : [0.5, 0.5];
    const tipo = (clips.length - 1 - k) % 2 === 0 ? "aproximar" : "recuar";
    return comImagem(q, c.id, (i) => ({
      ...i,
      movimento: { tipo, inicio_ms: 0, fim_ms: duracaoDoClip(c), quanto: DEVAGAR, foco, curva: SEMPRE_IGUAL, desfoque: false, porque: "A câmara anda devagar, como num anúncio.", por: "montagem" },
    }));
  }, p);
}
