// F4 · Desenho dos elementos do Motion em canvas, do tamanho do destino e com fundo transparente. O PNG que sai
// daqui é o que o visor mostra e o que a exportação sobrepõe.
import { letra, marca } from "../../tema/tokens";
import { caixaRedonda, desenharTitulo, encaixar, type Fonte } from "../capa/desenho";
import { letraSobre } from "../capa/marca";
import type { Rect } from "../base/zonaSegura";
import { alturaDoTitulo, arrumarAnuncio, arrumarFrase, emLinhas, ESPACO, LINHA, MARCA, sitioDaMarca, topoDasPecas, topoDoTitulo, type Ocupado, type Quadro } from "./sitio";

export type Elemento = "abertura" | "nome" | "fecho" | "capitulo" | "passo" | "frase" | "marca";

export interface OpcoesDoElemento {
  largura: number;
  altura: number;
  texto: string;
  texto2: string;
  cor: string;
  /** Logo da marca ou, sem ele, o nome dela. Na marca pequena já vem em branco (`logoEmBranco`). */
  logo: Fonte | string;
  /** Altura, a contar de baixo, que as legendas ocupam (px do destino): o nome fica por cima. */
  legendas: number;
  /** Para a palavra «Capítulo». */
  lingua?: string;
  /** Onde está o produto ou a cara, para a frase e o título não os taparem. */
  ocupado?: Ocupado | null;
  /** O vídeo tem a luz de publicidade: a frase e o cartão do fim têm outro desenho, e o logótipo do cartão já vem em branco. */
  anuncio?: boolean;
}
const CAPITULO: Record<string, string> = { pt: "Capítulo", es: "Capítulo", en: "Chapter", fr: "Chapitre", it: "Capitolo", de: "Kapitel" };

/** Letra do tamanho pedido, ou menor até o texto caber. */
function letraQueCaiba(ctx: CanvasRenderingContext2D, texto: string, peso: number, tamanho: number, max: number): number {
  let t = tamanho;
  for (; t > tamanho * 0.5; t -= 2) {
    ctx.font = `${peso} ${t}px ${letra}`;
    if (ctx.measureText(texto).width <= max) break;
  }
  ctx.font = `${peso} ${t}px ${letra}`;
  return t;
}

/** Desenha e devolve o que ocupa, em px do destino (para os avisos da zona segura). */
export function desenharElemento(canvas: HTMLCanvasElement, qual: Elemento, o: OpcoesDoElemento): Rect | null {
  canvas.width = o.largura;
  canvas.height = o.altura;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("o canvas não abriu");
  // Desenha-se sempre como se o lado menor tivesse 1080.
  const u = Math.min(o.largura, o.altura) / 1080;
  ctx.scale(u, u);
  const q = { l: o.largura / u, a: o.altura / u };
  const r =
    qual === "capitulo" ? capitulo(ctx, q, o) : qual === "passo" ? passo(ctx, q, o) : qual === "frase" ? (o.anuncio ? fraseDeAnuncio : frase)(ctx, q, o, o.legendas / u) : qual === "marca" ? marcaPequena(ctx, q, o, o.legendas / u) : qual === "abertura" ? abertura(ctx, q, o, o.legendas / u) : qual === "nome" ? nome(ctx, q, o, o.legendas / u) : (o.anuncio ? fechoDeAnuncio : fecho)(ctx, q, o);
  return r && { x: r.x * u, y: r.y * u, largura: r.largura * u, altura: r.altura * u };
}

function abertura(ctx: CanvasRenderingContext2D, q: Quadro, o: OpcoesDoElemento, legendas: number): Rect | null {
  // No 9:16, abaixo do topo das redes e dentro do 4:5; por cima do terço do meio, onde estão o rosto e a unha.
  const topo = topoDoTitulo(q);
  const escrever = (y: number) => desenharTitulo(ctx, { titulo: o.texto, semFundoTitulo: false, corDestaque: o.cor }, null, y, q.l, 3);
  const r = escrever(topo);
  const y = r && o.ocupado ? alturaDoTitulo(q, r.altura, o.ocupado, legendas) : topo;
  if (y === topo) return r;
  ctx.clearRect(0, 0, q.l, q.a);
  return escrever(y);
}

/** Parte o texto em linhas à letra que estiver posta. */
function linhasDe(ctx: CanvasRenderingContext2D, texto: string, max: number): string[] {
  return emLinhas(texto, max, (s) => ctx.measureText(s).width);
}

/** «Capítulo 2» numa etiqueta da cor da marca e o título por baixo, à esquerda, com sombra larga para se ler em qualquer imagem. */
function capitulo(ctx: CanvasRenderingContext2D, q: Quadro, o: OpcoesDoElemento): Rect | null {
  const texto = o.texto.trim();
  if (!texto) return null;
  const [x, max] = [q.l * 0.09, q.l * 0.74];
  let y = topoDasPecas(q);
  const y0 = y;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  let larga = 0;
  if (o.texto2.trim()) {
    const etiqueta = `${CAPITULO[o.lingua ?? "pt"] ?? ""} ${o.texto2.trim()}`.trim();
    ctx.font = `700 34px ${letra}`;
    const l = ctx.measureText(etiqueta).width + 48;
    ctx.fillStyle = o.cor;
    caixaRedonda(ctx, x, y, l, 60, 30);
    ctx.fill();
    ctx.fillStyle = letraSobre(o.cor);
    ctx.fillText(etiqueta, x + 24, y + 31);
    larga = l;
    y += 60 + 22;
  }
  let t = 92;
  let linhas: string[] = [];
  for (; t >= 52; t -= 4) {
    ctx.font = `800 ${t}px ${letra}`;
    linhas = linhasDe(ctx, texto, max);
    if (linhas.length <= 2 && linhas.every((s) => ctx.measureText(s).width <= max)) break;
  }
  ctx.shadowColor = "rgba(0,0,0,.6)";
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = marca.branco;
  for (const s of linhas) {
    // Duas vezes: uma sombra só não chega por cima de uma toalha branca.
    for (let k = 0; k < 2; k++) ctx.fillText(s, x, y + t * 0.56);
    larga = Math.max(larga, ctx.measureText(s).width);
    y += t * 1.12;
  }
  ctx.shadowColor = "transparent";
  return { x, y: y0, largura: larga, altura: y - y0 };
}

/** O número numa bola da cor da marca e o nome do passo numa caixa branca ao lado. */
function passo(ctx: CanvasRenderingContext2D, q: Quadro, o: OpcoesDoElemento): Rect | null {
  const texto = o.texto.trim();
  if (!texto) return null;
  const numero = o.texto2.trim();
  const [x, y, a] = [q.l * 0.09, topoDasPecas(q), 92];
  const antes = numero ? a - 14 : 0;
  ctx.textBaseline = "middle";
  const t = letraQueCaiba(ctx, texto, 700, 44, q.l * 0.74 - antes - 64);
  const l = ctx.measureText(texto).width + 64;
  ctx.shadowColor = "rgba(0,0,0,.28)";
  ctx.shadowBlur = 24;
  ctx.fillStyle = marca.branco;
  caixaRedonda(ctx, x + antes, y + 9, l, a - 18, 18);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.fillStyle = marca.tinta;
  ctx.fillText(texto, x + antes + 32, y + a / 2 + t * 0.04);
  if (numero) {
    ctx.fillStyle = o.cor;
    ctx.beginPath();
    ctx.arc(x + a / 2, y + a / 2, a / 2, 0, 7);
    ctx.fill();
    ctx.fillStyle = letraSobre(o.cor);
    ctx.textAlign = "center";
    const tn = letraQueCaiba(ctx, numero, 800, 52, a - 24);
    ctx.fillText(numero, x + a / 2, y + a / 2 + tn * 0.05);
    ctx.textAlign = "left";
  }
  return { x, y, largura: antes + l, altura: a };
}

/** Uma ideia, em letra branca e sem caixa, onde o produto não está. Até três linhas; encolhe até caber ao lado dele. */
function frase(ctx: CanvasRenderingContext2D, q: Quadro, o: OpcoesDoElemento, legendas: number): Rect | null {
  const texto = o.texto.trim();
  if (!texto) return null;
  const medir = (s: string, t: number) => {
    ctx.font = `700 ${t}px ${letra}`;
    return ctx.measureText(s).width;
  };
  const b = arrumarFrase(texto, q, medir, o.ocupado ?? null, legendas);
  const { x, y, direita } = b.sitio;
  ctx.font = `700 ${b.t}px ${letra}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = direita ? "right" : "left";
  ctx.shadowColor = "rgba(0,0,0,.6)";
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = marca.branco;
  b.linhas.forEach((l, i) => {
    // Duas vezes, como no capítulo: uma sombra só não chega por cima de um fundo claro.
    for (let k = 0; k < 2; k++) ctx.fillText(l, direita ? x + b.l : x, y + (i + 0.5) * b.t * LINHA);
  });
  ctx.shadowColor = "transparent";
  ctx.textAlign = "left";
  return { x, y, largura: b.l, altura: b.a };
}

/**
 * As sombras de cada parte: borrão e quanto de preto. Uma larga, que não se vê, e uma justa às linhas, que são finas. À volta da letra o contraste
 * fica em 3 para 1 ou mais num fundo rosa claro; só com a larga ficava em 2,4 na segunda parte.
 */
const SOMBRAS = [[[26, 0.5], [9, 0.55]], [[60, 0.6], [24, 0.6], [8, 0.6]]];

/** Ao meio, em maiúsculas finas e espaçadas, com a segunda parte mais pequena por baixo: a letra de um anúncio. */
function fraseDeAnuncio(ctx: CanvasRenderingContext2D, q: Quadro, o: OpcoesDoElemento, legendas: number): Rect | null {
  const texto = o.texto.trim();
  if (!texto) return null;
  const letraDe = (t: number, parte: 0 | 1) => {
    ctx.font = `500 ${t}px ${letra}`;
    ctx.letterSpacing = `${Math.round(t * ESPACO[parte])}px`;
  };
  const b = arrumarAnuncio(texto, q, (s, t, parte) => { letraDe(t, parte); return ctx.measureText(s).width; }, o.ocupado ?? null, legendas);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillStyle = marca.branco;
  let y = b.y;
  const linha = (s: string, parte: 0 | 1) => {
    const t = b.t[parte];
    letraDe(t, parte);
    // O espaço a seguir à última letra também conta na medida: sem isto ficava desviada para a esquerda.
    for (const [borrao, preto] of SOMBRAS[parte]) {
      ctx.shadowColor = `rgba(0,0,0,${preto})`;
      ctx.shadowBlur = borrao * ctx.getTransform().a;
      ctx.fillText(s, q.l / 2 + (t * ESPACO[parte]) / 2, y + t * 0.62);
    }
    y += t * (parte === 0 ? 1.24 : 1.8);
  };
  b.linhas.forEach((s) => linha(s, 0));
  ctx.globalAlpha = 0.92;
  if (b.segunda) { y += b.t[1] * 0.4; linha(b.segunda, 1); }
  ctx.globalAlpha = 1;
  ctx.shadowColor = "transparent";
  ctx.letterSpacing = "0px";
  ctx.textAlign = "left";
  return { x: (q.l - b.l) / 2, y: b.y, largura: b.l, altura: b.a };
}

/** O logótipo em branco e um pouco transparente, com sombra para se ver por cima de uma toalha branca. */
function marcaPequena(ctx: CanvasRenderingContext2D, q: Quadro, o: OpcoesDoElemento, legendas: number): Rect | null {
  const { logo } = o;
  let m = { l: 0, a: 36 };
  if (typeof logo === "string") {
    m.a = letraQueCaiba(ctx, logo, 700, m.a, MARCA.l * 1.4);
    m.l = ctx.measureText(logo).width;
  } else m = encaixar(logo, MARCA.l, MARCA.a);
  const { x, y } = sitioDaMarca(q, m, legendas);
  ctx.textBaseline = "middle";
  ctx.fillStyle = marca.branco;
  ctx.imageSmoothingQuality = "high";
  const desenhar = () => (typeof logo === "string" ? ctx.fillText(logo, x, y + m.a * 0.54) : ctx.drawImage(logo.imagem, x, y, m.l, m.a));
  // A sombra não acompanha a escala da tela. Uma justa às linhas, que são finas, e outra larga.
  const u = ctx.getTransform().a;
  ctx.shadowColor = "rgba(0,0,0,.75)";
  for (const borrao of [5, 22]) {
    ctx.shadowBlur = borrao * u;
    ctx.globalAlpha = 0.6;
    desenhar();
  }
  ctx.globalAlpha = 1;
  ctx.shadowColor = "transparent";
  return { x, y, largura: m.l, altura: m.a };
}

function nome(ctx: CanvasRenderingContext2D, q: Quadro, o: OpcoesDoElemento, legendas: number): Rect | null {
  const texto = o.texto.trim();
  if (!texto) return null;
  const segunda = o.texto2.trim();
  const x = q.l * 0.12;
  const max = q.l * 0.76;
  const pad = 26;
  const t1 = letraQueCaiba(ctx, texto, 800, 54, max - pad * 2);
  const l1 = ctx.measureText(texto).width + pad * 2;
  const a1 = t1 * 1.6;
  const t2 = segunda ? letraQueCaiba(ctx, segunda, 600, 34, max - pad * 2) : 0;
  const l2 = segunda ? ctx.measureText(segunda).width + pad * 2 : 0;
  const a2 = t2 * 1.7;
  const y = q.a - legendas - 36 - a1 - a2;
  ctx.textBaseline = "middle";
  const caixa = (yc: number, l: number, a: number, fundo: string, cor: string, peso: number, t: number, s: string) => {
    ctx.fillStyle = fundo;
    caixaRedonda(ctx, x, yc, l, a, 10);
    ctx.fill();
    ctx.fillStyle = cor;
    ctx.font = `${peso} ${t}px ${letra}`;
    ctx.fillText(s, x + pad, yc + a / 2 + t * 0.04);
  };
  if (segunda) caixa(y + a1 - 2, l2, a2, marca.branco, marca.tinta, 600, t2, segunda);
  caixa(y, l1, a1, o.cor, letraSobre(o.cor), 800, t1, texto);
  return { x, y, largura: Math.max(l1, l2), altura: a1 + a2 };
}

function fecho(ctx: CanvasRenderingContext2D, q: Quadro, o: OpcoesDoElemento): Rect | null {
  ctx.fillStyle = marca.branco;
  ctx.fillRect(0, 0, q.l, q.a);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const meio = q.a / 2;
  const texto = o.texto.trim();
  const chamada = o.texto2.trim();
  const max = q.l * 0.76;
  // «12 de janeiro · Porto»: num cartão, cada coisa na sua linha, todas do mesmo tamanho.
  const linhas = texto.split(" · ").filter(Boolean);
  const alturas = { logo: Math.min(320, q.a * 0.28), texto: linhas.length === 0 ? 0 : 28 + 72 * linhas.length, chamada: chamada ? 130 : 0 };
  const total = alturas.logo + alturas.texto + alturas.chamada;
  let y = meio - total / 2;
  if (typeof o.logo === "string") {
    letraQueCaiba(ctx, o.logo, 800, 110, max);
    ctx.fillStyle = o.cor;
    ctx.fillText(o.logo, q.l / 2, y + alturas.logo / 2, max);
  } else {
    const m = encaixar(o.logo, 600, alturas.logo - 40);
    ctx.drawImage(o.logo.imagem, (q.l - m.l) / 2, y + (alturas.logo - m.a) / 2, m.l, m.a);
  }
  y += alturas.logo;
  if (texto) {
    const t = Math.min(...linhas.map((x) => letraQueCaiba(ctx, x, 700, 50, max)));
    ctx.font = `700 ${t}px ${letra}`;
    ctx.fillStyle = marca.tinta;
    linhas.forEach((x, i) => ctx.fillText(x, q.l / 2, y + 50 + 72 * i, max));
    y += alturas.texto;
  }
  if (chamada) {
    const t = letraQueCaiba(ctx, chamada, 800, 46, max - 100);
    const l = ctx.measureText(chamada).width + 100;
    ctx.fillStyle = o.cor;
    caixaRedonda(ctx, (q.l - l) / 2, y + 20, l, t * 2.1, 14);
    ctx.fill();
    ctx.fillStyle = letraSobre(o.cor);
    ctx.fillText(chamada, q.l / 2, y + 20 + t * 1.08);
  }
  return { x: (q.l - max) / 2, y: meio - total / 2, largura: max, altura: total };
}

/** Um grão que não se vê, para um escuro muito lento não sair em anéis. Sempre o mesmo: o mesmo cartão dá o mesmo ficheiro. */
function semDegraus(ctx: CanvasRenderingContext2D) {
  const { width, height } = ctx.canvas;
  const imagem = ctx.getImageData(0, 0, width, height);
  let s = 1;
  for (let k = 0; k < imagem.data.length; k += 4) {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    const g = ((s >>> 16) & 255) / 64 - 2;
    for (let c = 0; c < 4; c++) imagem.data[k + c] += g;
  }
  ctx.putImageData(imagem, 0, 0);
}

/** O cartão do fim de um anúncio: a última imagem quase apagada, num tom de vinho muito escuro, e o logótipo em branco. */
function fechoDeAnuncio(ctx: CanvasRenderingContext2D, q: Quadro, o: OpcoesDoElemento): Rect | null {
  const meio = { x: q.l / 2, y: q.a * 0.48 };
  // Menos fechado ao meio: vê-se que ainda é o mesmo sítio, e o logótipo não fica num fundo morto.
  const luz = ctx.createRadialGradient(meio.x, meio.y, 0, meio.x, meio.y, Math.hypot(q.l, q.a) * 0.55);
  luz.addColorStop(0, "rgba(60,16,34,.88)");
  luz.addColorStop(0.55, "rgba(38,9,21,.94)");
  luz.addColorStop(1, "rgba(24,5,12,.98)");
  ctx.fillStyle = luz;
  ctx.fillRect(0, 0, q.l, q.a);
  semDegraus(ctx);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = marca.branco;
  const [texto, chamada] = [o.texto.trim(), o.texto2.trim()];
  const max = q.l * 0.8;
  let y = meio.y;
  let largura = max;
  const u = ctx.getTransform().a;
  ctx.shadowColor = "rgba(255,255,255,.35)";
  ctx.shadowBlur = 46 * u;
  if (typeof o.logo === "string") {
    ctx.letterSpacing = "18px";
    letraQueCaiba(ctx, o.logo, 500, 84, max);
    ctx.fillText(o.logo, meio.x + 9, y, max);
    y += 90;
  } else {
    const m = encaixar(o.logo, 560, Math.min(300, q.a * 0.26));
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(o.logo.imagem, meio.x - m.l / 2, y - m.a / 2, m.l, m.a);
    largura = Math.max(m.l, chamada || texto ? max : 0);
    y += m.a / 2 + 80;
  }
  ctx.shadowColor = "transparent";
  for (const [s, t, alfa] of [[texto, 44, 0.95], [chamada, 34, 0.8]] as const) {
    if (!s) continue;
    ctx.letterSpacing = "5px";
    ctx.globalAlpha = alfa;
    letraQueCaiba(ctx, s, 500, t, max);
    ctx.fillText(s, meio.x + 2.5, y, max);
    y += t * 1.7;
  }
  ctx.globalAlpha = 1;
  ctx.letterSpacing = "0px";
  return { x: meio.x - largura / 2, y: meio.y - 150, largura, altura: y - meio.y + 150 };
}
