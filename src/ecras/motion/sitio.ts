// Onde se escreve uma frase para não tapar o produto. Só contas; o desenho é de `desenho.ts`.
import { clipsDeVideo, duracaoDoClip, planoPreso } from "../corte/edicao.ts";
import type { Clip, PecaDoMotion, Projecto } from "../corte/projecto";
import { clipQueAbre } from "../ia/publicidade.ts";
import { ePublicidade } from "../imagem/acabamento.ts";
import { estaFirme, imagemDoClip } from "../imagem/doClip.ts";
import { doBrutoAoQuadro, parteVista } from "../imagem/medidas.ts";

export interface Quadro {
  l: number;
  a: number;
}
/** De 0 a 1 no quadro do vídeo: esquerda, topo, direita, fundo. */
export type Ocupado = [number, number, number, number];

const DE_PE = 1.5;
/** No 9:16, abaixo do topo das redes, dentro do 4:5 e por cima do terço do meio, onde estão o rosto e a unha. */
export const topoDasPecas = (q: Quadro) => (q.a > q.l * DE_PE ? 310 : q.a * 0.1);

/** O título de abertura: abaixo do topo das redes e dentro do 4:5. */
export const topoDoTitulo = (q: Quadro) => (q.a > q.l * DE_PE ? 300 : q.a * 0.08);

/** Até onde se pode escrever em baixo: no 9:16 o quinto de baixo é das redes. */
const fundoLivre = (q: Quadro, legendas: number) => Math.min(q.a * (q.a > q.l * DE_PE ? 0.8 : 0.92), q.a - legendas) - 30;

/** O tamanho máximo da marca pequena, num quadro com 1080 de lado menor. */
export const MARCA: Quadro = { l: 230, a: 96 };
/** Em baixo à esquerda, por cima do que as redes tapam e das legendas. */
export const sitioDaMarca = (q: Quadro, bloco: Quadro, legendas: number) => ({ x: q.l * 0.09, y: fundoLivre(q, legendas) - bloco.a });

/** O clip em que a peça cai. */
export const clipDaPeca = (p: Projecto, x: Pick<PecaDoMotion, "bruto_id" | "no_bruto_ms">): Clip | undefined => planoPreso(clipsDeVideo(p), clipQueAbre(p), x.bruto_id, x.no_bruto_ms);

/** O que o produto ocupa enquanto a frase se lê, com o que a câmara se aproxima. `null` = a IA não o viu. */
export function ondeEstaOProduto(p: Projecto, x: Pick<PecaDoMotion, "bruto_id" | "no_bruto_ms" | "duracao_ms">): Ocupado | null {
  const clip = clipDaPeca(p, x);
  return clip ? ondeEstaNoPlano(p, clip, x) : null;
}

function ondeEstaNoPlano(p: Projecto, clip: Clip, x: Pick<PecaDoMotion, "no_bruto_ms" | "duracao_ms">): Ocupado | null {
  const de = Math.max(clip.entrada_ms, x.no_bruto_ms);
  const ate = Math.min(clip.saida_ms, de + Math.min(x.duracao_ms, duracaoDoClip(clip)) * clip.velocidade);
  const caixas = (p.ia?.planos ?? []).filter((v) => v.bruto_id === clip.bruto_id && v.inicio_ms < ate && v.fim_ms > de).flatMap((v) => (v.foco ? [v.foco] : []));
  // Com a luz de publicidade o sítio do produto está medido na imagem, e vale mais do que o que a IA viu.
  const medido = ePublicidade(p) ? imagemDoClip(p, clip.id)?.produto : null;
  if (medido) caixas.splice(0, caixas.length, medido);
  if (caixas.length === 0) return null;
  const vista = parteVista(p, clip);
  const i = imagemDoClip(p, clip.id);
  const m = i?.movimento;
  const q = Math.max(1, m?.quanto ?? 1);
  /** Onde fica o centro com a câmara a pô-lo em `alvo`, até onde houver imagem (`fixado`, em `imagem/realizar.rs`). */
  const posto = (c: number, alvo: number) => {
    const longe = 0.5 + (c - 0.5) * q;
    return longe + Math.max(-(q - 1) / 2, Math.min((q - 1) / 2, alvo - longe));
  };
  const v = caixas.flatMap(([cx, cy, l, a]): Ocupado[] => {
    const [mx, my] = doBrutoAoQuadro(vista, [cx + l / 2, cy + a / 2]);
    const [ml, ma] = [(l * q) / vista.parte[0] / 2, (a * q) / vista.parte[1] / 2];
    const em = (x: number, y: number): Ocupado => [x - ml, y - ma, x + ml, y + ma];
    // Uma aproximação cresce à volta do produto; «fixar» e «abrir» põem-no no sítio dele; «acompanhar» leva-o de onde está para o meio.
    if (m?.tipo === "fixar" || m?.tipo === "abrir") return [em(posto(mx, m.alvo?.[0] ?? mx), posto(my, m.alvo?.[1] ?? my))];
    return m?.tipo === "acompanhar" ? [em(mx, my), em(posto(mx, 0.5), posto(my, 0.5))] : [em(mx, my)];
  });
  const r: Ocupado = [Math.min(...v.map((c) => c[0])), Math.min(...v.map((c) => c[1])), Math.max(...v.map((c) => c[2])), Math.max(...v.map((c) => c[3]))];
  // Estabilizar também amplia, à volta do meio, até isto (`imagem/estabilizar.rs`).
  const firme = estaFirme(i) ? 1.04 + (0.16 * i!.estabilizar!.forca) / 100 : 1;
  const fora = r.map((n, k) => (k < 2 ? Math.min : Math.max)(n, 0.5 + (n - 0.5) * firme));
  return fora.map((n) => Math.round(Math.max(0, Math.min(1, n)) * 100) / 100) as Ocupado;
}

/** O que se vê no primeiro plano enquanto se lê o título: a cara de quem fala, a unha. `null` = a IA não o viu, ou não há título. */
export function tapadoPeloTitulo(p: Projecto): Ocupado | null {
  const { ligado, inicio_ms, duracao_ms } = p.motion.abertura;
  const c = clipsDeVideo(p).find((x) => inicio_ms < x.posicao_ms + duracaoDoClip(x));
  // O título está em cima deste plano, e não preso ao bruto: o que abre é um recorte de outro, com o produto noutro sítio.
  return ligado && c ? ondeEstaNoPlano(p, c, { no_bruto_ms: Math.round(c.entrada_ms + Math.max(0, inicio_ms - c.posicao_ms) * c.velocidade), duracao_ms }) : null;
}

/** Os tamanhos da letra do título: o maior que couber fora do que interessa. */
const LETRAS_DO_TITULO = [118, 100, 84];

/**
 * O tamanho e a altura do título: em cima ou, se aí tapa o que interessa, logo por baixo disso, com a letra mais pequena se for preciso. Quando não
 * há lugar em lado nenhum (uma cara que enche o quadro), vai para onde tapa menos e, na dúvida, para baixo: em cima estão os olhos.
 * `medir`: a altura que o título ocupa com aquela letra.
 */
export function arrumarTitulo(q: Quadro, medir: (t: number) => number, ocupado: Ocupado | null, legendas: number): { t: number; y: number } {
  const folga = 28;
  const topo = topoDoTitulo(q);
  if (!ocupado) return { t: LETRAS_DO_TITULO[0], y: topo };
  const [de, ate] = [ocupado[1] * q.a, ocupado[3] * q.a];
  const porBaixo = ate + folga;
  for (const t of LETRAS_DO_TITULO) {
    const a = medir(t);
    if (topo + a + folga <= de || topo >= porBaixo) return { t, y: topo };
    if (porBaixo + a <= fundoLivre(q, legendas)) return { t, y: porBaixo };
  }
  const t = LETRAS_DO_TITULO[LETRAS_DO_TITULO.length - 1];
  const a = medir(t);
  const emBaixo = Math.max(topo, fundoLivre(q, legendas) - a);
  const tapa = (y: number) => Math.max(0, Math.min(ate, y + a) - Math.max(de, y));
  return { t, y: tapa(topo) < tapa(emBaixo) ? topo : emBaixo };
}

export interface Sitio {
  x: number;
  y: number;
  direita: boolean;
  /** Falso: o produto enche o quadro, e a frase fica por cima dele. */
  livre: boolean;
}

/** O sítio mais alto em que o bloco cabe sem tocar no produto, do lado que ele deixa livre. `legendas`: o que elas ocupam em baixo. */
export function sitioLivre(q: Quadro, bloco: Quadro, ocupado: Ocupado | null, legendas = 0): Sitio {
  const dePe = q.a > q.l * DE_PE;
  const topo = topoDasPecas(q);
  const fundo = fundoLivre(q, legendas);
  const x = (y: number, direita: boolean) => {
    // Do meio para baixo, à direita, estão os botões das redes.
    const fim = q.l * (dePe && y + bloco.a > q.a * 0.45 ? 0.87 : 0.91);
    return direita ? fim - bloco.l : q.l * 0.09;
  };
  if (!ocupado) return { x: x(topo, false), y: topo, direita: false, livre: true };
  const folga = 28;
  const [e, t, d, f] = [ocupado[0] * q.l - folga, ocupado[1] * q.a - folga, ocupado[2] * q.l + folga, ocupado[3] * q.a + folga];
  const lados = (ocupado[0] + ocupado[2]) / 2 < 0.5 ? [true, false] : [false, true];
  for (let y = topo; y + bloco.a <= fundo; y += 20) {
    for (const direita of lados) {
      const x0 = x(y, direita);
      if (x0 >= d || x0 + bloco.l <= e || y >= f || y + bloco.a <= t) return { x: x0, y, direita, livre: true };
    }
  }
  return { x: x(topo, false), y: topo, direita: false, livre: false };
}

/** Parte o texto em linhas, com a medida que se der. */
export function emLinhas(texto: string, max: number, medir: (s: string) => number): string[] {
  const linhas: string[] = [];
  for (const p of texto.split(/\s+/)) {
    const junta = linhas.length > 0 ? `${linhas[linhas.length - 1]} ${p}` : p;
    if (linhas.length > 0 && medir(junta) <= max) linhas[linhas.length - 1] = junta;
    else linhas.push(p);
  }
  return linhas;
}

export interface FraseArrumada extends Quadro {
  /** O tamanho da letra. */
  t: number;
  linhas: string[];
  sitio: Sitio;
}
/** Entre linhas. */
export const LINHA = 1.16;

/** O tamanho, as linhas e o sítio da frase: larga e grande e, se não couber ao lado do produto, mais estreita e depois mais pequena. */
export function arrumarFrase(texto: string, q: Quadro, medir: (s: string, t: number) => number, ocupado: Ocupado | null, legendas: number): FraseArrumada {
  let melhor: (FraseArrumada & { serve: boolean }) | null = null;
  for (const t of [68, 60, 52, 46]) {
    for (const parte of [0.74, 0.5, 0.36, 0.24]) {
      const linhas = emLinhas(texto, q.l * parte, (s) => medir(s, t));
      const bloco = { l: Math.max(...linhas.map((s) => medir(s, t))), a: linhas.length * t * LINHA };
      const serve = linhas.length <= 3 && bloco.l <= q.l * 0.78;
      const x = { t, linhas, ...bloco, serve, sitio: sitioLivre(q, bloco, ocupado, legendas) };
      if (serve && x.sitio.livre) return x;
      if (!melhor || (serve && !melhor.serve)) melhor = x;
    }
  }
  return melhor!;
}

export interface AnuncioArrumado {
  /** O tamanho da primeira linha e o da segunda. */
  t: [number, number];
  /** A primeira parte, em maiúsculas, numa linha ou duas. */
  linhas: string[];
  segunda: string;
  y: number;
  l: number;
  a: number;
  livre: boolean;
}
/** Partida em até `n` linhas o mais iguais que der; uma palavra só não se parte. */
function repartida(texto: string, n: number, medir: (s: string) => number): string[] {
  const p = texto.split(/\s+/);
  if (n < 2 || p.length < 2) return [texto];
  const partes = p.slice(1).map((_, k) => [p.slice(0, k + 1).join(" "), ...repartida(p.slice(k + 1).join(" "), n - 1, medir)]);
  return partes.map((v) => ({ v, l: Math.max(...v.map(medir)) })).sort((a, b) => a.l - b.l)[0].v;
}

/** O espaço entre as letras, em parte do tamanho delas. */
export const ESPACO = [0.24, 0.14] as const;
const ENTRE = [1.24, 1.8] as const;

/**
 * Uma frase de anúncio: ao meio, em maiúsculas espaçadas, e a segunda parte («Linha Rosa · Gel Cristal») mais pequena por baixo. Só na
 * faixa vazia por cima do produto ou, se não couber, por baixo dele. `medir`: 0 é a primeira parte, 1 a segunda.
 */
export function arrumarAnuncio(texto: string, q: Quadro, medir: (s: string, t: number, parte: 0 | 1) => number, ocupado: Ocupado | null, legendas: number): AnuncioArrumado {
  const [primeira, ...resto] = texto.split(/\s*·\s*/).filter(Boolean);
  const [um, segunda] = [(primeira ?? "").toLocaleUpperCase("pt-PT"), resto.join(" · ")];
  const topo = topoDasPecas(q);
  const folga = 24;
  let ultimo: AnuncioArrumado | null = null;
  // Antes uma linha um pouco menor do que duas; e duas, com tamanhos parecidos: «A GAMA / LINHA ROSA».
  for (const [t1, quantas] of [[66, 1], [58, 1], [50, 1], [66, 2], [58, 2], [50, 2], [44, 2], [44, 3], [36, 3]] as const) {
    const t2 = Math.round(t1 * 0.64);
    const linhas = repartida(um, quantas, (s) => medir(s, t1, 0));
    const l = Math.max(...linhas.map((s) => medir(s, t1, 0)), segunda ? medir(segunda, t2, 1) : 0);
    const a = linhas.length * t1 * ENTRE[0] + (segunda ? t2 * ENTRE[1] : 0);
    const cabe = (y: number, largo: number) => l <= q.l * largo && y + a <= fundoLivre(q, legendas);
    const emCima = cabe(topo, 0.84) && (!ocupado || topo + a + folga <= ocupado[1] * q.a);
    // Em baixo, à direita, estão os botões das redes.
    const y2 = ocupado ? Math.max(topo, ocupado[3] * q.a + folga) : topo;
    const x = { t: [t1, t2] as [number, number], linhas, segunda, l, a, y: emCima ? topo : y2, livre: emCima || cabe(y2, 0.74) };
    if (x.livre) return x;
    ultimo = { ...x, y: topo };
  }
  // Uma frase dele que não cabe de maneira nenhuma encolhe até à margem: nunca se corta.
  const u = ultimo!;
  const e = Math.min(1, (q.l * 0.84) / u.l);
  return { ...u, t: [Math.floor(u.t[0] * e), Math.floor(u.t[1] * e)], l: u.l * e, a: u.a * e };
}

/** Altura, a contar de baixo, de duas linhas de legenda (px do destino). */
export const alturaDasLegendas = (p: Projecto): number => (p.destino.altura * p.legendas.estilo.margem_fundo_pct) / 100 + 2 * p.legendas.estilo.tamanho_px * 1.25;

/** Há alguma coisa dita, e por isso escrita em baixo, nos planos que estão no vídeo. */
const temLegendas = (p: Projecto): boolean => {
  if (p.legendas.estilo.ligadas === false) return false;
  const clips = clipsDeVideo(p);
  return (p.corte?.transcricoes ?? []).some((t) => t.palavras.some((w) =>
    clips.some((c) => c.bruto_id === t.bruto_id && w.inicio_ms < c.saida_ms && w.fim_ms > c.entrada_ms) &&
    (p.legendas.textos.find((x) => x.bruto_id === t.bruto_id && x.inicio_ms === w.inicio_ms)?.texto ?? w.texto).trim() !== ""));
};
/** Para a marca pequena, que fica o vídeo todo: sem legendas não há nada por cima do qual pôr-se. */
export const legendasDoVideo = (p: Projecto): number => (temLegendas(p) ? Math.round(alturaDasLegendas(p)) : 0);
/** Para uma frase: as legendas e, se a houver por cima delas, a marca pequena. */
export const ocupadoEmBaixo = (p: Projecto): number =>
  alturaDasLegendas(p) + (p.motion?.marca?.ligado && temLegendas(p) ? ((MARCA.a + 30) * Math.min(p.destino.largura, p.destino.altura)) / 1080 : 0);

/** Antes de desenhar: esta frase cabe onde o produto não está? A letra mede-se por alto. `por_ver`: a IA não viu onde ele está. */
export function lugarDaFrase(p: Projecto, x: Pick<PecaDoMotion, "bruto_id" | "no_bruto_ms" | "duracao_ms" | "texto">): "livre" | "tapa" | "por_ver" {
  const ocupado = ondeEstaOProduto(p, x);
  if (!ocupado) return "por_ver";
  const u = Math.min(p.destino.largura, p.destino.altura) / 1080;
  const q = { l: p.destino.largura / u, a: p.destino.altura / u };
  // Em maiúsculas e com espaço entre elas, cada letra ocupa bem mais.
  if (ePublicidade(p)) return arrumarAnuncio(x.texto.trim(), q, (s, t, parte) => s.length * t * (parte === 0 ? 0.96 : 0.74), ocupado, ocupadoEmBaixo(p) / u).livre ? "livre" : "tapa";
  return arrumarFrase(x.texto.trim(), q, (s, t) => s.length * t * 0.62, ocupado, ocupadoEmBaixo(p) / u).sitio.livre ? "livre" : "tapa";
}
