// O modelo da placa de prémio. É um exemplo neutro, e di-lo no próprio desenho: ainda não há o ficheiro nem a medida da
// placa verdadeira. Quando houver, é este ficheiro que muda.
import type { PedidoDePlaca } from "./doHub";

const seguro = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** O tamanho da letra para caber na largura, por uma conta grosseira: acerta-se à mão no desenho. */
const cabe = (texto: string, maximo: number) => Math.min(maximo, 250 / Math.max(1, texto.length * 0.6));

export const MEDIDA_DA_PLACA = { largura: 300, altura: 200 };
export function modeloDaPlaca(p: Pick<PedidoDePlaca, "parceiro" | "escalao" | "ano">, frases: { parceiro: string; escalao: string; ano: string; aviso: string }): string {
  const { largura: l, altura: a } = MEDIDA_DA_PLACA;
  const linha = (id: string, texto: string, y: number, maximo: number, cor: string, peso = 400) =>
    `<text id="${id}" x="${l / 2}" y="${y}" font-family="Arial" font-weight="${peso}" font-size="${cabe(texto, maximo).toFixed(2)}" fill="${cor}" text-anchor="middle">${seguro(texto)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${l}mm" height="${a}mm" viewBox="0 0 ${l} ${a}">
<rect id="fundo" width="${l}" height="${a}" fill="#ffffff"/>
<rect id="moldura" x="12" y="12" width="${l - 24}" height="${a - 24}" fill="none" stroke="#17171c" stroke-width="0.8"/>
${linha("escalao", p.escalao ?? frases.escalao, 76, 24, "#17171c", 700)}
<path id="linha" d="M110 92H190" fill="none" stroke="#17171c" stroke-width="0.8"/>
${linha("parceiro", p.parceiro ?? frases.parceiro, 120, 17, "#17171c")}
${linha("ano", p.ano ? String(p.ano) : frases.ano, 146, 12, "#5b5b66")}
${linha("aviso", frases.aviso, 178, 5, "#d92d20")}
</svg>`;
}
