// Camadas · Os ambientes e o que se guarda no projecto. Só funções puras (testes/camadas.test.ts).
import type { Camada, ImagemDoClip, LuzDaCamada, Separacao } from "../corte/projecto";

const serve = (l: LuzDaCamada) => l.ligada && (l.forca !== 0 || l.temperatura !== 0 || l.tinta !== 0);

/** O plano está separado e a separação serve (o mesmo que `Separacao::serve` em `projecto/imagem.rs`). */
export const separado = (s: Separacao | null | undefined): s is Separacao => Boolean(s && s.ligada && (s.qualidade === "boa" || s.qualidade === "fraca") && s.ate_ms > s.de_ms);

/** As camadas contam: têm luz ou desfoque, ou há um efeito que só se vê numa delas (`camadas_separadas` em `projecto/imagem.rs`). */
export function temCamadas(i: ImagemDoClip | null): boolean {
  const s = i?.separacao;
  return separado(s) && (s.desfocar > 0 || (s.forca > 0 && s.luzes.some(serve)) || i!.camadas.some((c) => c.ligada && c.mascara));
}

/** Como se chama cada camada, conforme o que se separou. */
export function nomes(s: Separacao | null | undefined): Record<LuzDaCamada["camada"], string> & { atras: string; titulo: string } {
  return s?.tipo === "mesa"
    ? { pessoa: "Mãos e objectos", fundo: "Mesa", frente: "À frente", atras: "Por trás das mãos", titulo: "Mãos e mesa" }
    : { pessoa: "Pessoa", fundo: "Fundo", frente: "À frente", atras: "Por trás da pessoa", titulo: "Pessoa e fundo" };
}

export const LUZ_NEUTRA: LuzDaCamada = {
  id: "", camada: "pessoa", tipo: "principal", ligada: true, forca: 0, temperatura: 0, tinta: 0, cor: "", tamanho: 0, suavidade: 70, x: 0, y: 0, angulo: 215, relevo: 0,
};
const luz = (id: string, l: Partial<LuzDaCamada>): LuzDaCamada => ({ ...LUZ_NEUTRA, ...l, id });

export type CodigoDoAmbiente = "suave" | "estudio" | "marca";
export interface Ambiente {
  codigo: CodigoDoAmbiente;
  nome: string;
  frase: string;
  desfocar: number;
  luzes: LuzDaCamada[];
}

/** Nenhum mexe no tom da pessoa: as luzes dela não têm cor. Só o fundo a leva. */
export const AMBIENTES: Ambiente[] = [
  {
    codigo: "suave", nome: "Suave", frase: "Mais luz na pessoa, fundo calmo", desfocar: 35,
    luzes: [
      luz("pessoa", { forca: 28, relevo: 45 }),
      luz("contraluz", { tipo: "contraluz", forca: 20, angulo: 315 }),
      luz("fundo", { camada: "fundo", forca: -22 }),
    ],
  },
  {
    codigo: "estudio", nome: "Estúdio", frase: "Fundo escuro e contorno marcado", desfocar: 55,
    luzes: [
      luz("pessoa", { forca: 34, relevo: 75 }),
      luz("contraluz", { tipo: "contraluz", forca: 55, angulo: 320 }),
      luz("fundo", { camada: "fundo", forca: -52 }),
    ],
  },
  {
    codigo: "marca", nome: "Cor da marca", frase: "Rosa Hit Nails só no fundo", desfocar: 45,
    luzes: [
      luz("pessoa", { forca: 26, relevo: 45 }),
      luz("contraluz", { tipo: "contraluz", forca: 35, angulo: 320 }),
      luz("fundo", { camada: "fundo", forca: -30 }),
      luz("cor", { camada: "fundo", tipo: "cor", cor: "#E60F7D", forca: 55, tamanho: 130, suavidade: 90, x: -38, y: -8 }),
    ],
  },
];

/** Que ambiente propor, pelo objectivo do vídeo, e porquê. */
export function propor(objectivo: string | undefined): { codigo: CodigoDoAmbiente; porque: string } {
  switch (objectivo) {
    case "evento":
    case "promocao":
    case "aviso":
      return { codigo: "marca", porque: "Aqui a marca conta: a cor dela fica só no fundo." };
    case "aula":
    case "produto":
      return { codigo: "suave", porque: "Aqui o que se mostra tem de se ver bem: pouca sombra e o fundo ainda se percebe." };
    default:
      return { codigo: "suave", porque: "Dá mais luz à pessoa e acalma o fundo, sem mudar cores." };
  }
}

export function comAmbiente(s: Separacao, codigo: CodigoDoAmbiente, por: string): Separacao {
  const a = AMBIENTES.find((x) => x.codigo === codigo)!;
  // Nas mãos, metade da luz e sem contorno: o que lá está é pele, verniz e produto.
  const luzes = s.tipo === "mesa" ? a.luzes.filter((l) => l.tipo !== "contraluz").map((l) => (l.camada === "pessoa" ? { ...l, forca: Math.round(l.forca / 2), relevo: 0 } : { ...l })) : a.luzes.map((l) => ({ ...l }));
  // Quem está à frente fica um pouco mais escuro do que quem fala.
  if (s.frente) luzes.push(luz("frente", { camada: "frente", forca: codigo === "estudio" ? -45 : -25 }));
  return { ...s, ambiente: codigo, forca: s.forca || 80, desfocar: a.desfocar, luzes, por };
}

/** Uma luz mudada à mão: o ambiente deixa de ter nome. */
export const comLuzDaCamada = (s: Separacao, id: string, muda: Partial<LuzDaCamada>): Separacao => ({
  ...s, ambiente: "", por: "davi", luzes: s.luzes.map((l) => (l.id === id ? { ...l, ...muda } : l)),
});

// ── O texto por trás ──

const eTitulo = (c: Camada) => c.tipo === "titulo" && c.mascara?.camada === "fundo" && !c.mascara.inverter;
export const tituloPorTras = (i: ImagemDoClip): Camada | null => i.camadas.find((c) => eTitulo(c) && c.ligada) ?? null;
/** Escreve, muda ou (sem texto) tira o título que passa por trás. `novo` só se usa se ainda não houver nenhum. */
export function comTituloPorTras(i: ImagemDoClip, texto: string, novo: () => Camada): ImagemDoClip {
  const ha = tituloPorTras(i);
  if (!texto.trim()) return { ...i, camadas: i.camadas.filter((c) => c !== ha) };
  // Por baixo dos outros efeitos.
  if (!ha) return { ...i, camadas: [{ ...novo(), texto }, ...i.camadas] };
  return { ...i, camadas: i.camadas.map((c) => (c === ha ? { ...c, texto } : c)) };
}

/** O plano mostra bocados do bruto que não se analisaram (aparou-se para fora): aí as camadas apagam-se. */
export const cresceu = (s: Separacao, clip: { entrada_ms: number; saida_ms: number }): boolean => clip.entrada_ms < s.de_ms - 100 || clip.saida_ms > s.ate_ms + 100;
