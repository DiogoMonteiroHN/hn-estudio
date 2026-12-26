// Mudar o que se vê num plano sem mexer no resto: outro bocado dele, o corte com o seguinte, ou outro plano no lugar. O vídeo dura o mesmo, os
// outros cortes não saem do sítio, e o que está preso ao plano (frases, capítulos, sons, a passagem) fica no instante em que estava. Só funções
// puras: o que se mede na imagem, mede-se a seguir (`acertarPlano.ts`, em `ia/`).
import { gravacaoDe, imagensSeguidas } from "../camaras/camaras.ts";
import { imagemDoClip } from "../imagem/doClip.ts";
import { clipQueAbre } from "../ia/publicidade.ts";
import { clipsDeVideo, comClips, comTrecho, duracaoDoClip, encostar, PEDACO_MINIMO_MS, planoPreso } from "./edicao.ts";
import type { Clip, Decisao, ImagemDoClip, PecaDoMotion, Projecto } from "./projecto";

const entre = (x: number, min: number, max: number) => Math.round(Math.max(min, Math.min(Math.max(min, max), x)));
const duracaoDoBruto = (p: Projecto, id: string) => p.brutos.find((b) => b.id === id)?.media.duracao_ms ?? 0;

/** Os lados do que se vê neste sítio: um plano por cima de quem fala pode atravessar cortes da fala, e é um só. */
export const ladosDoPlano = (p: Projecto, clipId: string) => imagensSeguidas(p).find((x) => x.clips.some((c) => c.id === clipId));

export interface Substituto {
  bruto_id: string;
  inicio_ms: number;
}
interface NoBruto {
  bruto_id: string;
  ms: number;
}
/** Muda o que está escrito (posto ou por propor) de sítio no bruto. `para` recebe o plano a que está preso em `p`; `null` = fica como está. */
function comEscritos(p: Projecto, q: Projecto, para: (clip: Clip, ms: number, dura: number, tipo: string) => NoBruto | null): Projecto {
  const [clips, abre] = [clipsDeVideo(p), clipQueAbre(p)];
  const novo = (bruto_id: string, ms: number, dura: number, tipo: string) => {
    const c = planoPreso(clips, abre, bruto_id, ms);
    return c ? para(c, ms, dura, tipo) : null;
  };
  const pecas = q.motion?.pecas?.map((x) => {
    const n = novo(x.bruto_id, x.no_bruto_ms, x.duracao_ms, x.tipo);
    return n ? { ...x, bruto_id: n.bruto_id, no_bruto_ms: n.ms } : x;
  });
  const deCapitulo = <T extends { bruto_id: string; inicio_ms: number }>(v: T[], tipo: string) =>
    v.map((x) => {
      const n = novo(x.bruto_id, x.inicio_ms, 0, tipo);
      return n ? { ...x, bruto_id: n.bruto_id, inicio_ms: n.ms } : x;
    });
  return {
    ...q,
    ...(pecas && { motion: { ...q.motion, pecas } }),
    ...(q.ia && { ia: { ...q.ia, ...(q.ia.frases && { frases: deCapitulo(q.ia.frases, "frase") }), ...(q.ia.capitulos && { capitulos: deCapitulo(q.ia.capitulos, "capitulo") }) } }),
  };
}

/**
 * O que está preso a `c`, com o plano andado `anda` no bruto. Preso um pouco antes da entrada, no que um corte tirou, passava a ser do plano que
 * agora mostre esse bocado: só aí se encosta à entrada, porque quem voltar a esticar o plano conta com ele no sítio.
 */
function noMesmoPlano(q: Projecto, c: Clip, ms: number, anda = 0): number {
  const deQuem = planoPreso(clipsDeVideo(q), clipQueAbre(q), c.bruto_id, ms + anda);
  return (deQuem?.id === c.id ? ms : Math.max(ms, c.entrada_ms)) + anda;
}

/**
 * O que estava escrito num plano que já se tirou continua no projecto, sem se ver. Se este agora mostra esse bocado, não volta: calava o que o plano
 * já tem escrito. Fica para lá do fim do ficheiro, que nenhum plano mostra. `menos`: o tipo que pode voltar.
 */
function semOsEscondidos(p: Projecto, q: Projecto, menos?: string): Projecto {
  const ve = (x: Projecto, k: PecaDoMotion) => planoPreso(clipsDeVideo(x), clipQueAbre(x), k.bruto_id, k.no_bruto_ms) !== undefined;
  const eram = new Map(p.motion?.pecas?.map((k) => [k.id, k]));
  const volta = (k: PecaDoMotion) => k.ligado && k.tipo !== menos && eram.has(k.id) && !ve(p, eram.get(k.id)!) && ve(q, k);
  if (!q.motion?.pecas?.some(volta)) return q;
  return { ...q, motion: { ...q.motion, pecas: q.motion.pecas.map((k) => (volta(k) ? { ...k, no_bruto_ms: duracaoDoBruto(p, k.bruto_id) } : k)) } };
}

/** A escolha da IA que pôs este plano por cima passa a dizer o que lá está agora, e fica de quem a mudou: senão, desfazê-la não o tirava. */
function comOutraImagem(p: Projecto, { clips, visto }: { clips: Clip[]; visto: Clip }, { bruto_id, inicio_ms }: Substituto): Projecto {
  const toca = (a: { inicio_ms: number; fim_ms: number }, i: number, f: number) => a.inicio_ms < f && a.fim_ms > i;
  const dela = (x: Decisao) => {
    const d = x.estado === "feita" ? x.por_cima : undefined;
    return d && d.de.bruto_id === visto.bruto_id && toca(d.de, visto.entrada_ms, visto.saida_ms) && clips.some((c) => c.bruto_id === d.bruto_id && toca(d, c.entrada_ms, c.saida_ms));
  };
  const de = { bruto_id, inicio_ms, fim_ms: inicio_ms + visto.saida_ms - visto.entrada_ms };
  return { ...p, ia: { ...p.ia, decisoes: p.ia.decisoes.map((d) => (dela(d) ? { ...d, trancada: true, por_cima: { ...d.por_cima!, de } } : d)) } };
}

// ── Outro bocado do mesmo plano ──

/**
 * Em que instantes do ficheiro pode este plano começar, em intervalos: em todos menos por cima de outro plano do vídeo tirado do mesmo sítio. Além de
 * se ver duas vezes, o que está escrito nele prende-se ao primeiro que lá passe, e vinha parar a este.
 */
export function ondePodeComecar(p: Projecto, clipId: string): [number, number][] {
  const x = ladosDoPlano(p, clipId);
  if (!x || naoSeTroca(p, x.clips[0])) return [];
  // Um trecho mais depressa gasta mais bruto do que o plano dura.
  const aMais = (id: string, velocidade: number) => {
    const v = imagemDoClip(p, id)?.velocidade;
    return v && v.quanto > 1 ? (v.fim_ms - v.inicio_ms) * (v.quanto - 1) * velocidade : 0;
  };
  const dura = x.visto.saida_ms - x.visto.entrada_ms + aMais(clipId, x.visto.velocidade);
  // Conta o que se vê e o que se ouve; ao que está por cima da voz só o que se vê, porque o que está escrito se prende à voz. O que abre o anúncio
  // não conta: é um bocado de um destes.
  const abre = clipQueAbre(p);
  const outro = (c: Clip) => c.id !== abre && !x.clips.some((y) => y.id === c.id);
  const seOuvem = x.clips[0].por_cima ? [] : clipsDeVideo(p).filter(outro);
  const seVeem = imagensSeguidas(p).filter((y) => y.clips.every(outro)).map(({ visto: y }) => ({ ...y, saida_ms: y.saida_ms + aMais(y.id, y.velocidade) }));
  const outros = [...seOuvem, ...seVeem].filter((c) => c.bruto_id === x.visto.bruto_id);
  const partido = ([i, f]: [number, number], c: Clip): [number, number][] => [[i, Math.min(f, Math.floor(c.entrada_ms - dura))], [Math.max(i, Math.ceil(c.saida_ms)), f]];
  // Os vazios saem a cada plano: deixados para o fim, a lista dobrava em cada um, e catorze planos do mesmo ficheiro paravam o ecrã um minuto.
  const comLugar = (v: [number, number][]) => v.filter(([i, f]) => f >= i);
  return outros.reduce((livres, c) => comLugar(livres.flatMap((l) => partido(l, c))), comLugar([[0, Math.floor(duracaoDoBruto(p, x.visto.bruto_id) - dura)]]));
}

/** À volta do plano, quando a IA não o viu ou ele não dá para mais nada. */
const A_VOLTA_MS = 30_000;
/** Entre que instantes do ficheiro anda a barra: dentro do mesmo plano filmado, se a IA o viu e ele chega; senão, ali à volta. */
export function bocadosDoPlano(p: Projecto, clipId: string): [number, number] {
  const visto = ladosDoPlano(p, clipId)?.visto;
  if (!visto) return [0, 0];
  const agora = visto.entrada_ms;
  const livres = ondePodeComecar(p, clipId);
  const entreOs = (de: number, ate: number) => livres.map(([i, f]) => [Math.max(i, de), Math.min(f, ate)]).filter(([i, f]) => f >= i);
  const meio = (agora + visto.saida_ms) / 2;
  const x = p.ia?.planos?.find((y) => y.bruto_id === visto.bruto_id && y.inicio_ms <= meio && y.fim_ms > meio);
  const nele = x ? entreOs(Math.min(x.inicio_ms, agora), Math.max(x.fim_ms - (visto.saida_ms - agora), agora)) : [];
  const v = nele.reduce((t, [i, f]) => t + f - i, 0) >= 500 ? nele : entreOs(agora - A_VOLTA_MS, agora + A_VOLTA_MS);
  return [Math.min(agora, ...v.map((l) => l[0])), Math.max(agora, ...v.map((l) => l[1]))];
}

/** O mesmo plano, `ms` mais à frente (ou atrás) no ficheiro dele, a saltar o que já está no vídeo. Por cima de quem fala, só muda a imagem. */
export function deslizar(p: Projecto, clipId: string, ms: number): Projecto {
  const x = ladosDoPlano(p, clipId);
  const quer = (x?.visto.entrada_ms ?? 0) + ms;
  const perto = ondePodeComecar(p, clipId).map(([i, f]) => entre(quer, i, f) - quer).filter((d) => (ms > 0 ? ms + d > 0 : ms + d < 0));
  // No sentido em que se andou; sem mais nada livre desse lado, fica-se o mais perto que der.
  const adiante = perto.filter((d) => (ms > 0 ? d >= 0 : d <= 0));
  const desvio = (adiante.length > 0 ? adiante : perto).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
  const anda = desvio === undefined ? 0 : ms + desvio;
  if (!x || ms === 0 || anda === 0) return p;
  const ids = new Set(x.clips.map((c) => c.id));
  const clips = clipsDeVideo(p).map((c) => {
    if (!ids.has(c.id)) return c;
    return c.por_cima ? { ...c, por_cima: { ...c.por_cima, inicio_ms: c.por_cima.inicio_ms + anda } } : { ...c, entrada_ms: c.entrada_ms + anda, saida_ms: c.saida_ms + anda };
  });
  const q = comClips(p, clips, true);
  if (x.clips[0].por_cima) return comOutraImagem(q, x, { bruto_id: x.visto.bruto_id, inicio_ms: x.visto.entrada_ms + anda });
  const sons = q.sons?.map((s) => (ids.has(s.clip_id) ? { ...s, no_bruto_ms: s.no_bruto_ms + anda } : s));
  return semOsEscondidos(p, comEscritos(p, { ...q, ...(sons && { sons }) }, (c, no) => ({ bruto_id: c.bruto_id, ms: noMesmoPlano(q, c, no, ids.has(c.id) ? anda : 0) })));
}

// ── O corte com o plano seguinte ──

/** Quanto pode andar o corte entre este plano e o seguinte, para trás e para a frente, em ms de vídeo. */
export function folgaDoCorte(p: Projecto, clipId: string): [number, number] {
  const clips = clipsDeVideo(p);
  const i = clips.findIndex((c) => c.id === clipId);
  const [a, b] = [clips[i], clips[i + 1]];
  if (!a || !b) return [0, 0];
  const deCima = (c: Clip) => (c.por_cima ? [c.por_cima.inicio_ms, duracaoDoBruto(p, c.por_cima.bruto_id) - c.por_cima.inicio_ms - duracaoDoClip(c)] : [Infinity, Infinity]);
  const atras = Math.min(duracaoDoClip(a) - PEDACO_MINIMO_MS, b.entrada_ms / b.velocidade, deCima(b)[0]);
  const frente = Math.min(duracaoDoClip(b) - PEDACO_MINIMO_MS, (duracaoDoBruto(p, a.bruto_id) - a.saida_ms) / a.velocidade, deCima(a)[1]);
  return [Math.max(0, Math.floor(atras)), Math.max(0, Math.floor(frente))];
}

/** Em câmara lenta ou rápida nem todas as durações se conseguem: procura-se ao lado a que não muda a do vídeo. */
const AO_LADO = Array.from({ length: 41 }, (_, k) => (k % 2 ? (k + 1) / 2 : -k / 2));

/** O corte entre este plano e o seguinte, `ms` mais tarde (ou mais cedo): um estica o que o outro encolhe. */
export function moverCorte(p: Projecto, clipId: string, ms: number): Projecto {
  const antes = clipsDeVideo(p);
  const i = antes.findIndex((c) => c.id === clipId);
  const [atras, frente] = folgaDoCorte(p, clipId);
  const [a, b] = [antes[i], antes[i + 1]];
  if (!a || !b || entre(ms, -atras, frente) === 0) return p;
  const juntos = duracaoDoClip(a) + duracaoDoClip(b);
  const com = (anda: number): [Clip, Clip] => [comTrecho(a, a.entrada_ms, a.saida_ms + Math.round(anda * a.velocidade)), comTrecho(b, b.entrada_ms + Math.round(anda * b.velocidade), b.saida_ms)];
  const certo = AO_LADO.map((x) => entre(ms, -atras, frente) + x).find((x) => x !== 0 && x >= -atras && x <= frente && com(x).reduce((t, c) => t + duracaoDoClip(c), 0) === juntos);
  if (certo === undefined) return p;
  const [novoA, novoB] = com(certo);
  const clips = encostar(antes.map((c) => (c === a ? novoA : c === b ? novoB : c)));
  const [depoisA, depoisB] = [clips[i], clips[i + 1]];
  // Um som toca no instante em que tocava, ainda que agora se veja lá o outro plano.
  const dono = (c: Clip) => c.por_cima?.plano || c.id;
  const sons = p.sons?.map((s) => {
    const [era, de] = [a, b].flatMap((c, k) => (s.clip_id === c.id || s.clip_id === c.por_cima?.plano ? [[c, [depoisA, depoisB][k]]] : []))[0] ?? [];
    if (!era || !de || (s.no_bruto_ms >= de.entrada_ms && s.no_bruto_ms <= de.saida_ms)) return s;
    const quando = era.posicao_ms + (s.no_bruto_ms - era.entrada_ms) / era.velocidade;
    const outro = de === depoisA ? depoisB : depoisA;
    return { ...s, clip_id: dono(outro), no_bruto_ms: Math.round(outro.entrada_ms + (quando - outro.posicao_ms) * outro.velocidade) };
  });
  const q = comClips({ ...p, ...(sons && { sons }) }, clips, true);
  // O que está escrito é do plano dele: vai com o princípio, e não fica para lá do fim.
  return comEscritos(p, q, (c, no, dura) => {
    if (c.id === b.id && no < depoisB.entrada_ms) return { bruto_id: b.bruto_id, ms: depoisB.entrada_ms };
    if (c.id === a.id && no >= depoisA.saida_ms) return { bruto_id: a.bruto_id, ms: Math.max(depoisA.entrada_ms, depoisA.saida_ms - Math.round(Math.max(PEDACO_MINIMO_MS, dura) * a.velocidade)) };
    return null;
  });
}

// ── Outro plano no lugar ──

/** Quanto tempo tem de ter o plano que entra. */
export const duracaoDoLugar = (p: Projecto, clipId: string): number => (ladosDoPlano(p, clipId)?.clips ?? []).reduce((t, c) => t + duracaoDoClip(c), 0);

/** Porque é que este plano não se troca por outro; `null` se se pode. */
export function naoSeTroca(p: Projecto, clip: Clip): string | null {
  if (!clip.por_cima && gravacaoDe(p, clip.bruto_id)?.gravacao.confirmada) return "Este vídeo tem várias câmaras: aqui escolhe-se a câmara, no cartão dela.";
  return null;
}

/** O que passa do plano que sai para o que entra: o aspecto que se deu ao vídeo. O que se mediu ou escolheu naquela imagem não serve noutra. */
const soOAspecto = (i: ImagemDoClip, clip_id: string): ImagemDoClip => ({
  clip_id, rodas: i.rodas, curvas: i.curvas, uma_cor: null, nitidez: i.nitidez, cantos: i.cantos, grao: i.grao, camadas: i.camadas.filter((c) => !c.segue && !c.mascara), seguir: null, luz: [], movimento: null, ...(i.parada && { parada: true }),
});

/** As escolhas da IA sobre a imagem que saiu saem com ela: voltar a pô-las mexia na nova. A passagem é do sítio, e fica. */
const semAsDaImagem = (decisoes: Decisao[], ids: Set<string>): Decisao[] =>
  decisoes.flatMap((d): Decisao[] => {
    if ([d.movimento, d.velocidade, d.falta].some((x) => x && ids.has(x.clip_id))) return [];
    // O pormenor que abria o vídeo já lá não está: passa a ser um plano como os outros.
    if (d.abre && ids.has(d.abre.clip_id) && d.estado === "feita") return [{ ...d, estado: "desfeita" }];
    if (d.area !== "enquadramento" || !d.clip_ids.some((id) => ids.has(id))) return [d];
    return [{ ...d, clip_ids: d.clip_ids.filter((id) => !ids.has(id)), enquadramentos: d.enquadramentos?.filter((x) => !ids.has(x.clip_id)) }];
  });

/**
 * A cor do vídeo, se for uma só; senão a do estilo. A deste plano era para a imagem dele. Igual em planos de um ficheiro só, é o acerto desse
 * ficheiro: não serve a outro.
 */
function corDoVideo(p: Projecto, ids: Set<string>, entra: string): Clip["cor"] {
  const outros = clipsDeVideo(p).filter((c) => !ids.has(c.id));
  const deQuem = new Set(outros.map((c) => c.por_cima?.bruto_id ?? c.bruto_id));
  const eUmaSo = outros.length > 0 && outros.every((c) => JSON.stringify(c.cor ?? null) === JSON.stringify(outros[0].cor ?? null));
  return eUmaSo && (deQuem.size > 1 || deQuem.has(entra)) ? (outros[0].cor ?? null) : (p.ritmo.visual.cor ?? null);
}

/**
 * Outro plano no lugar deste, com a mesma duração. O que se ouvia nele sai com ele: para tapar quem fala, é `ia_por_cima_por`. Num plano que já
 * está por cima, a fala fica, e os lados de um que atravessa cortes mudam todos. Fica com o nome do que sai, para a passagem, os sons e as
 * escolhas da IA darem com ele.
 */
export function trocarPlano(p: Projecto, clipId: string, novo: Substituto): Projecto {
  const x = ladosDoPlano(p, clipId);
  const dura = duracaoDoLugar(p, clipId);
  const bruto = p.brutos.find((b) => b.id === novo.bruto_id);
  if (!x || !bruto || bruto.media.duracao_ms < dura) return p;
  const inicio_ms = entre(novo.inicio_ms, 0, bruto.media.duracao_ms - dura);
  const ids = new Set(x.clips.map((c) => c.id));
  const cor = corDoVideo(p, ids, bruto.id);
  let passou = 0;
  const trocados = clipsDeVideo(p).map((c): Clip => {
    if (!ids.has(c.id)) return c;
    if (!c.por_cima) return { id: c.id, bruto_id: bruto.id, entrada_ms: inicio_ms, saida_ms: inicio_ms + dura, posicao_ms: c.posicao_ms, velocidade: 1, cor };
    // O que está por baixo (`plano`, `cor`) fica guardado, para voltar quando se tira o de cima.
    const por_cima = { ...c.por_cima, bruto_id: bruto.id, inicio_ms: inicio_ms + passou };
    passou += duracaoDoClip(c);
    return { ...c, cor, por_cima };
  });
  const q = comClips(p, trocados, true);
  const aspecto = p.imagem.clips.filter((i) => ids.has(i.clip_id)).map((i) => soOAspecto(i, i.clip_id));
  const comImagens: Projecto = {
    ...q,
    ia: { ...q.ia, decisoes: semAsDaImagem(q.ia.decisoes, ids) },
    imagem: { ...q.imagem, clips: [...q.imagem.clips.filter((i) => !ids.has(i.clip_id)), ...aspecto] },
  };
  if (x.clips[0].por_cima) return comOutraImagem(comImagens, x, { bruto_id: bruto.id, inicio_ms });
  const [c] = x.clips;
  const noNovo = (ms: number) => inicio_ms + entre((ms - c.entrada_ms) / c.velocidade, 0, dura - 1);
  const sons = p.sons?.map((s) => (s.clip_id === c.id ? { ...s, no_bruto_ms: noNovo(s.no_bruto_ms) } : s));
  const comTexto = comEscritos(p, { ...comImagens, ...(sons && { sons }) }, (y, no, _, tipo) => {
    // O nome é de quem se via: sai com essa imagem, e volta com ela.
    if (tipo === "nome") return null;
    return y.id === c.id ? { bruto_id: bruto.id, ms: noNovo(no) } : { bruto_id: y.bruto_id, ms: noMesmoPlano(comImagens, y, no) };
  });
  return semOsEscondidos(p, comTexto, "nome");
}

// ── Pôr no projecto de agora o que se mediu à parte ──

/** `medido` fez-se sobre `base`, fora da fila. `null` se entretanto mudou alguma coisa de que a conta dependia; o resto que se fez fica. */
export function comMudanca(p: Projecto, base: Projecto, medido: Projecto): Projecto | null {
  const chave = (x: Projecto) =>
    JSON.stringify([
      x.linha_do_tempo, x.brutos.map((b) => b.id), x.imagem, x.sons, x.gravacoes, x.ia.decisoes, x.ia.frases, x.ia.capitulos, x.objectivo, x.destino, x.ritmo,
      x.motion.pecas?.map((k) => [k.id, k.bruto_id, k.no_bruto_ms]),
    ]);
  if (p !== base && chave(p) !== chave(base)) return null;
  const sitios = new Map(medido.motion.pecas?.map((k) => [k.id, { bruto_id: k.bruto_id, no_bruto_ms: k.no_bruto_ms }]));
  return {
    ...p,
    linha_do_tempo: medido.linha_do_tempo, imagem: medido.imagem, ...(medido.sons && { sons: medido.sons }),
    ia: { ...p.ia, decisoes: medido.ia.decisoes, ...(medido.ia.frases && { frases: medido.ia.frases }), ...(medido.ia.capitulos && { capitulos: medido.ia.capitulos }) },
    motion: p.motion.pecas ? { ...p.motion, pecas: p.motion.pecas.map((k) => ({ ...k, ...sitios.get(k.id) })) } : p.motion,
  };
}
