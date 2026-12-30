// Passar uma arte de uma medida para outra: onde fica cada parte, e o que há a avisar. São só contas; quem mexe na imagem é o motor.
import type { Limites } from "../foto/tipos";

/** `fundo` enche a folha (pode ficar cortado, nunca esticado); `preso` é o logótipo e o que não se muda. */
export type Papel = "fundo" | "texto" | "imagem" | "preso";
export interface Parte { id: number; papel: Papel; limites: Limites }
export interface Folha { largura: number; altura: number }
/** A mesma escala nos dois sentidos: não há forma de esticar uma parte. */
export interface Lugar { id: number; escala: number; limites: Limites }

/** Abaixo disto é arredondamento do motor, não um corte que se veja. */
const FOLGA = 0.01;
const menor = (f: Folha) => Math.min(f.largura, f.altura);

/** O sexto da folha junto a cada ponta guarda a distância a essa ponta (o canto do logótipo); o meio estica-se entre os dois. */
const PONTA = 1 / 6;

/** Onde fica uma parte num dos sentidos. O centro anda sempre para o mesmo lado: o que estava por baixo continua por baixo. */
function noEixo(inicio: number, tamanho: number, folhaDe: number, folhaPara: number, escala: number, margem: number): number {
  const novo = tamanho * escala;
  const centro = inicio + tamanho / 2;
  const ponta = folhaDe * PONTA;
  // Numa arte muito comprida as duas pontas não cabiam na folha nova, e o meio andava ao contrário: encolhem até caber.
  const naPonta = Math.min(margem, (folhaPara * 0.45) / ponta);
  const meio = (folhaPara - 2 * ponta * naPonta) / (folhaDe - 2 * ponta);
  const centroNovo = centro <= ponta ? centro * naPonta
    : centro >= folhaDe - ponta ? folhaPara - (folhaDe - centro) * naPonta
    : ponta * naPonta + (centro - ponta) * meio;
  const sitio = centroNovo - novo / 2;
  // O que estava todo dentro da folha, e cabe na nova, não fica cortado pela conta.
  const estavaDentro = inicio >= 0 && inicio + tamanho <= folhaDe;
  return estavaDentro && novo <= folhaPara ? Math.min(folhaPara - novo, Math.max(0, sitio)) : sitio;
}

/**
 * A faixa (ou a etiqueta) onde uma parte está pousada: anda com ela, para o texto não sair de cima da sua cor. É a mais pequena:
 * o preço está no selo, mesmo que por baixo dos dois haja um cartão.
 * Uma forma maior do que meia folha é uma moldura à volta de tudo, e essa não leva nada consigo.
 */
function pousadaEm(p: Parte, partes: Parte[], folha: Folha): Parte | null {
  const folga = menor(folha) * FOLGA;
  const [x, y, l, a] = p.limites;
  const dentro = ([bx, by, bl, ba]: Limites) => x >= bx - folga && y >= by - folga && x + l <= bx + bl + folga && y + a <= by + ba + folga;
  return partes
    .filter((q) => q.papel === "preso" && q.id !== p.id && area(q.limites) > area(p.limites) && area(q.limites) <= (folha.largura * folha.altura) / 2 && dentro(q.limites))
    .sort((b, c) => area(b.limites) - area(c.limites))[0] ?? null;
}

/** `modelo`: a folha de que `de` já foi tirada. Sem ela, o que as fotografias encolheram na primeira passagem encolhia outra vez. */
export function passarParaMedida(partes: Parte[], de: Folha, para: Folha, modelo: Folha = de): Lugar[] {
  // O texto e o logótipo seguem o lado menor: do story para o post ficam do mesmo tamanho e continuam a ler-se.
  const margem = menor(para) / menor(de);
  const quanto = (f: Folha) => Math.min(f.largura / modelo.largura, f.altura / modelo.altura);
  const cabe = quanto(para) / quanto(de);
  const sozinha = ({ id, papel, limites: [x, y, l, a] }: Parte): Lugar => {
    if (papel === "fundo") {
      const escala = Math.max(para.largura / l, para.altura / a);
      return { id, escala, limites: [(para.largura - l * escala) / 2, (para.altura - a * escala) / 2, l * escala, a * escala] };
    }
    const escala = papel === "imagem" ? cabe : margem;
    return {
      id, escala,
      limites: [noEixo(x, l, de.largura, para.largura, escala, margem), noEixo(y, a, de.altura, para.altura, escala, margem), l * escala, a * escala],
    };
  };
  // Em cadeia, até à forma que não está pousada em nenhuma: cada uma é maior do que a de cima, por isso acaba sempre.
  const comAFaixa = (p: Parte): Lugar => {
    const faixa = p.papel === "fundo" ? null : pousadaEm(p, partes, de);
    if (!faixa) return sozinha(p);
    const { escala, limites: [x, y] } = comAFaixa(faixa);
    const [px, py, l, a] = p.limites;
    return { id: p.id, escala, limites: [x + (px - faixa.limites[0]) * escala, y + (py - faixa.limites[1]) * escala, l * escala, a * escala] };
  };
  return partes.map(comAFaixa);
}

export type AvisoDaMedida =
  | { tipo: "texto_fora" | "preso_fora"; id: number }
  | { tipo: "texto_nao_cabe"; id: number }
  | { tipo: "imagem_cortada"; id: number; /** 0 a 1 do que se deixa de ver. */ parte: number }
  | { tipo: "sobrepostos"; id: number; com: number }
  | { tipo: "letra_em_falta"; id: 0; letra: string };

const comum = ([ax, ay, al, aa]: Limites, [bx, by, bl, ba]: Limites) =>
  Math.max(0, Math.min(ax + al, bx + bl) - Math.max(ax, bx)) * Math.max(0, Math.min(ay + aa, by + ba) - Math.max(ay, by));
const area = (r: Limites) => r[2] * r[3];
const cortada = (r: Limites, f: Folha) => (area(r) > 0 ? 1 - comum(r, [0, 0, f.largura, f.altura]) / area(r) : 0);
/**
 * O que ficou pior do que na arte de partida: o que já lá estava cortado ou sobreposto foi escolha de quem a fez.
 * `depois` é o que o motor diz que ficou. `naoCabem` são os textos que não cabem na caixa: só o motor sabe quebrar as linhas.
 */
export function avisosDaMedida(antes: Parte[], de: Folha, depois: { id: number; limites: Limites }[], para: Folha, naoCabem: number[] = []): AvisoDaMedida[] {
  const avisos: AvisoDaMedida[] = [];
  const novo = new Map(depois.map((d) => [d.id, d.limites]));
  const vivas = antes.filter((p) => p.papel !== "fundo" && novo.has(p.id));
  const onde = (p: Parte) => novo.get(p.id) as Limites;
  for (const p of antes) {
    const l = novo.get(p.id);
    if (!l) continue;
    if (naoCabem.includes(p.id)) avisos.push({ tipo: "texto_nao_cabe", id: p.id });
    const parte = cortada(l, para);
    if (parte <= cortada(p.limites, de) + FOLGA) continue;
    if (p.papel === "texto") avisos.push({ tipo: "texto_fora", id: p.id });
    else if (p.papel === "preso") avisos.push({ tipo: "preso_fora", id: p.id });
    else avisos.push({ tipo: "imagem_cortada", id: p.id, parte });
  }
  vivas.forEach((p, i) => {
    for (const q of vivas.slice(i + 1)) {
      if (p.papel === "imagem" && q.papel === "imagem") continue;
      const parteDe = (a: Limites, b: Limites) => comum(a, b) / Math.max(1, Math.min(area(a), area(b)));
      if (parteDe(onde(p), onde(q)) > parteDe(p.limites, q.limites) + FOLGA) avisos.push({ tipo: "sobrepostos", id: p.id, com: q.id });
    }
  });
  return avisos;
}
