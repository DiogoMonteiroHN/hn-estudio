// A marca pequena, em baixo à esquerda e do princípio ao fim do vídeo: quando se liga sozinha, e o logótipo em branco. O desenho é
// de `desenho.ts`, o sítio de `sitio.ts` e os tempos de `tempos.ts`.
import type { Fonte } from "../capa/desenho";
import { clipsDeVideo } from "../corte/edicao.ts";
import type { MarcaPequena, Projecto } from "../corte/projecto";

export const SEM_MARCA_PEQUENA: MarcaPequena = {
  por: "", ligado: false, texto: "", texto_2: "", inicio_ms: 0, duracao_ms: 0, cor: null, logo_id: null, imagem: null, desenho: null,
};

export const mudarMarca = (p: Projecto, com: Partial<MarcaPequena>): Projecto => ({ ...p, motion: { ...p.motion, marca: { ...SEM_MARCA_PEQUENA, ...p.motion.marca, ...com } } });

/**
 * Se deve estar ligada: o que o Davi escolheu ou, enquanto ele não lhe mexer, o que o objectivo pede (`marca_fixa` na ficha).
 * `temMarca`: leu-se a marca da peça; sem ela não se liga sozinha, porque podia sair o nome de outra.
 */
export function deveEstarLigada(p: Projecto, pede: boolean, temMarca: boolean): boolean {
  const m = p.motion.marca;
  if (m?.por === "davi") return m.ligado;
  if (!pede || clipsDeVideo(p).length === 0) return false;
  return temMarca || (m?.ligado ?? false);
}

/** Mais cheio do que isto é uma placa (um quadrado, uma bola, um cartão): em branco ficava uma mancha. */
const CHEIO = 0.7;

/** O que o logótipo ocupa numa imagem RGBA, sem as margens vazias. `null`: não há nada, ou tem fundo. */
export function medirLogo(dados: ArrayLike<number>, largura: number, altura: number): { x: number; y: number; l: number; a: number } | null {
  let [x0, y0, x1, y1, soma] = [largura, altura, -1, -1, 0];
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      const alfa = dados[(y * largura + x) * 4 + 3];
      if (alfa < 24) continue;
      soma += alfa;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  const [l, a] = [x1 - x0 + 1, y1 - y0 + 1];
  return x1 < 0 || soma / 255 / (l * a) > CHEIO ? null : { x: x0, y: y0, l, a };
}

/**
 * Torna transparente um fundo liso, da cor dos cantos: o ponto fica tanto mais opaco quanto mais longe está dessa cor. Muda `dados`
 * (RGBA). Falso se o fundo não for liso, ou se nada se distinguir dele.
 */
export function tirarFundoLiso(dados: { [i: number]: number }, largura: number, altura: number): boolean {
  const cantos = [0, largura - 1, (altura - 1) * largura, altura * largura - 1].map((k) => [0, 1, 2, 3].map((c) => dados[k * 4 + c]));
  const fundo = cantos[0];
  if (cantos.some((x) => x[3] < 250 || x.some((v, c) => Math.abs(v - fundo[c]) > 12))) return false;
  const longe = (k: number) => Math.max(...[0, 1, 2].map((c) => Math.abs(dados[k * 4 + c] - fundo[c])));
  let maior = 0;
  for (let k = 0; k < largura * altura; k++) maior = Math.max(maior, longe(k));
  if (maior < 40) return false;
  for (let k = 0; k < largura * altura; k++) dados[k * 4 + 3] = Math.round(255 * Math.max(0, Math.min(1, (longe(k) - 14) / (0.7 * maior - 14))));
  return true;
}

/** O logótipo todo em branco e sem as margens, ou `null` se tiver fundo. `tirarFundo`: um fundo liso tira-se. */
export function logoEmBranco(f: Fonte, tirarFundo = false): Fonte | null {
  const e = 1000 / Math.max(f.largura, f.altura, 1);
  const tela = (l: number, a: number) => {
    const c = document.createElement("canvas");
    [c.width, c.height] = [Math.max(1, Math.round(l)), Math.max(1, Math.round(a))];
    return { c, ctx: c.getContext("2d", { willReadFrequently: true })! };
  };
  const inteiro = tela(f.largura * e, f.altura * e);
  const { width, height } = inteiro.c;
  inteiro.ctx.drawImage(f.imagem, 0, 0, width, height);
  const imagem = inteiro.ctx.getImageData(0, 0, width, height);
  if (tirarFundo && tirarFundoLiso(imagem.data, width, height)) inteiro.ctx.putImageData(imagem, 0, 0);
  const m = medirLogo(imagem.data, width, height);
  if (!m) return null;
  const { c, ctx } = tela(m.l, m.a);
  ctx.drawImage(inteiro.c, -m.x, -m.y);
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, m.l, m.a);
  return { imagem: c, largura: m.l, altura: m.a };
}
