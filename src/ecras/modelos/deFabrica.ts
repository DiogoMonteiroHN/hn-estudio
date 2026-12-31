// Os modelos que vêm com o programa: neutros, sem marca. São os passos para os montar, porque um ficheiro no repositório
// não se conseguia rever.
import type { Chave } from "../../lingua/textos";
import type { Passo } from "../foto/tipos";
import type { Folha, Papel } from "./medir";
import type { IdDaMedida, Modelo, ParteDoModelo, ParteVista, TipoDeParte } from "./tipos";

type T = (c: Chave) => string;
interface Peca { nome: Chave; tipo: TipoDeParte; papel: Papel; caixa: [number, number, number, number]; cor: string; texto?: Chave; tamanho?: number; alinhar?: "left" | "center" }
interface DeFabrica {
  id: string;
  folha: Folha;
  passos: (t: T) => Passo[];
  partes: (t: T, vistas: ParteVista[]) => ParteDoModelo[];
  cartao: (t: T) => Modelo;
}

const TODAS: IdDaMedida[] = ["post", "story", "quadrado", "deitada"];
const ESCURO = "#17171C";

function fabricar(id: string, nome: Chave, pecas: Peca[]): DeFabrica {
  // O post: para as outras medidas o texto fica do mesmo tamanho, e de um story para baixo não haveria espaço.
  const folha = { largura: 1080, altura: 1350 };
  const parte = (t: T, p: Peca, n: number): ParteDoModelo => ({ id: n, nome: t(p.nome), tipo: p.tipo, papel: p.papel, muda: true });
  const linhas = ([x, y, l, a]: Peca["caixa"], tamanho: number, meio: boolean) =>
    [0.95, 0.6].slice(0, Math.max(1, Math.floor(a / tamanho / 1.2))).map((k, i) => `<rect x="${meio ? x + (l * (1 - k)) / 2 : x}" y="${y + tamanho * (0.2 + i * 1.2)}" width="${l * k}" height="${tamanho * 0.7}" rx="8" fill="${ESCURO}" fill-opacity=".82"/>`).join("");
  const desenho = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1350" width="270" height="338">${pecas.map((p) =>
    p.texto ? linhas(p.caixa, p.tamanho ?? 60, p.alinhar === "center") : `<rect x="${p.caixa[0]}" y="${p.caixa[1]}" width="${p.caixa[2]}" height="${p.caixa[3]}" fill="${p.cor}"/>`).join("")}</svg>`;
  return {
    id, folha,
    passos: (t) => pecas.flatMap((p): Passo[] => {
      const [x, y, width, height] = p.caixa;
      const novo: Passo = p.texto
        ? { id: "type.create", params: { text: t(p.texto), box: p.caixa, size: p.tamanho, color: p.cor, align: p.alinhar ?? "left", font: "Montserrat", weight: 700 } }
        : { id: "shape.create", params: { kind: "rect", rect: [x, y, width, height], fill: p.cor, stroke: null } };
      return [novo, { id: "layer.setProps", params: { name: t(p.nome) } }];
    }),
    /** As camadas acabadas de criar, pela ordem em que se criaram: a última está em cima. */
    partes: (t, vistas) => {
      const criadas = vistas.slice(0, pecas.length).reverse();
      return pecas.map((p, i) => parte(t, p, criadas[i]?.id ?? -1)).filter((p) => p.id >= 0);
    },
    cartao: (t) => ({
      chave: `p:${id}`, de: "programa", nome: t(nome), marca: null, caminho: null, equipa: null,
      ficha: {
        nome: t(nome), ferramenta: "foto", marca: null, medidas: TODAS, partes: pecas.map((p, i) => parte(t, p, i)), versao: 1, guardado_em: "", ...folha,
        miniatura: `data:image/svg+xml;utf8,${encodeURIComponent(desenho)}`,
      },
    }),
  };
}

const fundo = (cor: string): Peca => ({ nome: "md.p.fundo", tipo: "cor", papel: "fundo", caixa: [0, 0, 1080, 1350], cor });
export const DE_FABRICA: DeFabrica[] = [
  fabricar("titulo-foto", "md.f.titulo_foto", [
    fundo("#F4F4F5"),
    { nome: "md.p.fotografia", tipo: "imagem", papel: "imagem", caixa: [215, 400, 650, 650], cor: "#C9C9D1" },
    { nome: "md.p.titulo", tipo: "texto", papel: "texto", caixa: [90, 105, 900, 195], cor: ESCURO, texto: "md.x.titulo", tamanho: 80, alinhar: "center" },
    { nome: "md.p.linha", tipo: "texto", papel: "texto", caixa: [90, 1180, 900, 70], cor: ESCURO, texto: "md.x.linha", tamanho: 44, alinhar: "center" },
  ]),
  fabricar("so-texto", "md.f.so_texto", [
    fundo("#F4F4F5"),
    { nome: "md.p.titulo", tipo: "texto", papel: "texto", caixa: [90, 330, 900, 330], cor: ESCURO, texto: "md.x.titulo", tamanho: 120 },
    { nome: "md.p.linha", tipo: "texto", papel: "texto", caixa: [90, 800, 900, 150], cor: ESCURO, texto: "md.x.linha", tamanho: 52 },
  ]),
  fabricar("foto-inteira", "md.f.foto_inteira", [
    { nome: "md.p.fotografia", tipo: "imagem", papel: "fundo", caixa: [0, 0, 1080, 1350], cor: "#C9C9D1" },
    { nome: "md.p.faixa", tipo: "cor", papel: "preso", caixa: [90, 860, 900, 300], cor: "#FFFFFF" },
    { nome: "md.p.titulo", tipo: "texto", papel: "texto", caixa: [140, 890, 800, 240], cor: ESCURO, texto: "md.x.titulo", tamanho: 84 },
  ]),
];
