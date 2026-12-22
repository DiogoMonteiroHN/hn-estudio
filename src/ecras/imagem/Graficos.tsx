// Imagem · Onda RGB, vetorscópio e histograma do que se vê no visor (já com a cor feita, sem letras por cima).
import { useEffect, useRef, useState } from "react";
import { ouvirImagem, useQuererAImagem } from "./ImagemNoVisor";
import { Escolher } from "./pecas";

const TIPOS = [{ id: "onda", nome: "Onda RGB" }, { id: "vetor", nome: "Vetorscópio" }, { id: "histo", nome: "Histograma" }] as const;
type Tipo = (typeof TIPOS)[number]["id"];
const FRASES: Record<Tipo, string> = {
  onda: "Vermelho, verde e azul, da esquerda para a direita da imagem. Encostado em cima, estoirou; em baixo, perdeu-se.",
  vetor: "Quanto mais longe do centro, mais viva a cor. A linha marca o tom natural da pele.",
  histo: "Escuros à esquerda, claros à direita.",
};
/** Pontos lidos por imagem e intervalo entre leituras: chega para ler e não pesa a tocar. */
const [L, A] = [120, 213];
const INTERVALO_MS = 90;
/** Num computador lento lê-se menos vezes: os gráficos nunca levam mais do que esta parte do tempo. */
const PARTE_DO_TEMPO = 0.1;

export function Graficos() {
  const [tipo, setTipo] = useState<Tipo>("onda");
  const tela = useRef<HTMLCanvasElement>(null);
  useQuererAImagem();
  useEffect(() => {
    const pequena = Object.assign(document.createElement("canvas"), { width: L, height: A }).getContext("2d", { willReadFrequently: true });
    let ultima = 0;
    let intervalo = INTERVALO_MS;
    let marcado: ReturnType<typeof setTimeout> | undefined;
    const ler = (imagem: HTMLCanvasElement) => {
      const falta = ultima + intervalo - performance.now();
      clearTimeout(marcado);
      // O último fotograma desenha-se sempre, mesmo que tenha chegado cedo demais.
      if (falta > 0) return void (marcado = setTimeout(() => ler(imagem), falta));
      ultima = performance.now();
      if (!pequena || !tela.current) return;
      pequena.drawImage(imagem, 0, 0, L, A);
      desenhar(tela.current, pequena.getImageData(0, 0, L, A).data, tipo);
      intervalo = Math.max(INTERVALO_MS, (performance.now() - ultima) / PARTE_DO_TEMPO);
    };
    const largar = ouvirImagem(ler);
    return () => {
      clearTimeout(marcado);
      largar();
    };
  }, [tipo]);
  return (
    <>
      <Escolher rotulo="Gráfico" itens={TIPOS} valor={tipo} escolher={setTipo} />
      <canvas ref={tela} className="im-grafico" width={380} height={tipo === "vetor" ? 240 : 150} role="img" aria-label={TIPOS.find((x) => x.id === tipo)!.nome} />
      <p className="mut pequeno">{FRASES[tipo]}</p>
    </>
  );
}

/** Soma pontos de 1,6 píxeis à imagem, como o «lighter»: de uma vez, e não uma pincelada por cada um dos 25 mil. */
function pontos(o: CanvasRenderingContext2D, por: (ponto: (x: number, y: number, cor: readonly number[], forca: number) => void) => void) {
  const { width: W, height: H } = o.canvas;
  const imagem = o.getImageData(0, 0, W, H);
  const soma = Float32Array.from(imagem.data);
  por((x, y, cor, forca) => {
    const [i, j] = [Math.floor(x), Math.floor(y)];
    for (let b = 0; b < 3; b++) {
      const alto = Math.min(y + 1.6, j + b + 1) - Math.max(y, j + b);
      if (alto <= 0 || j + b < 0 || j + b >= H) continue;
      for (let a = 0; a < 3; a++) {
        const largo = Math.min(x + 1.6, i + a + 1) - Math.max(x, i + a);
        if (largo <= 0 || i + a < 0 || i + a >= W) continue;
        const q = ((j + b) * W + i + a) * 4;
        for (let k = 0; k < 3; k++) soma[q + k] += cor[k] * forca * alto * largo;
      }
    }
  });
  imagem.data.set(soma);
  o.putImageData(imagem, 0, 0);
}
const ROSA = [255, 196, 218];
const RGB = [[255, 77, 77], [57, 217, 138], [91, 140, 255]] as const;

const CORES = ["255,77,77", "57,217,138", "91,140,255"];

function desenhar(tela: HTMLCanvasElement, d: Uint8ClampedArray, tipo: Tipo) {
  const o = tela.getContext("2d", { willReadFrequently: true });
  if (!o) return;
  const { width: W, height: H } = tela;
  const y = (v: number) => 4 + (1 - v) * (H - 8);
  o.globalCompositeOperation = "source-over";
  o.fillStyle = "#101014";
  o.fillRect(0, 0, W, H);
  o.strokeStyle = "#ffffff30";
  o.lineWidth = 1;
  o.beginPath();
  if (tipo === "vetor") {
    o.arc(W / 2, H / 2, H / 2 - 6, 0, 7);
    // O tom da pele: 123° a contar do azul (eixo «I» do vídeo).
    const a = (123 * Math.PI) / 180;
    o.moveTo(W / 2, H / 2);
    o.lineTo(W / 2 + Math.cos(a) * (H / 2 - 6), H / 2 - Math.sin(a) * (H / 2 - 6));
  } else {
    for (const v of [0, 0.25, 0.5, 0.75, 1]) {
      o.moveTo(0, y(v));
      o.lineTo(W, y(v));
    }
  }
  o.stroke();
  o.globalCompositeOperation = "lighter";
  if (tipo === "histo") {
    const contas = [0, 1, 2].map(() => new Uint32Array(64));
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) contas[k][d[i + k] >> 2]++;
    contas.forEach((h, k) => {
      const maior = Math.max(1, ...h.subarray(1, 63));
      o.fillStyle = `rgba(${CORES[k]},.55)`;
      h.forEach((n, i) => {
        const a = Math.min(1, n / maior) * (H - 8);
        o.fillRect((i * W) / 64, H - 4 - a, W / 64 + 0.5, a);
      });
    });
    return;
  }
  if (tipo === "onda") {
    return pontos(o, (ponto) => {
      for (let k = 0; k < 3; k++) for (let i = 0; i < d.length; i += 4) ponto((W / 3) * (k + ((i / 4) % L) / L) + 3, y(d[i + k] / 255), RGB[k], 0.16);
    });
  }
  pontos(o, (ponto) => {
    for (let i = 0; i < d.length; i += 4) {
      const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      const cb = (d[i + 2] - l) / 1.8556 / 127.5;
      const cr = (d[i] - l) / 1.5748 / 127.5;
      ponto(W / 2 + cb * (H / 2 - 6), H / 2 - cr * (H / 2 - 6), ROSA, 0.18);
    }
  });
}
