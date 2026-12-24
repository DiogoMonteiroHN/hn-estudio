// O que um vídeo com a luz de publicidade leva a mais: um recorte da textura a abrir, a câmara a andar devagar em todos os planos, e cortes
// secos na batida. Só funções puras; quem as chama é acabarOVideo.ts.
import { imagemDoPlano } from "../camaras/camaras.ts";
import { clipsDeVideo, duracaoDoClip } from "../corte/edicao.ts";
import type { Clip, Decisao, PlanoQueAbre, Projecto } from "../corte/projecto";
import { ePublicidade } from "../imagem/acabamento.ts";
import { comImagem, imagemDoClip, vazia } from "../imagem/doClip.ts";
import { medidasDoBruto } from "../imagem/medidas.ts";

/** Quanto se aproxima ou recua num plano. Até 1,1 o motor deixa-o andar mesmo que o produto já esteja cortado (`imagem/realizar.rs`). */
const DEVAGAR = 1.07;
const SEMPRE_IGUAL: [number, number, number, number] = [0.33, 0.33, 0.67, 0.67];
/** No último plano a câmara abranda e pára antes do fim: medido em 23 anúncios, o fecho mexe um quarto do que mexe o resto. */
const ATE_PARAR: [number, number, number, number] = [0.33, 0.5, 0.45, 1];

/** Menos palavras do que isto não são uma explicação (`VOZ_PALAVRAS`, em `ia/publicidade.rs`). */
const VOZ_PALAVRAS = 10;
/** Há alguém a explicar no que ficou no vídeo: a luz de publicidade escurecia tudo à volta do produto, e a pessoa com isso. */
export const alguemExplica = (p: Projecto): boolean => {
  const clips = clipsDeVideo(p);
  const ditas = p.corte.transcricoes.flatMap((t) => t.palavras.filter((w) => clips.some((c) => c.bruto_id === t.bruto_id && w.inicio_ms < c.saida_ms && w.fim_ms > c.entrada_ms)));
  return ditas.length >= VOZ_PALAVRAS;
};

// ── Abrir na textura (quem a procura e diz porquê é `imagem/textura.rs`) ──

/** Espelho de `Abertura`. */
export interface Abertura {
  decisao: Decisao | null;
  /** O que falta para se poder fazer; vazio = nada a dizer. */
  falta: string;
}
/** Pelo nome (`DAQUI`): pode ser um recorte, ou só um pormenor já filmado que passou para a frente. */
const eAbertura = (d: Decisao) => d.id.startsWith("abre-");
export const temAbertura = (p: Projecto): boolean => p.ia.decisoes.some(eAbertura);
/** O clip que é o recorte com que o vídeo abre, se o tem (`Ia::abre`, em `projecto/ia.rs`). */
export const clipQueAbre = (p: Projecto): string | null => p.ia?.decisoes.filter((d) => d.estado === "feita" && d.abre).pop()?.abre?.clip_id ?? null;
/** Desfeita, trancada, com outra câmara, ou com os planos trocados à mão, a abertura é de quem edita. A que a IA tirou não: procura-se outra. */
export function podeAbrirNaTextura(p: Projecto): boolean {
  const abre = clipQueAbre(p);
  const i = abre ? imagemDoClip(p, abre) : null;
  return !p.linha_do_tempo.editada_a_mao && !p.ia.decisoes.some((d) => eAbertura(d) && (d.trancada || (d.estado !== "feita" && !d.abre?.tirou_a_ia))) && !(i && i.movimento?.por !== "montagem");
}

const emComum = (c: Pick<Clip, "bruto_id" | "entrada_ms" | "saida_ms">, { trecho: t }: PlanoQueAbre) => (c.bruto_id === t.bruto_id ? Math.min(c.saida_ms, t.fim_ms) - Math.max(c.entrada_ms, t.inicio_ms) : 0);

/** A câmara do recorte e o sítio da luz; o resto do visual é o que ele já tinha, ou o do plano de onde sai. */
export function comPlanoQueAbre(p: Projecto, a: PlanoQueAbre): Projecto {
  const comum = (c: Clip) => emComum(c, a);
  const pai = clipsDeVideo(p).filter((c) => c.id !== a.clip_id && comum(c) > 0).sort((x, y) => comum(y) - comum(x))[0];
  const { rodas, curvas, uma_cor, nitidez, cantos, grao } = imagemDoClip(p, a.clip_id) ?? (pai && imagemDoClip(p, pai.id)) ?? vazia(a.clip_id);
  return comImagem(p, a.clip_id, (i) => ({ ...i, rodas, curvas, uma_cor, nitidez, cantos, grao, movimento: a.movimento, produto: a.produto }));
}

/** Com esta abertura em vez da que a montagem lá tivesse posto. A linha do tempo monta-se a seguir (`mudarCorte`). */
export function comAbertura(p: Projecto, d: Decisao | null): Projecto {
  if (!podeAbrirNaTextura(p)) return p;
  // O mesmo recorte, ou quase, fica com o nome do anterior: é por ele que guarda a cor que lhe deram.
  const antes = clipsDeVideo(p).find((c) => c.id === clipQueAbre(p));
  if (d?.abre && antes && 2 * emComum(antes, d.abre) >= d.abre.trecho.fim_ms - d.abre.trecho.inicio_ms) d = { ...d, clip_ids: [antes.id], abre: { ...d.abre, clip_id: antes.id } };
  // As que a IA tirou ficam escritas, para não se voltar ao mesmo sítio.
  const q: Projecto = { ...p, ia: { ...p.ia, decisoes: [...p.ia.decisoes.filter((x) => !eAbertura(x) || x.abre?.tirou_a_ia), ...(d ? [d] : [])] } };
  return d?.abre ? comPlanoQueAbre(q, d.abre) : q;
}

/**
 * As escolhas de uma montagem nova, ainda com o recorte que abria a anterior: o passo que o procura (`acabarOVideo.ts`) troca-o a seguir, e
 * até lá guarda a cor e a câmara que lhe deram.
 */
export function comORecorteDeAntes(p: Projecto, decisoes: Decisao[]): Decisao[] {
  const abre = p.ia.decisoes.find((d) => d.abre && d.abre.clip_id === clipQueAbre(p) && d.estado === "feita");
  return !abre || !ePublicidade(p) || decisoes.some((d) => d.abre && d.estado === "feita") ? decisoes : [...decisoes, abre];
}

/** O recorte que abre volta com a câmara e a luz dele, se se tinha tirado da linha do tempo à mão. */
export function comORecorteInteiro(p: Projecto): Projecto {
  const abre = p.ia?.decisoes.filter((d) => d.estado === "feita" && d.abre).pop()?.abre;
  return abre && !imagemDoClip(p, abre.clip_id) ? comPlanoQueAbre(p, abre) : p;
}

/** Mudaram os cortes: a câmara que a montagem pôs acaba outra vez com o plano, sem parar antes nem ficar a meio. */
export const camaraAteAoFim = (p: Projecto): Projecto =>
  clipsDeVideo(p).reduce((q, c) => {
    const m = imagemDoClip(q, c.id)?.movimento;
    const fim_ms = duracaoDoClip(c);
    return m?.por === "montagem" && (m.inicio_ms !== 0 || m.fim_ms !== fim_ms) ? comImagem(q, c.id, (i) => ({ ...i, movimento: { ...m, inicio_ms: 0, fim_ms } })) : q;
  }, p);

// ── A luz e a câmara ──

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
  p.imagem.clips.filter((x) => x.movimento?.por === "montagem" && x.clip_id !== clipQueAbre(p)).reduce((q, x) => comImagem(q, x.clip_id, (i) => ({ ...i, movimento: null })), p);

/** A menos disto da borda do quadro (parte dele), o produto toca-lhe ou quase. Tanto como o que a câmara anda (`DEVAGAR`): o que sobra do lado livre chega. */
const APERTADO = 0.07;

/** Num eixo, onde está o produto (0 a 1 no bruto) e que parte do bruto se vê. Que lados estão apertados, e que ponto não anda. */
function noEixo(de: number, tamanho: number, visto: number): { apertado: boolean; foco: number } {
  const [inicio, fim] = [0.5 - visto / 2, 0.5 + visto / 2];
  const [antes, depois] = [de - inicio < APERTADO * visto, fim - (de + tamanho) < APERTADO * visto];
  // Com um lado apertado, esse fica quieto e anda o outro; com os dois, reparte-se.
  const foco = antes && depois ? 0.5 : antes ? inicio : depois ? fim : de + tamanho / 2;
  return { apertado: antes || depois, foco: Math.max(inicio, Math.min(fim, foco)) };
}

/**
 * A câmara a andar devagar em cada plano, à volta do produto. Se ele toca numa borda recua, e acaba com o quadro inteiro à vista; o último
 * plano, que é a gama, também. Os outros alternam. Um movimento escolhido fica, e um plano que alguém quis parado também. */
export function comCamaraLenta(p: Projecto): Projecto {
  const abre = clipQueAbre(p);
  const clips = clipsDeVideo(p).filter((c) => c.id !== abre);
  const decididos = new Set(p.ia.decisoes.filter((d) => d.trancada || d.estado === "desfeita").flatMap((d) => (d.movimento ? [d.movimento.clip_id] : [])));
  let antes = "recuar"; // o recorte que abre o vídeo também recua
  return clips.reduce((q, c, k) => {
    const i = imagemDoClip(q, c.id);
    if ((i?.movimento && i.movimento.por !== "montagem") || i?.parada || decididos.has(c.id)) return q;
    const [w, h] = [p.destino.largura, p.destino.altura];
    const [bw, bh] = medidasDoBruto(p, imagemDoPlano(p, c).bruto_id);
    const s = Math.max(w / bw, h / bh);
    const [x, y, l, a] = i?.produto ?? [0.5, 0.5, 0, 0];
    const [dx, dy] = [noEixo(x, l, w / (bw * s)), noEixo(y, a, h / (bh * s))];
    const tipo = k === clips.length - 1 || dx.apertado || dy.apertado || antes === "aproximar" ? "recuar" : "aproximar";
    antes = tipo;
    return comImagem(q, c.id, (i) => ({
      ...i,
      movimento: { tipo, inicio_ms: 0, fim_ms: duracaoDoClip(c), quanto: DEVAGAR, foco: [dx.foco, dy.foco], curva: k === clips.length - 1 ? ATE_PARAR : SEMPRE_IGUAL, desfoque: false, porque: "A câmara anda devagar, como num anúncio.", por: "montagem" },
    }));
  }, p);
}
