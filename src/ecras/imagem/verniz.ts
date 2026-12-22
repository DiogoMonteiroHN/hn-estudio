// Imagem · A luz mudou a cor do verniz? Compara a cor média da unha sem a luz e com ela, medida no visor (`motor.ts`).
type Cor = readonly number[];

/** Vídeo BT.709 (0 a 255) para CIE Lab. */
function lab(c: Cor, vezes = 1): [number, number, number] {
  const [r, g, b] = c.map((v) => (v / 255) ** 2.4 * vezes);
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505);
  const y = f(luz([r, g, b]));
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const luz = ([r, g, b]: Cor) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const linear = (c: Cor) => luz(c.map((v) => (v / 255) ** 2.4));

export interface MudancaDoVerniz {
  /** Quanto muda o tom, com a claridade igualada (ΔE; perto de 2 já se nota lado a lado). */
  tom: number;
  /** Quanto fica mais claro (ou mais escuro, com sinal menos), em pontos de 0 a 100. */
  claro: number;
}

export function mudancaDoVerniz(antes: Cor, depois: Cor): MudancaDoVerniz {
  const [a, d] = [linear(antes), linear(depois)];
  if (a < 1e-5 || d < 1e-5) return { tom: 0, claro: 0 };
  const [l0, a0, b0] = lab(antes);
  const [, a1, b1] = lab(depois, a / d);
  return { tom: Math.hypot(a1 - a0, b1 - b0), claro: lab(depois)[0] - l0 };
}

/** O aviso ao Davi, ou `null` se o verniz continua o mesmo. Num vídeo de produto aceita-se menos. */
export function avisoDoVerniz({ tom, claro }: MudancaDoVerniz, produto: boolean): string | null {
  const fim = produto ? " Num vídeo de produto, a cor tem de ser a do frasco." : "";
  if (tom > (produto ? 2 : 3)) return `A cor da luz está a mudar o tom do verniz. Põe-na mais perto do zero.${fim}`;
  if (claro > (produto ? 7 : 10)) return `O verniz está a aparecer mais claro do que é. Baixa a força.${fim}`;
  return null;
}
