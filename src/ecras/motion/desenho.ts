// F4 · Desenho dos elementos do Motion em canvas, do tamanho do destino e com fundo transparente. O PNG que sai
// daqui é o que o visor mostra e o que a exportação sobrepõe.
import { letra, marca } from "../../tema/tokens";
import { caixaRedonda, desenharTitulo, encaixar, type Fonte } from "../capa/desenho";
import { letraSobre } from "../capa/marca";
import type { Rect } from "../base/zonaSegura";

export type Elemento = "abertura" | "nome" | "fecho";

export interface OpcoesDoElemento {
  largura: number;
  altura: number;
  texto: string;
  texto2: string;
  cor: string;
  /** Logo da marca ou, sem ele, o nome dela. */
  logo: Fonte | string;
  /** Altura, a contar de baixo, que as legendas ocupam (px do destino): o nome fica por cima. */
  legendas: number;
}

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
    qual === "abertura" ? abertura(ctx, q, o) : qual === "nome" ? nome(ctx, q, o, o.legendas / u) : fecho(ctx, q, o);
  return r && { x: r.x * u, y: r.y * u, largura: r.largura * u, altura: r.altura * u };
}

type Quadro = { l: number; a: number };

function abertura(ctx: CanvasRenderingContext2D, q: Quadro, o: OpcoesDoElemento): Rect | null {
  // No 9:16, abaixo do topo das redes e dentro do 4:5; por cima do terço do meio, onde estão o rosto e a unha.
  const topo = q.a > q.l * 1.5 ? 300 : q.a * 0.08;
  return desenharTitulo(ctx, { titulo: o.texto, semFundoTitulo: false, corDestaque: o.cor }, null, topo, q.l, 3);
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
  const alturas = { logo: Math.min(320, q.a * 0.28), texto: texto ? 100 : 0, chamada: chamada ? 130 : 0 };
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
    letraQueCaiba(ctx, texto, 700, 50, max);
    ctx.fillStyle = marca.tinta;
    ctx.fillText(texto, q.l / 2, y + alturas.texto / 2, max);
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
