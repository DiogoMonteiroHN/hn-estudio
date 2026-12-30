// O que se desenha por cima das páginas: as linhas da página, as marcas da selecção e as da ferramenta. Vem do motor já em
// píxeis de ecrã e com as cores escolhidas.
import type { Marca, Ponto } from "./tipos";

const AZUL = "#1f55e0";
const VERMELHO = "#c62828";

function traco(g: CanvasRenderingContext2D, d: string, c: string, largura = 1, tracejado = false) {
  g.setLineDash(tracejado ? [4, 3] : []);
  g.strokeStyle = c;
  g.lineWidth = largura;
  g.stroke(new Path2D(d));
  g.setLineDash([]);
}
function linha(g: CanvasRenderingContext2D, a: Ponto, b: Ponto, c: string, tracejada = false, largura = 1) {
  g.setLineDash(tracejada ? [4, 3] : []);
  g.strokeStyle = c;
  g.lineWidth = largura;
  g.beginPath();
  g.moveTo(...a);
  g.lineTo(...b);
  g.stroke();
  g.setLineDash([]);
}
function quadrado(g: CanvasRenderingContext2D, [x, y]: Ponto, lado: number, c: string, cheio = false) {
  g.fillStyle = cheio ? c : "#fff";
  g.strokeStyle = c;
  g.lineWidth = 1;
  g.fillRect(x - lado / 2, y - lado / 2, lado, lado);
  g.strokeRect(x - lado / 2, y - lado / 2, lado, lado);
}
function bola(g: CanvasRenderingContext2D, [x, y]: Ponto, raio: number, dentro: string, fora: string) {
  g.beginPath();
  g.arc(x, y, raio, 0, Math.PI * 2);
  g.fillStyle = dentro;
  g.fill();
  g.strokeStyle = fora;
  g.lineWidth = 1;
  g.stroke();
}
function etiqueta(g: CanvasRenderingContext2D, [x, y]: Ponto, texto: string) {
  g.font = "600 11px Montserrat, sans-serif";
  g.textBaseline = "middle";
  g.fillStyle = "#17171ce6";
  const linhas = texto.split("\n");
  g.beginPath();
  g.roundRect(x, y, Math.max(...linhas.map((s) => g.measureText(s).width)) + 12, linhas.length * 15 + 5, 4);
  g.fill();
  g.fillStyle = "#fff";
  linhas.forEach((s, i) => g.fillText(s, x + 6, y + 10 + i * 15));
}
/** O quadrado por onde se liga uma caixa à seguinte: vazio, com seta se já segue noutra, com um mais se há texto que não coube. */
function porta(g: CanvasRenderingContext2D, p: Ponto, c: string, estado: Marca["estado"]) {
  quadrado(g, p, 11, estado === "excede" ? VERMELHO : c);
  g.strokeStyle = estado === "excede" ? VERMELHO : c;
  g.lineWidth = 1.5;
  g.beginPath();
  if (estado === "excede") { g.moveTo(p[0] - 3.5, p[1]); g.lineTo(p[0] + 3.5, p[1]); g.moveTo(p[0], p[1] - 3.5); g.lineTo(p[0], p[1] + 3.5); }
  if (estado === "ligada") { g.moveTo(p[0] - 2, p[1] - 3.5); g.lineTo(p[0] + 2.5, p[1]); g.lineTo(p[0] - 2, p[1] + 3.5); }
  g.stroke();
}

export function desenharMarca(g: CanvasRenderingContext2D, m: Marca) {
  const c = m.c ?? AZUL;
  const p = m.p as Ponto;
  switch (m.k) {
    case "traco": return traco(g, m.d!, c, m.que === "guia-escolhida" ? 2 : 1, m.t);
    case "contorno": return traco(g, m.d!, c, m.chave ? 3 : 1);
    case "caminho": return traco(g, m.d!, c, m.w || 1, m.t);
    case "laco": {
      g.fillStyle = "rgb(31 85 224 / 0.08)";
      g.fill(new Path2D(m.d!));
      return traco(g, m.d!, AZUL, 1, true);
    }
    case "caixa": {
      const v = m.p as Ponto[];
      return v.forEach((q) => quadrado(g, q, 7, c));
    }
    case "pegas": return (m.p as Ponto[]).forEach((q) => quadrado(g, q, 7, c));
    case "porta": return porta(g, p, c, m.estado);
    // O sinal de que a célula tem mais texto do que se vê.
    case "cheia": return bola(g, p, 4, VERMELHO, "#fff");
    case "oculto": {
      g.fillStyle = c;
      g.textBaseline = "alphabetic";
      g.textAlign = "center";
      g.font = `${Math.max(6, (m.w ?? 10) * 0.8)}px Montserrat, sans-serif`;
      g.fillText(m.texto ?? "", p[0], p[1]);
      g.textAlign = "start";
      return;
    }
    case "linha": return linha(g, m.a!, m.b!, c, m.t);
    case "esperta": {
      linha(g, m.a!, m.b!, "#12a150");
      return m.texto ? etiqueta(g, [(m.a![0] + m.b![0]) / 2 + 6, (m.a![1] + m.b![1]) / 2 + 6], m.texto) : undefined;
    }
    case "cursor": {
      linha(g, m.a!, m.b!, "#fff", false, 3); // para se ver sobre qualquer cor
      return linha(g, m.a!, m.b!, "#17171c", false, 1.25);
    }
    case "ancora": return quadrado(g, p, 6, c, !!m.cheia);
    case "pega": return bola(g, p, 3, c, c);
    case "canto": return bola(g, p, 4.5, m.cheia ? c : "#fff", c);
    case "texto": {
      g.save();
      g.globalAlpha = 0.3;
      g.fillStyle = AZUL;
      g.fill(new Path2D(m.d!));
      return g.restore();
    }
    case "medida": return m.texto ? etiqueta(g, [p[0] + 14, p[1] + 14], m.texto) : undefined;
  }
}

const CURSORES: Record<string, string> = {
  Arrow: "default", ArrowHollow: "default", Move: "move", Copy: "copy", ResizeH: "ew-resize", ResizeV: "ns-resize", ResizeNwSe: "nwse-resize", ResizeNeSw: "nesw-resize",
  Rotate: "grab", Text: "text", Hand: "grab", HandGrab: "grabbing", ZoomIn: "zoom-in", ZoomOut: "zoom-out", LoadedText: "cell", LoadedGraphic: "copy", ThreadLink: "alias", Unthread: "no-drop", NotAllowed: "not-allowed",
};
/** O cursor do motor, no que o sistema tem de mais parecido. */
export function cursorDe(c: unknown): string {
  const nome = typeof c === "string" ? c : c && typeof c === "object" ? Object.keys(c)[0] : "Arrow";
  return CURSORES[nome] ?? (nome.startsWith("TableSelect") ? "cell" : "crosshair");
}
