// As escolhas entre os planos: transições, o que falta e que câmara se vê. Só funções puras.
import { clipsDeVideo } from "../corte/edicao.ts";
import type { Clip, Decisao, Projecto } from "../corte/projecto";
import { comImagem, imagemDoClip } from "../imagem/doClip.ts"; // imagem
import { comPlanoNoVideo } from "./juntar.ts";

/** Junta o que a IA escolheu sobre `base`. `null` se entretanto os planos ou as escolhas mudaram: já não encaixa. */
export function comEscolhas(p: Projecto, base: Projecto, novo: Projecto): Projecto | null {
  const chave = (x: Projecto) => JSON.stringify([x.objectivo, clipsDeVideo(x), x.ia.decisoes, x.imagem.transicoes, x.gravacoes]);
  if (chave(p) !== chave(base)) return null;
  return { ...p, ia: { ...p.ia, decisoes: novo.ia.decisoes }, imagem: novo.imagem, sons: novo.sons, linha_do_tempo: novo.linha_do_tempo };
}

const comEstado = (p: Projecto, id: string, estado: string): Projecto["ia"] => ({
  ...p.ia,
  decisoes: p.ia.decisoes.map((d) => (d.id === id ? { ...d, estado, trancada: false } : d)),
});

/** A que clip diz respeito, se ainda está no vídeo. */
export const clipDaEscolha = (p: Projecto, d: Decisao): Clip | undefined => {
  const id = d.passagem?.clip_id ?? d.movimento?.clip_id ?? d.velocidade?.clip_id ?? d.falta?.clip_id;
  return clipsDeVideo(p).find((c) => c.id === id);
};

export type ComoEsta = "feita" | "mudada" | "tirada" | "desfeita";
/** Uma transição ou um movimento da IA, como está no vídeo: o Davi pode tê-la mudado ou tirado em Efeitos. */
export function comoEsta(p: Projecto, d: Decisao): ComoEsta {
  if (d.estado !== "feita") return "desfeita";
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
