// Mover, esticar e rodar: as contas, sem ecrã. Uma matriz é [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f.
import type { Camada, Limites } from "./tipos";

export type Matriz = [number, number, number, number, number, number];
export type Ponto = [number, number];
/** Os cantos (cima/baixo, esquerda/direita) e o meio de cada lado. */
export type Canto = "ce" | "cd" | "be" | "bd";
export type Pega = Canto | "c" | "b" | "e" | "d";
export const CANTOS: Canto[] = ["ce", "cd", "bd", "be"];
export const PEGAS: Pega[] = [...CANTOS, "c", "b", "e", "d"];

export const aplicar = (m: Matriz, [x, y]: Ponto): Ponto => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

export const cantos = ([x, y, l, a]: Limites): Record<Pega, Ponto> => ({
  ce: [x, y], cd: [x + l, y], be: [x, y + a], bd: [x + l, y + a], c: [x + l / 2, y], b: [x + l / 2, y + a], e: [x, y + a / 2], d: [x + l, y + a / 2],
});
const OPOSTA: Record<Pega, Pega> = { ce: "bd", cd: "be", be: "cd", bd: "ce", c: "b", b: "c", e: "d", d: "e" };
const deCanto = (p: Pega): p is Canto => p.length === 2;
/** O ponto rodado `g` graus à volta de `c`, no sentido dos ponteiros (o ecrã tem o y para baixo). */
export function girar([x, y]: Ponto, [cx, cy]: Ponto, g: number): Ponto {
  const [c, s] = [Math.cos((g * Math.PI) / 180), Math.sin((g * Math.PI) / 180)];
  return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
}
const MINIMO = 0.02;

/** Puxar um canto ou um lado: o oposto fica onde está, ou o centro, com `doCentro`. `livre` deixa mudar a forma. */
export function esticar(caixa: Limites, pega: Pega, ate: Ponto, livre: boolean, doCentro = false): Matriz {
  const [ax, ay] = doCentro ? [caixa[0] + caixa[2] / 2, caixa[1] + caixa[3] / 2] : cantos(caixa)[OPOSTA[pega]];
  const [hx, hy] = cantos(caixa)[pega];
  const [vx, vy] = [hx - ax, hy - ay];
  let sx: number, sy: number;
  if (!deCanto(pega)) {
    const deitado = pega === "e" || pega === "d";
    sx = deitado ? Math.max(MINIMO, (ate[0] - ax) / (vx || 1)) : 1;
    sy = deitado ? 1 : Math.max(MINIMO, (ate[1] - ay) / (vy || 1));
  } else if (livre) {
    sx = Math.max(MINIMO, (ate[0] - ax) / (vx || 1));
    sy = Math.max(MINIMO, (ate[1] - ay) / (vy || 1));
  } else {
    sx = sy = Math.max(MINIMO, ((ate[0] - ax) * vx + (ate[1] - ay) * vy) / (vx * vx + vy * vy || 1));
  }
  return [sx, 0, 0, sy, ax * (1 - sx), ay * (1 - sy)];
}

/** Rodar à volta do centro. `aos15`: só de 15 em 15 graus. */
export function rodar([x, y, l, a]: Limites, de: Ponto, ate: Ponto, aos15: boolean): Matriz {
  const [cx, cy] = [x + l / 2, y + a / 2];
  let t = Math.atan2(ate[1] - cy, ate[0] - cx) - Math.atan2(de[1] - cy, de[0] - cx);
  if (aos15) t = (Math.round((t * 12) / Math.PI) * Math.PI) / 12;
  const [c, s] = [Math.cos(t), Math.sin(t)];
  return [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy];
}

// ── Encaixe ──
/** Onde as coisas prendem ao mexer: x e y do documento, dos guias, da grelha e das outras camadas. */
export interface Alvos { x: number[]; y: number[] }
export interface Encaixado { d: number; linhas: number[] }
/** Com que `d` algum destes sítios (já deslocados de `quer`) cai num alvo, se houver um a menos de `perto`. */
function encaixarEixo(sitios: number[], alvos: number[], quer: number, perto: number): Encaixado {
  let melhor = perto + 1e-9;
  let d = quer;
  for (const s of sitios) for (const a of alvos) {
    const falta = a - (s + quer);
    if (Math.abs(falta) < melhor) [melhor, d] = [Math.abs(falta), quer + falta];
  }
  return { d, linhas: melhor > perto ? [] : [...new Set(alvos.filter((a) => sitios.some((s) => Math.abs(s + d - a) < 0.01)))] };
}
/** Mover uma caixa: prendem os lados e o centro. `perto` a zero não prende nada. */
export function mover([x, y, l, a]: Limites, dx: number, dy: number, alvos: Alvos, perto: number): { dx: number; dy: number; x: number[]; y: number[] } {
  if (perto <= 0) return { dx: Math.round(dx), dy: Math.round(dy), x: [], y: [] };
  const h = encaixarEixo([x, x + l / 2, x + l], alvos.x, dx, perto);
  const v = encaixarEixo([y, y + a / 2, y + a], alvos.y, dy, perto);
  return { dx: Math.round(h.d), dy: Math.round(v.d), x: h.linhas, y: v.linhas };
}
export function encaixarPonto([x, y]: Ponto, alvos: Alvos, perto: number): { p: Ponto; x: number[]; y: number[] } {
  if (perto <= 0) return { p: [x, y], x: [], y: [] };
  const [h, v] = [encaixarEixo([x], alvos.x, 0, perto), encaixarEixo([y], alvos.y, 0, perto)];
  return { p: [x + h.d, y + v.d], x: h.linhas, y: v.linhas };
}
export function alvosDe(largura: number, altura: number, m: { guias?: { h: number[]; v: number[] }; caixas?: Limites[]; grelha?: number }): Alvos {
  const x = [0, largura / 2, largura, ...(m.guias?.v ?? [])];
  const y = [0, altura / 2, altura, ...(m.guias?.h ?? [])];
  for (const [cx, cy, l, a] of m.caixas ?? []) {
    x.push(cx, cx + l / 2, cx + l);
    y.push(cy, cy + a / 2, cy + a);
  }
  if (m.grelha) {
    for (let i = m.grelha; i < largura; i += m.grelha) x.push(i);
    for (let i = m.grelha; i < altura; i += m.grelha) y.push(i);
  }
  return { x, y };
}

/** Um grupo não traz limites do motor: são os das camadas que se vêem dentro dele. */
export const limitesDe = (c: Camada): Limites | null => (!c.visivel ? null : c.prancheta ?? (c.filhas ? juntar(c.filhas.map(limitesDe)) : c.limites));

// ── Transformar ──
/** Os quatro cantos, pela ordem do motor: cima-esquerda, cima-direita, baixo-direita, baixo-esquerda. */
export type Quadro = [Ponto, Ponto, Ponto, Ponto];
export const quadroDe = (c: Limites): Quadro => CANTOS.map((k) => cantos(c)[k]) as Quadro;
export const meioDe = (q: Quadro): Ponto => [(q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4];
const LADO: Partial<Record<Pega, [number, number]>> = { c: [0, 1], d: [1, 2], b: [2, 3], e: [3, 0] };
export const meioDoLado = (q: Quadro, p: Pega): Ponto => {
  const l = LADO[p];
  if (!l) return q[CANTOS.indexOf(p as Canto)];
  return [(q[l[0]][0] + q[l[1]][0]) / 2, (q[l[0]][1] + q[l[1]][1]) / 2];
};
export type ModoDeTransformar = "livre" | "inclinar" | "distorcer" | "perspectiva";
/** Puxar uma pega do quadro. As contas da escala fazem-se nos eixos do próprio quadro, para ele poder estar rodado. */
export function mexerNoQuadro(q: Quadro, pega: Pega, de: Ponto, ate: Ponto, modo: ModoDeTransformar, m: { livre: boolean; doCentro: boolean }): Quadro {
  const [dx, dy] = [ate[0] - de[0], ate[1] - de[1]];
  const novo = q.map((p) => [...p]) as Quadro;
  const l = LADO[pega];
  if (modo === "distorcer") {
    for (const i of l ?? [CANTOS.indexOf(pega as Canto)]) novo[i] = [q[i][0] + dx, q[i][1] + dy];
    return novo;
  }
  const u: Ponto = [q[1][0] - q[0][0], q[1][1] - q[0][1]];
  const v: Ponto = [q[3][0] - q[0][0], q[3][1] - q[0][1]];
  if (modo === "inclinar" && l) {
    const eixo = pega === "c" || pega === "b" ? u : v;
    const k = (dx * eixo[0] + dy * eixo[1]) / (eixo[0] ** 2 + eixo[1] ** 2 || 1);
    for (const i of l) novo[i] = [q[i][0] + eixo[0] * k, q[i][1] + eixo[1] * k];
    return novo;
  }
  if (modo === "perspectiva" && !l) {
    // O canto anda, e o vizinho do mesmo lado anda ao contrário.
    const i = CANTOS.indexOf(pega as Canto);
    const deitado = Math.abs(dx * u[0] + dy * u[1]) / Math.hypot(...u) >= Math.abs(dx * v[0] + dy * v[1]) / Math.hypot(...v);
    const eixo = deitado ? u : v;
    const k = (dx * eixo[0] + dy * eixo[1]) / (eixo[0] ** 2 + eixo[1] ** 2 || 1);
    const outro = deitado ? [1, 0, 3, 2][i] : [3, 2, 1, 0][i];
    novo[i] = [q[i][0] + eixo[0] * k, q[i][1] + eixo[1] * k];
    novo[outro] = [q[outro][0] - eixo[0] * k, q[outro][1] - eixo[1] * k];
    return novo;
  }
  // Escala: nas coordenadas do quadro (0 a 1 em cada eixo), com o lado oposto ou o centro parados.
  const det = u[0] * v[1] - u[1] * v[0] || 1;
  const local = (p: Ponto): Ponto => [((p[0] - q[0][0]) * v[1] - (p[1] - q[0][1]) * v[0]) / det, (u[0] * (p[1] - q[0][1]) - u[1] * (p[0] - q[0][0])) / det];
  const sitio: Record<Pega, Ponto> = { ce: [0, 0], cd: [1, 0], bd: [1, 1], be: [0, 1], c: [0.5, 0], b: [0.5, 1], e: [0, 0.5], d: [1, 0.5] };
  const [hx, hy] = sitio[pega];
  const [ax, ay] = m.doCentro ? [0.5, 0.5] : sitio[OPOSTA[pega]];
  const [px, py] = local([meioDoLado(q, pega)[0] + dx, meioDoLado(q, pega)[1] + dy]);
  let sx = hx === ax ? 1 : (px - ax) / (hx - ax);
  let sy = hy === ay ? 1 : (py - ay) / (hy - ay);
  if (!l && !m.livre) sx = sy = Math.max(sx, sy);
  if (Math.abs(sx) < MINIMO) sx = MINIMO;
  if (Math.abs(sy) < MINIMO) sy = MINIMO;
  return CANTOS.map((c) => {
    const [s, t] = [ax + (sitio[c][0] - ax) * sx, ay + (sitio[c][1] - ay) * sy];
    return [q[0][0] + u[0] * s + v[0] * t, q[0][1] + u[1] * s + v[1] * t];
  }) as Quadro;
}
export const rodarQuadro = (q: Quadro, g: number): Quadro => q.map((p) => girar(p, meioDe(q), g)) as Quadro;
export const anguloDe = (c: Ponto, p: Ponto) => (Math.atan2(p[1] - c[1], p[0] - c[0]) * 180) / Math.PI;

/** Os 16 pontos da malha de deformar, pousados na caixa. */
export const malhaDe = ([x, y, l, a]: Limites): Ponto[] => Array.from({ length: 16 }, (_, i): Ponto => [x + ((i % 4) * l) / 3, y + (Math.floor(i / 4) * a) / 3]);
/** Mexer num canto da malha leva os dois manípulos dele. */
export function mexerNaMalha(m: Ponto[], i: number, d: Ponto): Ponto[] {
  const [col, lin] = [i % 4, Math.floor(i / 4)];
  const leva = new Set([i]);
  if (col % 3 === 0 && lin % 3 === 0) for (const [a, b] of [[1, 0], [0, 1], [1, 1]]) leva.add((lin ? lin - b : b) * 4 + (col ? col - a : a));
  return m.map((p, j) => (leva.has(j) ? [p[0] + d[0], p[1] + d[1]] : p));
}

export function juntar(caixas: (Limites | null)[]): Limites | null {
  const v = caixas.filter((c): c is Limites => !!c && c[2] > 0 && c[3] > 0);
  if (!v.length) return null;
  const x0 = Math.min(...v.map((c) => c[0]));
  const y0 = Math.min(...v.map((c) => c[1]));
  return [x0, y0, Math.max(...v.map((c) => c[0] + c[2])) - x0, Math.max(...v.map((c) => c[1] + c[3])) - y0];
}

/** De dois cantos quaisquer a um rectângulo inteiro. `quadrado`: lados iguais. */
export function rectangulo(a: Ponto, b: Ponto, quadrado = false): Limites {
  let [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  if (quadrado) {
    const m = Math.max(Math.abs(dx), Math.abs(dy));
    [dx, dy] = [m * (Math.sign(dx) || 1), m * (Math.sign(dy) || 1)];
  }
  const [x, y] = [Math.round(Math.min(a[0], a[0] + dx)), Math.round(Math.min(a[1], a[1] + dy))];
  return [x, y, Math.round(Math.abs(dx)), Math.round(Math.abs(dy))];
}

export function* todas(camadas: Camada[]): Generator<Camada> {
  for (const c of camadas) {
    yield c;
    if (c.filhas) yield* todas(c.filhas);
  }
}
export function encontrar(camadas: Camada[], id: number | null): Camada | null {
  for (const c of todas(camadas)) if (c.id === id) return c;
  return null;
}
/** As escolhidas, sem as que já vão dentro de um grupo também escolhido (mexiam-se duas vezes). */
export function raizes(camadas: Camada[], escolhidas: number[]): Camada[] {
  return camadas.flatMap((c) => (escolhidas.includes(c.id) ? [c] : raizes(c.filhas ?? [], escolhidas)));
}

/** Os pontos de um traço, sem os que não acrescentam nada. */
export function maisUmPonto(pontos: number[][], p: number[], minimo: number): boolean {
  const u = pontos[pontos.length - 1];
  if (u && Math.hypot(u[0] - p[0], u[1] - p[1]) < minimo) return false;
  pontos.push(p);
  return true;
}

/** O recorte: a caixa (sem rodar) e quantos graus está rodada à volta do centro. Pode sair da imagem. */
export interface Recorte { caixa: Limites; angulo: number }
export function novoRecorte(r: Recorte, pega: Pega | "dentro" | "rodar", de: Ponto, p: Ponto, proporcao: number | null, m: { aos15?: boolean; doCentro?: boolean } = {}): Recorte {
  const [x, y, l, a] = r.caixa;
  const centro: Ponto = [x + l / 2, y + a / 2];
  if (pega === "rodar") {
    let g = r.angulo + anguloDe(centro, p) - anguloDe(centro, de);
    g = ((((m.aos15 ? Math.round(g / 15) * 15 : g) + 180) % 360) + 360) % 360 - 180;
    return { caixa: r.caixa, angulo: Math.round(g * 10) / 10 };
  }
  if (pega === "dentro") return { ...r, caixa: [Math.round(x + p[0] - de[0]), Math.round(y + p[1] - de[1]), l, a] };
  // Nas coordenadas da caixa direita, e depois o centro volta ao sítio onde o lado oposto fica parado.
  const q = girar(p, centro, -r.angulo);
  const fixo = m.doCentro ? centro : cantos(r.caixa)[OPOSTA[pega]];
  const [mexeL, mexeA] = [pega !== "c" && pega !== "b", pega !== "e" && pega !== "d"];
  const vezes = m.doCentro ? 2 : 1;
  let nl = mexeL ? Math.max(8, Math.abs(q[0] - fixo[0]) * vezes) : l;
  let na = mexeA ? Math.max(8, Math.abs(q[1] - fixo[1]) * vezes) : a;
  if (proporcao) {
    if (mexeL && mexeA) nl = Math.max(nl, na * proporcao);
    else if (mexeA) nl = na * proporcao;
    na = nl / proporcao;
  }
  [nl, na] = [Math.round(nl), Math.round(na)];
  const esq = pega.includes("e") ? -1 : pega.includes("d") ? 1 : 0;
  const cima = pega.startsWith("c") ? -1 : pega.startsWith("b") ? 1 : 0;
  const novo: Ponto = m.doCentro ? centro : [fixo[0] + (esq * nl) / 2, fixo[1] + (cima * na) / 2];
  const [cx, cy] = girar(novo, centro, r.angulo);
  return { angulo: r.angulo, caixa: [Math.round(cx - nl / 2), Math.round(cy - na / 2), nl, na] };
}
/** Endireitar por uma linha: o ângulo que a põe a direito, deitada ou ao alto, o que estiver mais perto. */
export function anguloDaLinha(de: Ponto, ate: Ponto): number {
  const g = anguloDe(de, ate);
  return Math.round((g - Math.round(g / 90) * 90) * 10) / 10;
}

/** A camada ao lado, no mesmo grupo. `sentido` −1 é para cima. */
export function vizinha(camadas: Camada[], id: number, sentido: -1 | 1): Camada | null {
  const i = camadas.findIndex((c) => c.id === id);
  if (i >= 0) return camadas[i + sentido] ?? null;
  for (const c of camadas) if (c.filhas && encontrar(c.filhas, id)) return vizinha(c.filhas, id, sentido);
  return null;
}
