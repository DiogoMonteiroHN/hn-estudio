// Mover, esticar e rodar: as contas, sem ecrã. Uma matriz é [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f.
import type { Camada, Limites } from "./tipos";

export type Matriz = [number, number, number, number, number, number];
export type Ponto = [number, number];
export type Pega = "ce" | "cd" | "be" | "bd"; // cima/baixo, esquerda/direita

export const aplicar = (m: Matriz, [x, y]: Ponto): Ponto => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

export const cantos = ([x, y, l, a]: Limites): Record<Pega, Ponto> => ({ ce: [x, y], cd: [x + l, y], be: [x, y + a], bd: [x + l, y + a] });
const OPOSTA: Record<Pega, Pega> = { ce: "bd", cd: "be", be: "cd", bd: "ce" };
const MINIMO = 0.02;

/** Puxar um canto: o canto oposto fica onde está. `livre` deixa mudar a forma. */
export function esticar(caixa: Limites, pega: Pega, ate: Ponto, livre: boolean): Matriz {
  const [ax, ay] = cantos(caixa)[OPOSTA[pega]];
  const [hx, hy] = cantos(caixa)[pega];
  const [vx, vy] = [hx - ax, hy - ay];
  let sx: number, sy: number;
  if (livre) {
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

/** Mover com íman ao centro do documento: `perto` é a distância a que prende. */
export function mover([x, y, l, a]: Limites, dx: number, dy: number, largura: number, altura: number, perto: number): { dx: number; dy: number; meioX: boolean; meioY: boolean } {
  const fx = largura / 2 - (x + l / 2);
  const fy = altura / 2 - (y + a / 2);
  const meioX = Math.abs(dx - fx) <= perto;
  const meioY = Math.abs(dy - fy) <= perto;
  return { dx: Math.round(meioX ? fx : dx), dy: Math.round(meioY ? fy : dy), meioX, meioY };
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

/** O recorte nunca sai da imagem, e respeita a proporção escolhida. */
export function novoRecorte(caixa: Limites, pega: Pega | "dentro", de: Ponto, p: Ponto, proporcao: number | null, largura: number, altura: number): Limites {
  if (pega === "dentro") {
    const x = Math.round(Math.min(Math.max(0, caixa[0] + p[0] - de[0]), largura - caixa[2]));
    const y = Math.round(Math.min(Math.max(0, caixa[1] + p[1] - de[1]), altura - caixa[3]));
    return [x, y, caixa[2], caixa[3]];
  }
  const fixo = cantos(caixa)[OPOSTA[pega]];
  const paraEsquerda = pega === "ce" || pega === "be";
  const paraCima = pega === "ce" || pega === "cd";
  const [maxL, maxA] = [paraEsquerda ? fixo[0] : largura - fixo[0], paraCima ? fixo[1] : altura - fixo[1]];
  let l = Math.min(maxL, Math.max(8, paraEsquerda ? fixo[0] - p[0] : p[0] - fixo[0]));
  let a = Math.min(maxA, Math.max(8, paraCima ? fixo[1] - p[1] : p[1] - fixo[1]));
  if (proporcao) {
    l = Math.min(Math.max(l, a * proporcao), maxL, maxA * proporcao);
    a = l / proporcao;
  }
  [l, a] = [Math.round(l), Math.round(a)];
  return [paraEsquerda ? fixo[0] - l : fixo[0], paraCima ? fixo[1] - a : fixo[1], l, a];
}
