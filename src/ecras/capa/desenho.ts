// Desenho da capa em canvas, sempre a 1080×1920. O ecrã mostra o mesmo canvas reduzido,
// por isso o que se vê é exactamente o PNG que sai.

import { letra, marca } from "../../tema/tokens";
import { letraSobre } from "./marca";

export const LARGURA = 1080;
export const ALTURA = 1920;

/**
 * Parte da capa que aparece na grelha do perfil: 4:5 ao centro (1080×1350) — regra de formato da casa
 * (Diogo, 21/12/2026). É o mesmo rectângulo de CENTRO_4_5 da zona segura.
 */
export const GRELHA = { y: (ALTURA - 1350) / 2, altura: 1350 } as const;

export type Modelo = "centro" | "cima" | "antesDepois" | "soLogo";

export const MODELOS: { id: Modelo; nome: string }[] = [
  { id: "centro", nome: "Título ao centro" },
  { id: "cima", nome: "Título em cima" },
  { id: "antesDepois", nome: "Antes / depois" },
  { id: "soLogo", nome: "Só logo" },
];

export interface Fonte {
  imagem: CanvasImageSource;
  largura: number;
  altura: number;
}

export interface OpcoesCapa {
  fotograma: Fonte | null;
  /** Só no modelo antes/depois. */
  antes: Fonte | null;
  titulo: string;
  modelo: Modelo;
  /** Nitidez e luz, só na capa (filtro leve, não mexe no vídeo). */
  melhorar: boolean;
  /** Sem a caixa rosa por trás da palavra destacada. */
  semFundoTitulo: boolean;
  /** 0 = encostado à esquerda/cima, 0.5 = ao centro, 1 = direita/baixo (quando a imagem não é 9:16). */
  enquadrar: number;
  /** Logo da marca (imagem vinda do Hub) ou, sem ela, o nome em texto. Vazio = sem logo. */
  logo: Fonte | string;
  /** Cor da caixa por trás da palavra destacada (da marca). A letra escolhe-se pelo contraste. */
  corDestaque: string;
}

export interface Palavra {
  texto: string;
  destaque: boolean;
}

/** «O erro que *estraga* a unha» → palavras, com destaque nas que estão entre asteriscos. */
export function partirTitulo(titulo: string): Palavra[] {
  const palavras: Palavra[] = [];
  let dentro = false;
  for (const bocado of titulo.split(/(\*)/)) {
    if (bocado === "*") {
      dentro = !dentro;
      continue;
    }
    for (const p of bocado.split(/\s+/)) {
      if (p) palavras.push({ texto: p.toLocaleUpperCase("pt-PT"), destaque: dentro });
    }
  }
  return palavras;
}

/** Quebra gulosa em linhas que cabem em `larguraMax`. Uma palavra sozinha maior que a linha fica numa linha. */
export function quebrarLinhas(
  palavras: Palavra[],
  medir: (texto: string) => number,
  larguraMax: number,
  folgaDestaque = 0,
): Palavra[][] {
  const linhas: Palavra[][] = [];
  let actual: Palavra[] = [];
  const largura = (ps: Palavra[]) =>
    medir(ps.map((p) => p.texto).join(" ")) + ps.filter((p) => p.destaque).length * folgaDestaque;
  for (const p of palavras) {
    const tentativa = [...actual, p];
    if (actual.length > 0 && largura(tentativa) > larguraMax) {
      linhas.push(actual);
      actual = [p];
    } else {
      actual = tentativa;
    }
  }
  if (actual.length) linhas.push(actual);
  return linhas;
}

/** Retângulo de «cobrir» (como object-fit: cover) com o ponto de enquadramento. */
export function cobrir(
  fonteL: number,
  fonteA: number,
  destL: number,
  destA: number,
  enquadrar: number,
): { x: number; y: number; l: number; a: number } {
  const escala = Math.max(destL / fonteL, destA / fonteA);
  const l = fonteL * escala;
  const a = fonteA * escala;
  const e = Math.min(1, Math.max(0, enquadrar));
  return { x: (destL - l) * e, y: (destA - a) * e, l, a };
}

export function caixaRedonda(ctx: CanvasRenderingContext2D, x: number, y: number, l: number, a: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + l, y, x + l, y + a, r);
  ctx.arcTo(x + l, y + a, x, y + a, r);
  ctx.arcTo(x, y + a, x, y, r);
  ctx.arcTo(x, y, x + l, y, r);
  ctx.closePath();
}

function desenharFonte(
  ctx: CanvasRenderingContext2D,
  fonte: Fonte,
  x: number,
  y: number,
  l: number,
  a: number,
  op: OpcoesCapa,
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, l, a);
  ctx.clip();
  const c = cobrir(fonte.largura, fonte.altura, l, a, op.enquadrar);
  if (op.melhorar) ctx.filter = "contrast(1.08) saturate(1.08) brightness(1.03)";
  ctx.drawImage(fonte.imagem, x + c.x, y + c.y, c.l, c.a);
  ctx.restore();
}

function etiqueta(ctx: CanvasRenderingContext2D, texto: string, x: number, y: number, tamanho: number, centrar = false) {
  ctx.save();
  ctx.font = `700 ${tamanho}px ${letra}`;
  const padX = tamanho * 0.8;
  const padY = tamanho * 0.3;
  const l = ctx.measureText(texto).width + padX * 2;
  const a = tamanho + padY * 2;
  const x0 = centrar ? x - l / 2 : x;
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  caixaRedonda(ctx, x0, y, l, a, tamanho * 0.5);
  ctx.fill();
  ctx.fillStyle = marca.tinta;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(texto, x0 + padX, y + a / 2 + tamanho * 0.04);
  ctx.restore();
}

/** Desenha o título e devolve o rectângulo que ocupa (para os avisos da zona segura). */
export function desenharTitulo(
  ctx: CanvasRenderingContext2D,
  op: Pick<OpcoesCapa, "titulo" | "semFundoTitulo" | "corDestaque">,
  centroY: number | null,
  topoY: number | null,
  /** O Motion usa o mesmo título noutras medidas. */
  quadro = LARGURA,
  maxLinhas = 4,
): { x: number; y: number; largura: number; altura: number } | null {
  const palavras = partirTitulo(op.titulo);
  if (palavras.length === 0) return null;
  const margem = 90;
  const larguraMax = quadro - margem * 2;
  let tamanho = 118;
  let linhas: Palavra[][] = [];
  const padDestaque = () => tamanho * 0.3;
  for (; tamanho >= 64; tamanho -= 6) {
    ctx.font = `800 ${tamanho}px ${letra}`;
    linhas = quebrarLinhas(palavras, (t) => ctx.measureText(t).width, larguraMax, op.semFundoTitulo ? 0 : padDestaque() * 2);
    const maisLarga = Math.max(...linhas.map((l) => ctx.measureText(l.map((p) => p.texto).join(" ")).width));
    if (linhas.length <= maxLinhas && maisLarga <= larguraMax) break;
  }
  const alturaLinha = tamanho * 1.12;
  const alturaBloco = alturaLinha * linhas.length;
  const y0 = topoY ?? (centroY ?? ALTURA / 2) - alturaBloco / 2;

  ctx.save();
  ctx.font = `800 ${tamanho}px ${letra}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const espaco = ctx.measureText(" ").width;
  let maisLarga = 0;

  linhas.forEach((linha, i) => {
    const pad = op.semFundoTitulo ? 0 : padDestaque();
    const larguras = linha.map((p) => ctx.measureText(p.texto).width + (p.destaque ? pad * 2 : 0));
    const total = larguras.reduce((s, l) => s + l, 0) + espaco * (linha.length - 1);
    maisLarga = Math.max(maisLarga, total);
    let x = (quadro - total) / 2;
    const yMeio = y0 + alturaLinha * i + alturaLinha / 2;
    linha.forEach((p, j) => {
      if (p.destaque && !op.semFundoTitulo) {
        ctx.save();
        ctx.fillStyle = op.corDestaque;
        caixaRedonda(ctx, x, yMeio - tamanho * 0.56, larguras[j], tamanho * 1.08, tamanho * 0.22);
        ctx.fill();
        ctx.restore();
      }
      ctx.save();
      const naCaixa = p.destaque && !op.semFundoTitulo;
      ctx.fillStyle = naCaixa ? letraSobre(op.corDestaque) : marca.branco;
      // Sombra só no texto solto, para se ler sobre qualquer fotograma.
      if (!naCaixa) {
        ctx.shadowColor = "rgba(0,0,0,0.45)";
        ctx.shadowBlur = tamanho * 0.3;
        ctx.shadowOffsetY = tamanho * 0.06;
      }
      ctx.fillText(p.texto, x + (p.destaque ? pad : 0), yMeio + tamanho * 0.04);
      ctx.restore();
      x += larguras[j] + espaco;
    });
  });
  ctx.restore();
  return { x: (quadro - maisLarga) / 2, y: y0, largura: maisLarga, altura: alturaBloco };
}

/** Medidas para caber em l×a sem deformar. */
export function encaixar(f: { largura: number; altura: number }, l: number, a: number): { l: number; a: number } {
  if (f.largura <= 0 || f.altura <= 0) return { l: 0, a: 0 };
  const e = Math.min(l / f.largura, a / f.altura);
  return { l: f.largura * e, a: f.altura * e };
}

/** Desenha a capa inteira em `ctx` (que deve ter 1080×1920). Devolve onde ficou o título. */
export function desenharCapa(
  ctx: CanvasRenderingContext2D,
  op: OpcoesCapa,
): { titulo: { x: number; y: number; largura: number; altura: number } | null } {
  let titulo: { x: number; y: number; largura: number; altura: number } | null = null;
  ctx.save();
  ctx.clearRect(0, 0, LARGURA, ALTURA);
  ctx.fillStyle = "#26262C";
  ctx.fillRect(0, 0, LARGURA, ALTURA);

  if (op.modelo === "antesDepois") {
    const meio = ALTURA / 2;
    if (op.antes) desenharFonte(ctx, op.antes, 0, 0, LARGURA, meio, op);
    if (op.fotograma) desenharFonte(ctx, op.fotograma, 0, meio, LARGURA, meio, op);
    ctx.fillStyle = marca.branco;
    ctx.fillRect(0, meio - 4, LARGURA, 8);
    etiqueta(ctx, op.antes ? "ANTES" : "ANTES · por marcar", 63, GRELHA.y + 40, 40);
    etiqueta(ctx, "DEPOIS", 63, meio + 40, 40);
    titulo = desenharTitulo(ctx, op, meio, null);
  } else {
    if (op.fotograma) desenharFonte(ctx, op.fotograma, 0, 0, LARGURA, ALTURA, op);
    if (op.modelo === "centro") titulo = desenharTitulo(ctx, op, GRELHA.y + GRELHA.altura / 2, null);
    if (op.modelo === "cima") titulo = desenharTitulo(ctx, op, null, GRELHA.y + 90);
  }

  if (typeof op.logo === "string") {
    if (op.logo) {
      if (op.modelo === "soLogo") etiqueta(ctx, op.logo, LARGURA / 2, ALTURA / 2 - 60, 72, true);
      else etiqueta(ctx, op.logo, 63, 63, 45);
    }
  } else {
    const r = op.modelo === "soLogo" ? encaixar(op.logo, 640, 360) : encaixar(op.logo, 300, 110);
    const x = op.modelo === "soLogo" ? (LARGURA - r.l) / 2 : 63;
    const y = op.modelo === "soLogo" ? (ALTURA - r.a) / 2 : 63;
    ctx.drawImage(op.logo.imagem, x, y, r.l, r.a);
  }
  ctx.restore();
  return { titulo };
}

/** Copia o recorte da grelha (3:4) da capa para um canvas pequeno. */
export function desenharRecorteGrelha(destino: CanvasRenderingContext2D, capa: HTMLCanvasElement) {
  const { width, height } = destino.canvas;
  destino.clearRect(0, 0, width, height);
  destino.drawImage(capa, 0, GRELHA.y, LARGURA, GRELHA.altura, 0, 0, width, height);
}
