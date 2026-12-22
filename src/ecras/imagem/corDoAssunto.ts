// Imagem · A luz estragou a cor que não pode mudar (o verniz, a pele, o produto)? Compara a cor média do sítio que se segue,
// sem a luz e com ela, medida no visor (`motor.ts`). A luz só mexe em luz e cor: nunca alisa nem muda feições.
import type { Trava } from "./assunto.ts";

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

export interface MudancaDeCor {
  /** Quanto muda o tom, com a claridade igualada (ΔE; perto de 2 já se nota lado a lado). */
  tom: number;
  /** Quanto fica mais claro (ou mais escuro, com sinal menos), em pontos de 0 a 100. */
  claro: number;
}

export function mudancaDeCor(antes: Cor, depois: Cor): MudancaDeCor {
  const [a, d] = [linear(antes), linear(depois)];
  if (a < 1e-5 || d < 1e-5) return { tom: 0, claro: 0 };
  const [l0, a0, b0] = lab(antes);
  const [, a1, b1] = lab(depois, a / d);
  return { tom: Math.hypot(a1 - a0, b1 - b0), claro: lab(depois)[0] - l0 };
}

const FALAS: Record<Trava, { tom: string; claro: string; bem: string } | null> = {
  verniz: { tom: "A cor da luz está a mudar o tom do verniz.", claro: "O verniz está a aparecer mais claro do que é.", bem: "A cor do verniz mantém-se neste momento do vídeo." },
  pele: { tom: "A cor da luz está a mudar o tom da pele.", claro: "A pele está a aparecer mais clara do que é.", bem: "O tom da pele mantém-se natural neste momento do vídeo." },
  produto: { tom: "A cor da luz está a mudar a cor do produto.", claro: "O produto está a aparecer mais claro do que é.", bem: "A cor do produto mantém-se neste momento do vídeo." },
  nenhuma: null,
};

/** O que se diz ao Davi. `rigor`: num vídeo de produto aceita-se menos. `null` = aqui não há cor a guardar. */
export function avisoDaCor({ tom, claro }: MudancaDeCor, trava: Trava, rigor: boolean): { mal: boolean; texto: string } | null {
  const f = FALAS[trava];
  if (!f) return null;
  const fim = rigor && trava !== "pele" ? " Num vídeo de produto, a cor tem de ser a verdadeira." : "";
  if (tom > (rigor ? 2 : 3)) return { mal: true, texto: `${f.tom} Põe-na mais perto do zero.${fim}` };
  // Na pele nota-se mais cedo.
  if (claro > (rigor ? 7 : trava === "pele" ? 8 : 10)) return { mal: true, texto: `${f.claro} Baixa a força.${fim}` };
  return { mal: false, texto: f.bem };
}
