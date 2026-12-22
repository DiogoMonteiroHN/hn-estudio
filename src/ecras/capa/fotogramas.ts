// F4 · Propostas de fotograma para a capa: só o que se mede nos píxeis — nitidez, exposição e pouco movimento.
// Não sabe o que está na imagem (nem caras, nem unhas): propõe até 5 momentos espaçados e quem escolhe é a pessoa.

export interface Medida {
  /** Segundos no vídeo. */
  tempo: number;
  /** Variância do laplaciano: contornos marcados dão valores altos. */
  nitidez: number;
  /** Luminância média, 0–255. */
  media: number;
  /** Parte dos píxeis sem detalhe (quase pretos ou quase brancos), 0–1. */
  perdidos: number;
  /** Diferença média para a imagem logo a seguir, 0–255. */
  movimento: number;
}

/** Imagem a cinzento, linha a linha. */
export interface Cinzento {
  l: number;
  a: number;
  y: Uint8ClampedArray;
}

export function cinzento(d: { width: number; height: number; data: Uint8ClampedArray }): Cinzento {
  const y = new Uint8ClampedArray(d.width * d.height);
  for (let i = 0; i < y.length; i++) y[i] = 0.2126 * d.data[4 * i] + 0.7152 * d.data[4 * i + 1] + 0.0722 * d.data[4 * i + 2];
  return { l: d.width, a: d.height, y };
}

export function medir(tempo: number, agora: Cinzento, seguinte: Cinzento | null): Medida {
  const { l, a, y } = agora;
  let soma = 0;
  let quadrados = 0;
  let n = 0;
  for (let j = 1; j < a - 1; j++) {
    for (let i = 1; i < l - 1; i++) {
      const k = j * l + i;
      const lap = 4 * y[k] - y[k - 1] - y[k + 1] - y[k - l] - y[k + l];
      soma += lap;
      quadrados += lap * lap;
      n++;
    }
  }
  let luz = 0;
  let perdidos = 0;
  let diferenca = 0;
  for (let k = 0; k < y.length; k++) {
    luz += y[k];
    if (y[k] < 12 || y[k] > 244) perdidos++;
    if (seguinte) diferenca += Math.abs(y[k] - seguinte.y[k]);
  }
  return {
    tempo,
    nitidez: n > 0 ? quadrados / n - (soma / n) ** 2 : 0,
    media: luz / y.length,
    perdidos: perdidos / y.length,
    movimento: diferenca / y.length,
  };
}

/** 1 numa exposição a meio da escala, 0 no preto ou no branco; os píxeis perdidos descontam. */
export function exposicao(m: Medida): number {
  const desvio = Math.abs(m.media - 118) / 118;
  return Math.max(0, 1 - desvio ** 2) * Math.max(0, 1 - 1.5 * m.perdidos);
}

/** Abaixo disto não se propõe: ecrã preto, branco, ou quase. */
const EXPOSICAO_MINIMA = 0.25;
/** Abaixo disto não há detalhe nenhum (cor lisa). */
const NITIDEZ_MINIMA = 4;
/** Uma proposta vale pelo menos esta parte da melhor: antes propor menos do que encher com um fotograma mau. */
const PARTE_DA_MELHOR = 0.5;

/** Escolhe até `quantos` (pode dar menos, ou nenhum), os de melhor nota, com espaço entre eles; por ordem no vídeo. */
export function escolher(medidas: Medida[], duracao: number, quantos = 5): number[] {
  const boas = medidas.filter((m) => m.nitidez >= NITIDEZ_MINIMA && exposicao(m) >= EXPOSICAO_MINIMA);
  const maior = Math.max(1, ...boas.map((m) => m.nitidez));
  const nota = (m: Medida) => (Math.log1p(m.nitidez) / Math.log1p(maior)) * exposicao(m) * (1 / (1 + m.movimento / 6));
  const espaco = duracao / (2 * quantos);
  const porNota = [...boas].sort((x, z) => nota(z) - nota(x));
  const escolhidas: Medida[] = [];
  for (const m of porNota) {
    if (escolhidas.length === quantos || nota(m) < PARTE_DA_MELHOR * nota(porNota[0])) break;
    if (escolhidas.every((e) => Math.abs(e.tempo - m.tempo) >= espaco)) escolhidas.push(m);
  }
  return escolhidas.map((m) => m.tempo).sort((x, z) => x - z);
}

/** Quantos momentos se medem ao longo do vídeo. */
const AMOSTRAS = 24;
const LARGURA = 270;
/** Só o meio da altura: em cima e em baixo ficam os botões das redes e as legendas, que são sempre nítidas. */
const DE = 0.15;
const ATE = 0.68;

export interface Proposta {
  tempo: number;
  url: string;
}

/** Percorre o vídeo num <video> à parte e devolve as propostas, já com miniatura. */
export async function proporFotogramas(url: string, cancelado: () => boolean): Promise<Proposta[]> {
  const v = document.createElement("video");
  v.muted = true;
  v.preload = "auto";
  try {
    await new Promise<void>((ok, falha) => {
      v.onloadeddata = () => ok();
      v.onerror = () => falha(new Error("vídeo ilegível"));
      v.src = url;
    });
    const escala = LARGURA / v.videoWidth;
    const tela = document.createElement("canvas");
    tela.width = LARGURA;
    tela.height = Math.max(3, Math.round(v.videoHeight * escala));
    const ctx = tela.getContext("2d", { willReadFrequently: true });
    if (!ctx || !Number.isFinite(v.duration)) return [];
    const irPara = async (t: number) => {
      if (Math.abs(v.currentTime - t) > 0.001) {
        await new Promise<void>((ok, falha) => {
          v.onseeked = () => ok();
          v.onerror = () => falha(new Error("vídeo ilegível"));
          v.currentTime = t;
        });
      }
      ctx.drawImage(v, 0, 0, tela.width, tela.height);
    };
    const y0 = Math.round(tela.height * DE);
    const meio = () => cinzento(ctx.getImageData(0, y0, tela.width, Math.max(3, Math.round(tela.height * (ATE - DE)))));
    const medidas: Medida[] = [];
    for (let i = 0; i < AMOSTRAS; i++) {
      if (cancelado()) return [];
      const t = ((i + 0.5) * v.duration) / AMOSTRAS;
      await irPara(t);
      const agora = meio();
      await irPara(Math.min(v.duration, t + 0.08));
      medidas.push(medir(t, agora, meio()));
    }
    const propostas: Proposta[] = [];
    for (const tempo of escolher(medidas, v.duration)) {
      if (cancelado()) return [];
      await irPara(tempo);
      propostas.push({ tempo, url: tela.toDataURL("image/jpeg", 0.75) });
    }
    return propostas;
  } finally {
    v.onerror = null;
    v.removeAttribute("src");
    v.load();
  }
}
