// O que se desenha por cima do documento: as guias da ferramenta e as marcas da selecção. Vem do motor já em píxeis de ecrã.
import type { Cor, Marca, Ponto, Vista } from "./tipos";
import { aoDocumento, aoEcra, GRELHA } from "./vista";

const AZUL = "#1f55e0";
const VERMELHO = "#c62828";
const cor = (c: Cor | null | undefined, falta = AZUL) => (c ? `rgb(${c[0]} ${c[1]} ${c[2]} / ${c.length > 3 ? (c as number[])[3] / 255 : 1})` : falta);

function quadrado(g: CanvasRenderingContext2D, [x, y]: Ponto, lado: number, c: string, cheia: boolean) {
  const m = lado / 2;
  g.fillStyle = cheia ? c : "#fff";
  g.strokeStyle = c;
  g.lineWidth = 1;
  g.fillRect(x - m, y - m, lado, lado);
  g.strokeRect(x - m, y - m, lado, lado);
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
function etiqueta(g: CanvasRenderingContext2D, [x, y]: Ponto, texto: string, fundo: string, letra: string) {
  g.font = "600 11px Montserrat, sans-serif";
  g.textBaseline = "middle";
  const linhas = texto.split("\n");
  const l = Math.max(...linhas.map((s) => g.measureText(s).width)) + 12;
  const a = linhas.length * 15 + 5;
  g.fillStyle = fundo;
  g.beginPath();
  g.roundRect(x, y, l, a, 4);
  g.fill();
  g.fillStyle = letra;
  linhas.forEach((s, i) => g.fillText(s, x + 6, y + 10 + i * 15));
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
function traco(g: CanvasRenderingContext2D, d: string, c: string, largura = 1, tracejado = false) {
  g.setLineDash(tracejado ? [4, 3] : []);
  g.strokeStyle = c;
  g.lineWidth = largura;
  g.stroke(new Path2D(d));
  g.setLineDash([]);
}

/** As oito pegas de uma caixa: os cantos e o meio de cada lado. */
export function pegasDaCaixa(q: Ponto[]): Ponto[] {
  return q.flatMap((p, i) => {
    const s = q[(i + 1) % q.length];
    return [p, [(p[0] + s[0]) / 2, (p[1] + s[1]) / 2] as Ponto];
  });
}

export function desenharMarca(g: CanvasRenderingContext2D, m: Marca, dizer: (texto: string) => string) {
  const c = cor(m.c);
  const p = m.p as Ponto;
  switch (m.k) {
    case "contorno": return traco(g, m.d!, c, m.chave ? 3 : m.passar ? 1.5 : 1);
    case "caminho": return traco(g, m.d!, c, m.w || 1, m.t);
    case "faixa": return traco(g, m.d!, c, m.w || 1);
    case "laco": {
      g.fillStyle = "rgb(31 85 224 / 0.08)";
      g.fill(new Path2D(m.d!));
      return traco(g, m.d!, AZUL, 1, !m.dentro);
    }
    case "linha": return linha(g, m.a!, m.b!, c, m.t);
    case "cursor": {
      linha(g, m.a!, m.b!, "#fff", false, 3); // para se ver sobre qualquer cor
      return linha(g, m.a!, m.b!, "#17171c", m.t, 1.25);
    }
    case "ancora": return quadrado(g, p, m.w || 6, c, !!m.cheia);
    case "bola": return bola(g, p, (m.w || 7) / 2, m.cheia ? c : "#fff", c);
    case "pega": return bola(g, p, 3, c, c);
    case "canto": {
      bola(g, p, 5, "#fff", c);
      return bola(g, p, 2, c, c);
    }
    case "caixa": {
      const q = m.p as Ponto[];
      traco(g, `M${q.map((v) => v.join(" ")).join("L")}Z`, c);
      return pegasDaCaixa(q).forEach((v) => quadrado(g, v, 7, c, false));
    }
    case "etiqueta": return etiqueta(g, p, dizer(m.texto ?? ""), c, "#fff");
    case "medida":
    case "dica": return m.texto ? etiqueta(g, [p[0] + 14, p[1] + 14], dizer(m.texto), "#17171ce6", "#fff") : undefined;
    case "distancia": {
      linha(g, m.a!, m.b!, c);
      return etiqueta(g, [(m.a![0] + m.b![0]) / 2 + 6, (m.a![1] + m.b![1]) / 2 + 6], dizer(m.texto ?? ""), c, "#fff");
    }
    case "mancha":
    case "texto": {
      g.save();
      g.globalAlpha = 0.3;
      g.fillStyle = c;
      g.fill(new Path2D(m.d!));
      return g.restore();
    }
    case "peca": {
      if (m.b) linha(g, p, m.b as Ponto, c);
      const r = m.w!;
      if (m.forma === "bola") return bola(g, p, r, m.cheia ? c : "#fff", c);
      if (m.forma === "quadrado") return quadrado(g, p, 2 * r, c, !!m.cheia);
      g.beginPath();
      g.moveTo(p[0], p[1] - r);
      g.lineTo(p[0] + r, p[1]);
      g.lineTo(p[0], p[1] + r);
      g.lineTo(p[0] - r, p[1]);
      g.closePath();
      g.fillStyle = "#fff";
      g.fill();
      g.strokeStyle = c;
      g.lineWidth = 1;
      return g.stroke();
    }
    // Uma folha numerada: as fatias e as páginas da impressão.
    case "folha": {
      g.globalAlpha = m.cheia ? 1 : 0.45;
      traco(g, m.d!, VERMELHO, 1, m.t);
      if (m.texto) etiqueta(g, [p[0] + 3, p[1] + 3], m.texto, VERMELHO, "#fff");
      g.globalAlpha = 1;
      return;
    }
    case "amostra": {
      g.fillStyle = c;
      g.fillRect(p[0] - 6, p[1] - 6, 12, 12);
      g.strokeStyle = m.cheia ? AZUL : "#fff";
      g.lineWidth = 2;
      return g.strokeRect(p[0] - 6, p[1] - 6, 12, 12);
    }
    case "valores": {
      let x = Math.max(m.a![0], m.b![0]) + 14;
      const y = Math.max(m.a![1], m.b![1]) + 14;
      for (const v of m.celulas ?? []) {
        const texto = `${dizer(v.nome)} ${v.texto}`;
        etiqueta(g, [x, y], texto, v.errada ? "#c62828" : v.activa ? AZUL : "#17171ce6", "#fff");
        x += g.measureText(texto).width + 16;
      }
      return;
    }
  }
}

/** O cursor do motor, no que o sistema tem de mais parecido. */
export function cursorDe(c: unknown): string {
  const nome = typeof c === "string" ? c : c && typeof c === "object" ? Object.keys(c)[0] : "";
  if (nome === "ResizeH") return "ew-resize";
  if (nome === "ResizeV") return "ns-resize";
  if (nome === "ResizeNwSe") return "nwse-resize";
  if (nome === "ResizeNeSw") return "nesw-resize";
  if (/^(Move|SelectionMove|SharedPointsMove)$/.test(nome)) return "move";
  if (/Copy$/.test(nome)) return "copy";
  if (/^Rotate/.test(nome)) return "grab";
  if (/^(Arrow|ArrowHollow|Direct|Group|Shared|SelectBy|Reshape)/.test(nome) || !nome) return "default";
  if (/Type|Text/.test(nome)) return "text";
  if (/Forbidden|NotAllowed|Blocked/.test(nome)) return "not-allowed";
  return "crosshair";
}

/** A grelha: os riscos que se vejam a pelo menos 5 píxeis uns dos outros. */
export function desenharGrelha(g: CanvasRenderingContext2D, v: Vista) {
  const cantos = [aoDocumento(v, 0, 0), aoDocumento(v, v.largura, 0), aoDocumento(v, 0, v.altura), aoDocumento(v, v.largura, v.altura)];
  const [x0, x1, y0, y1] = [Math.min(...cantos.map((c) => c[0])), Math.max(...cantos.map((c) => c[0])), Math.min(...cantos.map((c) => c[1])), Math.max(...cantos.map((c) => c[1]))];
  let passo = GRELHA.espaco / GRELHA.partes;
  let forte = GRELHA.partes; // de quantos em quantos riscos vem um mais carregado
  while (passo * v.zoom < 5) { passo *= 10; forte = 10; }
  g.lineWidth = 1;
  for (const carregado of [false, true]) {
    g.strokeStyle = `rgb(120 130 150 / ${carregado ? 0.5 : 0.22})`;
    g.beginPath();
    const risco = (i: number, a: Ponto, b: Ponto) => { if ((i % forte === 0) === carregado) { g.moveTo(...a); g.lineTo(...b); } };
    for (let i = Math.ceil(x0 / passo); i * passo <= x1; i++) risco(i, aoEcra(v, i * passo, y0), aoEcra(v, i * passo, y1));
    for (let i = Math.ceil(y0 / passo); i * passo <= y1; i++) risco(i, aoEcra(v, x0, i * passo), aoEcra(v, x1, i * passo));
    g.stroke();
  }
}
