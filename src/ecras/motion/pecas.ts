// Imagem · Peças entre partes: abertura de capítulo, nome do passo e o detalhe de um plano que ficou de fora. Nada disto se gera:
// é letra da marca e imagem filmada. Só funções puras; onde cada uma fica é de `tempos.ts` (e `motion/mod.rs`, igual).
import type { Clip, PecaDoMotion, PlanoVisto, Projecto } from "../corte/projecto";
import { clipsDeVideo, duracaoDoClip } from "../corte/edicao.ts";
import { ondeFicamOsCapitulos } from "../ia/objectivos.ts";
import { comPlanoNoVideo, trechoBom } from "../ia/juntar.ts";
import { ePublicidade } from "../imagem/acabamento.ts";
import { vistoEm } from "../imagem/assunto.ts";
import { comImagem } from "../imagem/doClip.ts";
import { clipDaPeca, lugarDaFrase } from "./sitio.ts";
import { ondeFicamAsPecas, semTituloDesde } from "./tempos.ts";

export type TipoDePeca = PecaDoMotion["tipo"];
const DURA: Record<TipoDePeca, number> = { capitulo: 3000, passo: 4000, frase: 3000, nome: 3500 };
/** Entre dois nomes de passo, pelo menos isto: mais juntos, só se lia texto. */
const ENTRE_PASSOS_MS = 2500;
const MAXIMO_DE_PASSOS = 12;
/** Menos do que isto não se lê. */
const FRASE_MINIMA_MS = 1200;

export type Sitio = Pick<PecaDoMotion, "tipo" | "bruto_id" | "no_bruto_ms" | "texto">;

export const novaPeca = (s: Sitio, por: string, id: string): PecaDoMotion => ({
  ...s, id, por, ligado: true, texto_2: "", inicio_ms: 0, duracao_ms: DURA[s.tipo], cor: null, logo_id: null, imagem: null, desenho: null,
});

export const comPecas = (p: Projecto, pecas: PecaDoMotion[]): Projecto => ({ ...p, motion: { ...p.motion, pecas } });
export const mudarPeca = (p: Projecto, id: string, com: Partial<PecaDoMotion>): Projecto => comPecas(p, (p.motion.pecas ?? []).map((x) => (x.id === id ? { ...x, ...com } : x)));
/** Fica guardada, desligada: senão voltava na vez seguinte, e com o texto da IA, se alguém o tinha corrigido antes de a tirar. */
export const tirarPeca = (p: Projecto, id: string): Projecto =>
  comPecas(p, (p.motion.pecas ?? []).map((x) => (x.id !== id ? x : { ...x, ligado: false, por: "davi", imagem: null, desenho: null })));

const total = (p: Projecto) => clipsDeVideo(p).reduce((t, c) => t + duracaoDoClip(c), 0);
export const pecasNoVideo = (p: Projecto) => ondeFicamAsPecas(p, total(p));

/** O número de cada peça, pela ordem em que aparece no vídeo. Uma sozinha não leva número. */
export function numeros(p: Projecto): Map<string, string> {
  const v = pecasNoVideo(p);
  return new Map((["capitulo", "passo"] as const).flatMap((tipo) => {
    const dele = v.filter((x) => x.peca.tipo === tipo);
    return dele.length > 1 ? dele.map((x, i): [string, string] => [x.peca.id, String(i + 1)]) : [];
  }));
}

/** O que vai por baixo do texto: o número da parte ou, num nome, o que a pessoa faz. */
export const segundaLinha = (x: PecaDoMotion, nums: Map<string, string>): string => (x.tipo === "nome" ? x.texto_2 : (nums.get(x.id) ?? ""));

/** O instante do bruto debaixo do cursor, para prender uma peça ali. */
export const sitioEm = (clip: Clip, t: number, tipo: TipoDePeca, texto: string): Sitio => ({
  tipo, texto, bruto_id: clip.bruto_id, no_bruto_ms: Math.round(clip.entrada_ms + Math.max(0, Math.min(duracaoDoClip(clip) - 1, t - clip.posicao_ms)) * clip.velocidade),
});

/** Uma frase curta para ler de relance: sem ponto no fim e, se for comprida, até à primeira vírgula. */
export function nomeCurto(t: string): string {
  const s = t.trim().replace(/[.!…]+$/, "");
  return s.length > 34 && s.indexOf(",") > 6 ? s.slice(0, s.indexOf(",")) : s;
}

// ── Um nome nunca afirma mais do que se vê ou se ouve ──

const simples = (t: string) => t.toLocaleLowerCase("pt-PT").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
// «30g» lê-se como «30 g».
const palavras = (t: string) => simples(t).replace(/(\d)([a-z])/g, "$1 $2").split(/[^a-z0-9]+/).filter(Boolean);
const PROMESSA = /\b(dura(m|r|douro|doura|cao)?|garant\w*|melhor(es)?|perfeit[oa]s?|nunca|sempre|sem (dor|lascar|estragar|danificar|quimic\w*)|segur[oa]s?|saudave(l|is)|cura(r|do|da)?|seca(gem|r|do|da)?|catalisa\w*|minutos?|segundos?|semanas?|dias?|horas?|resistente|inquebrave(l|is)|hipoalergenic\w*|vegan\w*|profissional)\b/;

/** Um tempo, um número, uma promessa ou um nome próprio (de produto, de marca): coisas que uma imagem não prova. */
export const afirma = (t: string): boolean => /\d|[®™%]/.test(t) || PROMESSA.test(simples(t)) || /\s[A-ZÀ-Þ]/.test(t.trim());

/** Gestos que se reconhecem só de os ver, como a IA os escreve e como ficam no vídeo. */
const GESTOS: Record<string, string> = {
  lima: "Limar", lixa: "Lixar", pole: "Polir", polir: "Polir", pinta: "Pintar", desenha: "Desenhar", empurra: "Empurrar", corta: "Cortar", limpa: "Limpar", retira: "Retirar",
  tira: "Tirar", remove: "Remover", molda: "Moldar", decora: "Decorar", cola: "Colar", alisa: "Alisar", contorna: "Contornar", encaixa: "Encaixar", massaja: "Massajar", hidrata: "Hidratar",
};
/** E o que têm nas mãos, se uma imagem chega para o dizer. Um gel, uma base e um verniz parecem o mesmo: esses, só ditos ou escritos. */
const EM_QUE = /^(unhas?|cuticulas?|pontas?|bordas?|laterais|petalas?|flor(es)?|folhas?|linhas?|riscos?|tracos?|pontos|bolinhas|contornos?|desenhos?|coracao|coracoes|estrelas?|borboletas?|pedras|brilhantes|moldes?|maos?|dedos?)$/;

const SEM_COR = /^(base|top|coat|transparente|incolor|brilho|finalizador|primer|gel|acrilico|oleo)$/;

/** O gesto de um plano, sem produto, número nem adjectivo: «Pinta a primeira pétala vermelha no polegar» é «Pintar a pétala». `null` se a imagem não chega. */
export function gestoVisto(descricao: string): string | null {
  // «Continua a limar a ponta» é o mesmo gesto.
  const ditas = descricao.replace(/^\s*(continua|volta) a /i, "").split(/[^\p{L}]+/u).filter(Boolean);
  const v = ditas.map(simples);
  if (v.includes("lampada") && /^(poe|mete|coloca|seca|cura|mao|maos)$/.test(v[0] ?? "")) return "Secar na lâmpada";
  // Que produto é, a imagem não diz; que se está a dar cor à unha, sim.
  if (/^(pinta|pintar|aplica|aplicar|passa|passar)$/.test(v[0] ?? "") && v.includes("verniz") && v.some((w) => /^unhas?$/.test(w)) && !v.some((w) => SEM_COR.test(w))) {
    return v.includes("unhas") ? "Pintar as unhas" : "Pintar a unha";
  }
  const primeira = Object.keys(GESTOS).find((g) => v[0] === g || v[0] === simples(GESTOS[g]));
  if (!primeira) return null;
  const onde = v.findIndex((w, i) => i > 0 && i < 6 && EM_QUE.test(w));
  // «Pinta com o pincel fino na unha»: o que vem depois de um «com» já não é aquilo em que se mexe.
  const artigo = ["a", "o", "as", "os"].includes(v[1]) ? v[1] : null;
  if (onde < 0 || !artigo || v.slice(1, onde).some((w) => ["com", "de", "do", "da", "em", "no", "na", "e", "para"].includes(w))) return null;
  return `${GESTOS[primeira]} ${artigo} ${ditas[onde].toLocaleLowerCase("pt-PT")}`;
}

/** Tudo o que o nome diz ouviu-se neste trecho. */
function ouviuSe(p: Projecto, bruto_id: string, i: number, f: number, nome: string): boolean {
  const ditas = new Set((p.corte.transcricoes.find((t) => t.bruto_id === bruto_id)?.palavras ?? []).filter((w) => w.fim_ms > i && w.inicio_ms < f).flatMap((w) => palavras(w.texto)));
  const nomes = palavras(nome).filter((w) => w.length > 2 || /\d/.test(w));
  return nomes.length > 0 && nomes.every((w) => ditas.has(w));
}

/** Está escrito assim, palavra por palavra, no que se vai publicar com o vídeo: a data de uma linha com o local de outra não serve. */
function estaEscrito(p: Projecto, texto: string): boolean {
  const escrito = palavras(p.ia?.percebido?.publicacao ?? "");
  const partes = texto.split("·").map(palavras);
  return partes.every((b) => b.length > 0 && escrito.some((_, i) => b.every((w, j) => escrito[i + j] === w)));
}

/** Ouve-se alguém neste trecho. */
const fala = (p: Projecto, bruto_id: string, i: number, f: number): boolean =>
  (p.corte.transcricoes.find((t) => t.bruto_id === bruto_id)?.palavras ?? []).some((w) => w.inicio_ms < f && w.fim_ms > i);

/** O título e uma frase que dizem o mesmo por palavras iguais: só se escreve uma vez. */
const asMesmas = (t: string) => palavras(t).join(" ");

/** O que estava escrito e alguém tirou (`tirarPeca`) não se propõe outra vez: nem o mesmo texto, nem naquele sítio, que podia estar corrigido. */
const tirada = (p: Projecto, s: Sitio): boolean =>
  (p.motion.pecas ?? []).some((x) => !x.ligado && x.tipo === s.tipo && (asMesmas(x.texto) === asMesmas(s.texto) || (x.bruto_id === s.bruto_id && Math.abs(x.no_bruto_ms - s.no_bruto_ms) < 1500)));

/** Num anúncio diz-se pouco. */
const FRASES_DE_ANUNCIO = 3;

export interface PropostaDePeca extends Sitio {
  /** De onde vem o nome: ouviu-se, está no título da peça ou no texto a publicar, a IA leu-o no rótulo, é um gesto que se reconhece de o ver, ou é só o que ela viu na imagem. */
  de: "fala" | "titulo" | "publicacao" | "rotulo" | "gesto" | "imagem";
}

/** As frases: uma por ideia, e só onde há lugar ao lado do que interessa. */
function proporFrases(p: Projecto): PropostaDePeca[] {
  const ja = pecasNoVideo(p);
  const a = p.motion.abertura;
  const livreDe = semTituloDesde(p);
  const doTitulo = new Set(palavras(p.peca?.titulo ?? ""));
  let ultima = -Infinity;
  const anuncio = ePublicidade(p);
  const ditasJa = new Set(ja.filter((x) => x.peca.tipo === "frase").map((x) => asMesmas(x.peca.texto)));
  const titulo = a.ligado && a.texto ? asMesmas(a.texto) : null;
  return (p.ia?.frases ?? []).flatMap((f): PropostaDePeca[] => {
    const clip = clipDaPeca(p, { bruto_id: f.bruto_id, no_bruto_ms: f.inicio_ms });
    if (!clip) return [];
    const fim = clip.posicao_ms + duracaoDoClip(clip);
    const quando = Math.max(clip.posicao_ms + Math.max(0, f.inicio_ms - clip.entrada_ms) / clip.velocidade, livreDe);
    // Enquanto alguém fala já há legendas; só um vídeo de produto leva as duas coisas.
    if (p.objectivo?.codigo !== "produto" && fala(p, clip.bruto_id, clip.entrada_ms, clip.saida_ms)) return [];
    if (fim - quando < FRASE_MINIMA_MS || Math.abs(quando - ultima) < FRASE_MINIMA_MS || ja.some((x) => x.inicio_ms < fim && x.fim_ms > quando)) return [];
    // Num anúncio, se a frase não se prova, serve o nome que se leu no produto.
    for (const texto of new Set([nomeCurto(f.titulo), ...(anuncio ? [nomeCurto(f.lido ?? "")] : [])])) {
      if (!texto || ditasJa.has(asMesmas(texto)) || asMesmas(texto) === titulo || (anuncio && ditasJa.size >= FRASES_DE_ANUNCIO)) continue;
      const s = sitioEm(clip, quando, "frase", texto);
      if (tirada(p, s)) continue;
      const [ditas, comNumero] = [palavras(texto), /\d/.test(texto)];
      const noTitulo = ditas.length > 0 && ditas.every((w) => doTitulo.has(w) || (!comNumero && w.length < 3));
      const noRotulo = () => {
        const visto = new Set(palavras(`${f.lido ?? ""} ${vistoEm(p, clip)?.descricao ?? ""}`));
        return anuncio && !comNumero && !PROMESSA.test(simples(texto)) && /[A-ZÀ-Þ]/.test(texto) && ditas.length > 0 && ditas.every((w) => visto.has(w));
      };
      const de = ouviuSe(p, clip.bruto_id, s.no_bruto_ms - 3000, clip.saida_ms, texto) ? "fala" : noTitulo ? "titulo" : estaEscrito(p, texto) ? "publicacao" : noRotulo() ? "rotulo" : "imagem";
      // Um número, um nome ou uma promessa que ninguém escreveu nem disse, não se propõe.
      if (de === "imagem" && afirma(texto)) continue;
      const lugar = lugarDaFrase(p, { ...s, duracao_ms: DURA.frase });
      // Num anúncio, sem se saber onde está o produto também não se põe: ninguém a vai confirmar antes de ver o vídeo.
      if (lugar === "tapa" || (anuncio && lugar === "por_ver")) continue;
      ultima = quando;
      ditasJa.add(asMesmas(texto));
      return [{ ...s, de }];
    }
    return [];
  });
}

/** O que se propõe: os capítulos, se os houver; senão os passos, num vídeo de técnica, ou as frases, nos outros. */
export function proporPecas(p: Projecto): PropostaDePeca[] {
  const clips = clipsDeVideo(p);
  // O nome de quem fala é em baixo: não ocupa o lugar de nenhuma.
  const ja = pecasNoVideo(p).filter((x) => x.peca.tipo !== "nome");
  const livreDe = semTituloDesde(p);
  const v: { s: PropostaDePeca; aos: number }[] = [];
  /** Prende-a ao instante `aos` do vídeo; por baixo do título de abertura, espera que ele saia. */
  const por = (tipo: TipoDePeca, texto: string, aos: number, gesto: string | null = null) => {
    const quando = Math.max(aos, livreDe);
    const clip = clips.find((c) => quando >= c.posicao_ms && quando < c.posicao_ms + duracaoDoClip(c));
    if (!clip || !texto || quando - aos > 3000 || ja.some((x) => Math.abs(x.inicio_ms - quando) < 1500)) return;
    // Um capítulo resume o que se diz daí para a frente; um passo, o que se diz no plano dele.
    const s = sitioEm(clip, quando, tipo, texto);
    if (tirada(p, { ...s, texto: gesto ?? texto })) return;
    const dito = ouviuSe(p, clip.bruto_id, s.no_bruto_ms - 3000, tipo === "capitulo" ? s.no_bruto_ms + 120_000 : clip.saida_ms, texto);
    if (!dito && !gesto && afirma(texto)) return;
    v.push({ s: dito ? { ...s, de: "fala" } : gesto ? { ...s, texto: gesto, de: "gesto" } : { ...s, de: "imagem" }, aos: quando });
  };
  const capitulos = ondeFicamOsCapitulos(p);
  if (capitulos.length > 1) {
    capitulos.forEach((c) => por("capitulo", c.titulo.trim(), c.aos_ms));
    return v.map((x) => x.s);
  }
  if (p.objectivo?.codigo !== "tecnica") return proporFrases(p);
  let ultimo = "";
  for (const c of clips) {
    const x = vistoEm(p, c);
    const nome = x?.papel === "processo" ? nomeCurto(x.descricao) : "";
    const gesto = nome ? gestoVisto(x!.descricao) : null;
    // O mesmo gesto noutra unha não é outro passo.
    // Um passo é o do plano dele: se o título não lhe deixa tempo de se ler, fica para o seguinte, e não por cima do gesto seguinte.
    const seVe = c.posicao_ms + duracaoDoClip(c) - Math.max(c.posicao_ms, livreDe);
    if (!nome || (gesto ?? nome) === ultimo || seVe < 1500 || (v.length > 0 && c.posicao_ms - v[v.length - 1].aos < ENTRE_PASSOS_MS) || v.length >= MAXIMO_DE_PASSOS) continue;
    ultimo = gesto ?? nome;
    por("passo", nome, c.posicao_ms, gesto);
  }
  return v.length > 1 ? v.map((x) => x.s) : [];
}

/**
 * As frases do vídeo como a IA as propõe agora, no lugar das que ela tinha posto. As que o Davi escreveu ou mudou ficam, e não se
 * põe outra por cima delas. Só frases: um capítulo ou um passo com o nome errado ensina mal, e continua a pedir confirmação. Fora de um vídeo de
 * produto, uma que só venha do que a IA viu também não: descreve a imagem, e isso já lá está.
 */
export function comFrasesDaIa(p: Projecto, novoId: () => string): Projecto {
  const pecas = p.motion.pecas ?? [];
  const minhas = pecas.filter((x) => !(x.tipo === "frase" && x.por === "ia"));
  const base = minhas.length === pecas.length ? p : comPecas(p, minhas);
  const novas = proporPecas(base).filter((x) => x.tipo === "frase" && (p.objectivo?.codigo === "produto" || x.de !== "imagem"));
  return novas.length === 0 ? base : comPecas(base, [...minhas, ...novas.map(({ de: _, ...s }) => novaPeca(s, "ia", novoId()))]);
}

// ── O detalhe em grande plano ──

const DETALHE_MS = 1800;
const SERVE = new Set(["resultado", "produto", "processo"]);

export interface Detalhe {
  plano: PlanoVisto;
  inicio_ms: number;
  fim_ms: number;
}

/** Planos bem vistos que ficaram de fora e mostram de perto o mesmo que este plano; o melhor primeiro. */
export function detalhesPara(p: Projecto, clip: Clip, quantos = 3): Detalhe[] {
  const clips = clipsDeVideo(p);
  const aqui = new Set(vistoEm(p, clip)?.etiquetas ?? []);
  return (p.ia?.planos ?? [])
    .flatMap((plano) => {
      if (!SERVE.has(plano.papel) || !plano.foco || plano.duvida || plano.assunto_desfocado || (plano.marcas_de_outros ?? []).length > 0) return [];
      const t = trechoBom(plano);
      if (t.fim_ms - t.inicio_ms < 1200) return [];
      const meio = (t.inicio_ms + t.fim_ms) / 2;
      const [inicio_ms, fim_ms] = [Math.round(Math.max(t.inicio_ms, meio - DETALHE_MS / 2)), Math.round(Math.min(t.fim_ms, meio + DETALHE_MS / 2))];
      if (clips.some((c) => c.bruto_id === plano.bruto_id && c.entrada_ms < plano.fim_ms && c.saida_ms > plano.inicio_ms) || fala(p, plano.bruto_id, inicio_ms, fim_ms)) return [];
      const comuns = plano.etiquetas.filter((e) => aqui.has(e)).length;
      // Sem nada em comum não é o detalhe disto: é outro assunto.
      if (comuns === 0) return [];
      return [{ d: { plano, inicio_ms, fim_ms }, vale: 2 * comuns + (plano.papel === "processo" ? 0 : 1) + (plano.foco[2] * plano.foco[3] > 0.12 ? 1 : 0) }];
    })
    .sort((a, b) => b.vale - a.vale)
    .slice(0, quantos)
    .map((x) => x.d);
}

/** Põe o detalhe a seguir ao plano, com a câmara a chegar perto devagar (o motor não passa do que o bruto dá). */
export function comDetalhe(p: Projecto, clipId: string, d: Detalhe, id: string): Projecto {
  const q = comPlanoNoVideo(p, d.plano.bruto_id, d, clipId, id);
  if (q === p) return p;
  const [x, y, l, a] = d.plano.foco!;
  return comImagem(q, id, (i) => ({
    ...i,
    movimento: { tipo: "aproximar", inicio_ms: 0, fim_ms: d.fim_ms - d.inicio_ms, quanto: 1.25, foco: [x + l / 2, y + a / 2], curva: null, desfoque: true, porque: "O detalhe vê-se de perto.", por: "davi" },
  }));
}
