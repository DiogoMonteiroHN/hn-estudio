// Os caminhos vectoriais: as contas da caneta e das setas de caminho, sem ecrã. Um caminho é como o motor o dá.
import type { Ponto } from "./geometria";
import type { Limites } from "./tipos";

export interface No { anchor: Ponto; in: Ponto; out: Ponto; smooth: boolean }
export interface Troco { closed: boolean; op?: string; knots: No[] }
export interface Caminho { subpaths: Troco[]; fillRule?: string; inverted?: boolean }

export const no = (p: Ponto, puxado?: Ponto): No =>
  puxado ? { anchor: p, out: puxado, in: [2 * p[0] - puxado[0], 2 * p[1] - puxado[1]], smooth: true } : { anchor: p, in: p, out: p, smooth: false };

/** Os lados de um troço: de que nó sai cada um, e para qual vai. */
export const lados = (t: Troco): [number, number][] => t.knots.flatMap((_, i): [number, number][] => (i + 1 < t.knots.length ? [[i, i + 1]] : t.closed && t.knots.length > 1 ? [[i, 0]] : []));
const curva = (a: No, b: No, t: number): Ponto => {
  const u = 1 - t;
  const [p, q, r, s] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [p * a.anchor[0] + q * a.out[0] + r * b.in[0] + s * b.anchor[0], p * a.anchor[1] + q * a.out[1] + r * b.in[1] + s * b.anchor[1]];
};
export const desenho = (c: Caminho, z: number): string => c.subpaths.map((t) => {
  if (!t.knots.length) return "";
  const p = ([x, y]: Ponto) => `${(x * z).toFixed(2)} ${(y * z).toFixed(2)}`;
  return `M${p(t.knots[0].anchor)}${lados(t).map(([a, b]) => `C${p(t.knots[a].out)} ${p(t.knots[b].in)} ${p(t.knots[b].anchor)}`).join("")}${t.closed ? "Z" : ""}`;
}).join("");

const dist = (a: Ponto, b: Ponto) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export function noPerto(c: Caminho, p: Ponto, alcance: number): [number, number] | null {
  let melhor: [number, number] | null = null;
  let d = alcance;
  c.subpaths.forEach((t, i) => t.knots.forEach((k, j) => {
    const x = dist(k.anchor, p);
    if (x <= d) [d, melhor] = [x, [i, j]];
  }));
  return melhor;
}
/** Só os manípulos dos nós escolhidos (os outros não se vêem). */
export function manipuloPerto(c: Caminho, dos: [number, number][], p: Ponto, alcance: number): { sub: number; no: number; lado: "in" | "out" } | null {
  for (const [sub, n] of dos) {
    const k = c.subpaths[sub]?.knots[n];
    for (const lado of ["out", "in"] as const) if (k && dist(k[lado], k.anchor) > 0.01 && dist(k[lado], p) <= alcance) return { sub, no: n, lado };
  }
  return null;
}
export function ladoPerto(c: Caminho, p: Ponto, alcance: number): { sub: number; no: number; t: number } | null {
  let melhor: { sub: number; no: number; t: number } | null = null;
  let d = alcance;
  c.subpaths.forEach((tr, sub) => lados(tr).forEach(([a, b]) => {
    for (let i = 0; i <= 40; i++) {
      const x = dist(curva(tr.knots[a], tr.knots[b], i / 40), p);
      if (x < d) [d, melhor] = [x, { sub, no: a, t: i / 40 }];
    }
  }));
  return melhor;
}
export function dentroDoTroco(t: Troco, p: Ponto): boolean {
  let dentro = false;
  const pts = t.knots.flatMap((k, i) => {
    const b = t.knots[(i + 1) % t.knots.length];
    return Array.from({ length: 12 }, (_, n) => curva(k, b, n / 12));
  });
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [[xi, yi], [xj, yj]] = [pts[i], pts[j]];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

/** Curvas que passam por todos os pontos (a caneta de curvatura e a livre). `cantos`: nós que ficam em bico. */
export function curvar(pontos: Ponto[], fechado: boolean, cantos: Set<number> = new Set()): No[] {
  const n = pontos.length;
  return pontos.map((p, i) => {
    const antes = i > 0 ? pontos[i - 1] : fechado ? pontos[n - 1] : null;
    const depois = i < n - 1 ? pontos[i + 1] : fechado ? pontos[0] : null;
    if (!antes || !depois || n < 3 || cantos.has(i)) return no(p);
    const [vx, vy] = [depois[0] - antes[0], depois[1] - antes[1]];
    const c = Math.hypot(vx, vy) || 1;
    const [a, b] = [dist(p, antes) / 3, dist(p, depois) / 3];
    return { anchor: p, in: [p[0] - (vx / c) * a, p[1] - (vy / c) * a], out: [p[0] + (vx / c) * b, p[1] + (vy / c) * b], smooth: true };
  });
}

/** Menos pontos, com o mesmo desenho até `erro` píxeis. */
export function simplificar(pontos: Ponto[], erro: number): Ponto[] {
  if (pontos.length < 3) return pontos;
  const [a, b] = [pontos[0], pontos[pontos.length - 1]];
  const c = dist(a, b);
  let [pior, onde] = [0, 0];
  for (let i = 1; i < pontos.length - 1; i++) {
    const p = pontos[i];
    const d = c < 1e-6 ? dist(p, a) : Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / c;
    if (d > pior) [pior, onde] = [d, i];
  }
  if (pior <= erro) return [a, b];
  return [...simplificar(pontos.slice(0, onde + 1), erro).slice(0, -1), ...simplificar(pontos.slice(onde), erro)];
}

/** Onde o risco à mão faz bico: no risco inteiro, a direcção `folga` píxeis antes e depois do ponto vira mais de 55°. */
export function bicos(risco: Ponto[], escolhidos: Ponto[], fechado: boolean, folga = 8): Set<number> {
  const n = risco.length;
  const ate = (i: number, passo: 1 | -1): Ponto | null => {
    for (let k = 1; k < n; k++) {
      const j = i + k * passo;
      if (!fechado && (j < 0 || j >= n)) return null;
      const p = risco[((j % n) + n) % n];
      if (dist(p, risco[i]) >= folga) return p;
    }
    return null;
  };
  const r = new Set<number>();
  escolhidos.forEach((p, k) => {
    const i = risco.indexOf(p);
    const [a, b] = [ate(i, -1), ate(i, 1)];
    if (!a || !b) return;
    const vira = Math.abs(Math.atan2(b[1] - p[1], b[0] - p[0]) - Math.atan2(p[1] - a[1], p[0] - a[0]));
    if (Math.min(vira, 2 * Math.PI - vira) > (55 * Math.PI) / 180) r.add(k);
  });
  return r;
}

/** O contorno de uma forma, para a desenhar como caminho e para a mostrar enquanto se arrasta. */
export function contornoDaForma(tipo: string, [x, y, l, a]: Limites, m: { cantos?: number; lados?: number; miolo?: number; de?: Ponto; ate?: Ponto; espessura?: number }): No[] {
  const [cx, cy, rx, ry] = [x + l / 2, y + a / 2, l / 2, a / 2];
  const K = 0.5522847498;
  const volta = (n: number, raio: (i: number) => number): Ponto[] => Array.from({ length: n }, (_, i): Ponto => {
    const g = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return [cx + Math.cos(g) * rx * raio(i), cy + Math.sin(g) * ry * raio(i)];
  });
  const lisos = (p: Ponto[]) => p.map((q) => no(q));
  if (tipo === "ellipse") {
    const k = (p: Ponto, dx: number, dy: number): No => ({ anchor: p, in: [p[0] - dx, p[1] - dy], out: [p[0] + dx, p[1] + dy], smooth: true });
    return [k([cx, y], rx * K, 0), k([x + l, cy], 0, ry * K), k([cx, y + a], -rx * K, 0), k([x, cy], 0, -ry * K)];
  }
  if (tipo === "line") {
    const [de, ate] = [m.de!, m.ate!];
    const c = Math.hypot(ate[0] - de[0], ate[1] - de[1]) || 1;
    const [nx, ny] = [(-(ate[1] - de[1]) / c) * (m.espessura! / 2), ((ate[0] - de[0]) / c) * (m.espessura! / 2)];
    return lisos([[de[0] - nx, de[1] - ny], [ate[0] - nx, ate[1] - ny], [ate[0] + nx, ate[1] + ny], [de[0] + nx, de[1] + ny]]);
  }
  if (tipo === "triangle") return lisos([[cx, y], [x + l, y + a], [x, y + a]]);
  if (tipo === "polygon") return lisos(volta(m.lados!, () => 1));
  if (tipo === "star") return lisos(volta(m.lados! * 2, (i) => (i % 2 ? m.miolo! : 1)));
  const r = Math.min(m.cantos ?? 0, rx, ry);
  if (!r) return lisos([[x, y], [x + l, y], [x + l, y + a], [x, y + a]]);
  const q = r * (1 - K);
  const s = (p: Ponto, dentro: Ponto, fora: Ponto): No => ({ anchor: p, in: dentro, out: fora, smooth: false });
  const [d, b] = [x + l, y + a];
  return [
    s([x + r, y], [x + q, y], [x + r, y]), s([d - r, y], [d - r, y], [d - q, y]), s([d, y + r], [d, y + q], [d, y + r]), s([d, b - r], [d, b - r], [d, b - q]),
    s([d - r, b], [d - q, b], [d - r, b]), s([x + r, b], [x + r, b], [x + q, b]), s([x, b - r], [x, b - q], [x, b - r]), s([x, y + r], [x, y + r], [x, y + q]),
  ];
}
