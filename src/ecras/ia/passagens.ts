// As escolhas entre os planos: transições, o que falta e que câmara se vê. Só funções puras.
import { clipsDeVideo, comClips } from "../corte/edicao.ts";
import type { Clip, Decisao, Projecto } from "../corte/projecto";
import { comImagem, imagemDoClip } from "../imagem/doClip.ts"; // imagem
import type { Enquadramento, Postos } from "./api";
import { comPlanoNoVideo } from "./juntar.ts";

/** Junta o que a IA escolheu sobre `base`. `null` se entretanto os planos, a imagem ou as escolhas mudaram: já não encaixa, e apagava o que se fez. */
export function comEscolhas(p: Projecto, base: Projecto, novo: Projecto): Projecto | null {
  const chave = (x: Projecto) => JSON.stringify([x.objectivo, clipsDeVideo(x), x.ia.decisoes, x.imagem, x.sons, x.gravacoes]);
  if (chave(p) !== chave(base)) return null;
  return { ...p, ia: { ...p.ia, decisoes: novo.ia.decisoes }, imagem: novo.imagem, sons: novo.sons, linha_do_tempo: novo.linha_do_tempo };
}

/** Com os planos por cima postos, ou tirados. O que se ouve é igual: não conta como mexido à mão, e a música e as batidas ficam. */
export const comPostos = (p: Projecto, x: Postos): Projecto => {
  const q = comClips(p, x.clips, p.linha_do_tempo.editada_a_mao);
  return { ...q, ia: { ...q.ia, decisoes: x.decisoes } };
};

const comEstado = (p: Projecto, id: string, estado: string): Projecto["ia"] => ({
  ...p.ia,
  decisoes: p.ia.decisoes.map((d) => (d.id === id ? { ...d, estado, trancada: false } : d)),
});

/** A que clip diz respeito, se ainda está no vídeo. */
export const clipDaEscolha = (p: Projecto, d: Decisao): Clip | undefined => {
  if (d.area === "enquadramento") {
    const clips = clipsDeVideo(p); // depois de montar outra vez, os planos são outros: a escolha continua à vista
    return clips.find((c) => d.clip_ids.includes(c.id)) ?? clips[0];
  }
  const id = d.passagem?.clip_id ?? d.movimento?.clip_id ?? d.velocidade?.clip_id ?? d.falta?.clip_id;
  return clipsDeVideo(p).find((c) => c.id === id);
};

/** O plano tem a unha posta no sítio dos outros pela IA, e o Davi não lhe mexeu. */
const eAcerto = (p: Projecto, clipId: string): boolean => {
  const m = imagemDoClip(p, clipId)?.movimento;
  return m?.tipo === "fixar" && m.por === "ia";
};
const semAcerto = (p: Projecto, ids: string[]): Projecto => ids.filter((id) => eAcerto(p, id)).reduce((q, id) => comImagem(q, id, (i) => ({ ...i, movimento: null })), p);
/** Só nos planos que ainda estão no vídeo e em que ninguém pôs outro movimento. */
const comAcerto = (p: Projecto, d: Decisao): Projecto => {
  const ha = new Set(clipsDeVideo(p).map((c) => c.id));
  return (d.enquadramentos ?? [])
    .filter((x) => d.clip_ids.includes(x.clip_id) && ha.has(x.clip_id) && !imagemDoClip(p, x.clip_id)?.movimento)
    .reduce((q, x) => comImagem(q, x.clip_id, (i) => ({ ...i, movimento: x.movimento })), p);
};

/** O enquadramento igual, no lugar do que lá estava. Uma escolha que ele desfez ou trancou entretanto fica. */
export function comEnquadramento(p: Projecto, e: Enquadramento): Projecto {
  const minha = (d: Decisao) => d.area === "enquadramento";
  if ((!e.decisao && e.tirar.length === 0) || p.ia.decisoes.some((d) => minha(d) && (d.trancada || d.estado !== "feita"))) return p;
  const limpo = semAcerto(p, e.tirar);
  const q = e.decisao ? comAcerto(limpo, e.decisao) : limpo;
  return { ...q, ia: { ...q.ia, decisoes: [...(e.decisao ? [e.decisao] : []), ...q.ia.decisoes.filter((d) => !minha(d))] } };
}

/** Está pedido, mas nenhum dos planos dele está no vídeo: montou-se outra vez, e é preciso voltar a escolher. */
export const porAcertar = (p: Projecto): boolean => p.ia.decisoes.some((d) => d.area === "enquadramento" && d.estado === "feita" && !d.trancada && !clipsDeVideo(p).some((c) => eAcerto(p, c.id)));

/** Deixa os planos como foram filmados, ou volta a acertá-los. */
export function trocarEnquadramento(p: Projecto, id: string): Projecto {
  const d = p.ia.decisoes.find((x) => x.id === id);
  if (!d?.enquadramentos) return p;
  const pondo = comoEsta(p, d) !== "feita";
  // Ao tirar, todos: um plano que ele dividiu entretanto já não está na lista.
  return { ...(pondo ? comAcerto(p, d) : semAcerto(p, p.imagem.clips.map((c) => c.clip_id))), ia: comEstado(p, id, pondo ? "feita" : "desfeita") };
}

export type ComoEsta = "feita" | "mudada" | "tirada" | "desfeita";
/** Uma transição ou um movimento da IA, como está no vídeo: o Davi pode tê-la mudado ou tirado em Efeitos. */
export function comoEsta(p: Projecto, d: Decisao): ComoEsta {
  if (d.estado !== "feita") return "desfeita";
  if (d.area === "enquadramento") return d.clip_ids.some((id) => eAcerto(p, id)) ? "feita" : "tirada";
  const t = d.movimento
    ? imagemDoClip(p, d.movimento.clip_id)?.movimento
    : d.velocidade ? imagemDoClip(p, d.velocidade.clip_id)?.velocidade : p.imagem.transicoes.find((x) => x.clip_id === d.passagem?.clip_id);
  return !t ? "tirada" : t.por === "ia" ? "feita" : "mudada";
}

/** Tira a transição que a IA pôs (fica corte seco), ou volta a pô-la como ela a escolheu. */
export function trocarPassagem(p: Projecto, id: string): Projecto {
  const d = p.ia.decisoes.find((x) => x.id === id);
  if (!d?.passagem) return p;
  const outras = p.imagem.transicoes.filter((t) => t.clip_id !== d.passagem!.clip_id);
  const pondo = comoEsta(p, d) !== "feita";
  return { ...p, imagem: { ...p.imagem, transicoes: pondo ? [...outras, d.passagem] : outras }, ia: comEstado(p, id, pondo ? "feita" : "desfeita") };
}

/** O mesmo, para um movimento de câmara ou uma mudança de tempo: tira-se, ou volta a pôr-se. */
export function trocarNoPlano(p: Projecto, id: string): Projecto {
  const d = p.ia.decisoes.find((x) => x.id === id);
  const que = d?.movimento ?? d?.velocidade;
  if (!d || !que) return p;
  const pondo = comoEsta(p, d) !== "feita";
  const novo = d.movimento ? { movimento: pondo ? d.movimento.movimento : null } : { velocidade: pondo ? d.velocidade!.velocidade : null };
  return { ...comImagem(p, que.clip_id, (i) => ({ ...i, ...novo })), ia: comEstado(p, id, pondo ? "feita" : "desfeita") };
}

/** O plano a seguir ao qual entra o que falta. */
export function antesDe(p: Projecto, clipId: string): string {
  const clips = clipsDeVideo(p);
  return clips[clips.findIndex((c) => c.id === clipId) - 1]?.id ?? "no-inicio";
}

/** Põe no vídeo o plano filmado que a IA achou para aqui. */
export function porFalta(p: Projecto, id: string, novoId: string): Projecto {
  const d = p.ia.decisoes.find((x) => x.id === id);
  if (!d?.falta?.trecho || !clipDaEscolha(p, d)) return p;
  const q = comPlanoNoVideo(p, d.falta.trecho.bruto_id, d.falta.trecho, antesDe(p, d.falta.clip_id), novoId);
  return q === p ? p : { ...q, ia: comEstado(q, id, "feita") };
}
export const semFalta = (p: Projecto, id: string): Projecto => ({ ...p, ia: comEstado(p, id, "desfeita") });
