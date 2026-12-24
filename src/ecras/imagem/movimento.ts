// Imagem · O movimento de câmara de um plano: os que há, com que valores nascem, e o que se propõe a cada um. Só funções
// puras; até onde se pode aproximar e as contas de cada fotograma são de `imagem/realizar.rs`.
import type { Clip, ImagemDoClip, Movimento, Projecto } from "../corte/projecto";
import { proporAssunto, vistoEm } from "./assunto.ts";
import { estaFixa, imagemDoClip, temMovimento } from "./doClip.ts";
import { parteVista } from "./medidas.ts";
import { seguirDe } from "./valoresDaLuz.ts";

export type TipoDeMovimento = "aproximar" | "golpe" | "recuar" | "acompanhar";
export const MOVIMENTOS: { id: TipoDeMovimento; nome: string; frase: string; quanto: number }[] = [
  { id: "aproximar", nome: "Aproximar", frase: "Chega perto devagar", quanto: 1.12 },
  { id: "golpe", nome: "Aproximar de repente", frase: "Marca a palavra onde está o cursor", quanto: 1.18 },
  { id: "recuar", nome: "Recuar", frase: "Começa perto e mostra tudo", quanto: 1.18 },
  { id: "acompanhar", nome: "Acompanhar", frase: "A câmara vai atrás do assunto", quanto: 1.25 },
];
/** O enquadramento igual não se escolhe plano a plano: nasce na montagem (`ia/enquadrar.rs`), e aqui só se tira ou se troca. */
export const FIXAR = { id: "fixar", nome: "Igual aos outros", frase: "A unha no mesmo sítio dos outros passos" };
/** O recorte com que um vídeo de publicidade abre (`imagem/textura.rs`): também só nasce na montagem. */
export const ABRIR = { id: "abrir", nome: "Muito de perto", frase: "Abre na textura e recua devagar" };
/** O mesmo que `FIXAR`, posto por outra razão: um plano sim e outro não, nos cortes a meio da fala (`ia/saltos.rs`). */
const CHEGADO = { id: "fixar", nome: "Um pouco mais perto", frase: "Disfarça o corte a meio da fala" };
/** Como se diz um movimento que só a montagem põe; `null` se é dos que se escolhem. */
export const daMontagem = (m: Movimento | null) => (m?.tipo === "fixar" && m.por === "montagem" ? CHEGADO : ([FIXAR, ABRIR].find((x) => x.id === m?.tipo) ?? null));
export const nomeDoMovimento = (tipo: string) => [...MOVIMENTOS, FIXAR, ABRIR].find((x) => x.id === tipo)?.nome ?? tipo;

/** Espelho de `Limite` em `imagem/realizar.rs`. */
export interface Limite {
  maximo: number;
  porque: "bruto" | "assunto" | "gosto";
  folga: number;
}
/** Menos do que isto não se nota (`MINIMO` em `realizar.rs`). */
export const daParaMexer = (l: Limite) => l.maximo >= 1.05;

const vezes = (v: number) => `${v.toFixed(2).replace(/0$/, "").replace(".", ",")}×`;
/** Até onde se pode ir neste plano, e porquê, dito ao Davi. */
export function fraseDoLimite(l: Limite): string {
  if (!daParaMexer(l)) {
    return l.porque === "assunto" ? "Aqui a câmara fica parada: qualquer aproximação cortava o que se tem de ver." : "Aqui a câmara fica parada: o vídeo filmado não tem píxeis para aproximar sem ficar mole.";
  }
  if (l.porque === "bruto") return `Dá para aproximar até ${vezes(l.maximo)}: mais do que isso, a imagem ficava mole.`;
  if (l.porque === "assunto") return `Dá para aproximar até ${vezes(l.maximo)}: mais do que isso, cortava o que se tem de ver.`;
  return `Dá para aproximar até ${vezes(l.maximo)}, sem perder nitidez.`;
}

const duracao = (c: Clip) => (c.saida_ms - c.entrada_ms) / c.velocidade;

/** O início da palavra dita mais perto deste instante do clip, até meio segundo; sem nenhuma, o próprio instante. `clip`: o do som. */
export function naPalavra(p: Projecto, clip: Clip, t: number): number {
  const ditas = (p.corte.transcricoes.find((x) => x.bruto_id === clip.bruto_id)?.palavras ?? [])
    .filter((w) => w.inicio_ms >= clip.entrada_ms && w.inicio_ms < clip.saida_ms)
    .map((w) => (w.inicio_ms - clip.entrada_ms) / clip.velocidade);
  const perto = ditas.sort((a, b) => Math.abs(a - t) - Math.abs(b - t))[0];
  return Math.round(perto !== undefined && Math.abs(perto - t) <= 500 ? perto : t);
}

/** O que fica no sítio: o centro do que a IA viu; sem isso, o que se está a seguir; sem nada, o meio do que se vê. */
function focoDe(p: Projecto, clip: Clip, i: ImagemDoClip | null): [number, number] {
  const f = proporAssunto(p, clip).onde?.caixa;
  if (f) return [f[0] + f[2] / 2, f[1] + f[3] / 2];
  const v = seguirDe(i, clip)?.pontos;
  const meio = v?.[Math.floor(v.length / 2)];
  return meio ? [meio[1], meio[2]] : parteVista(p, clip, i).meio;
}

/** Um movimento novo. `t`: quando dá o golpe (`naPalavra`). O `clip` é o plano como se vê. */
export function novoMovimento(p: Projecto, clip: Clip, tipo: TipoDeMovimento, l: Limite, t = 0): Movimento {
  const dura = Math.round(duracao(clip));
  const inicio = tipo === "golpe" ? Math.max(0, Math.min(Math.round(t), dura - 400)) : 0;
  const fim = { aproximar: dura, golpe: inicio + 350, recuar: Math.min(dura, 2600), acompanhar: Math.min(dura, 1000) }[tipo];
  return {
    tipo, inicio_ms: inicio, fim_ms: fim, quanto: Math.min(MOVIMENTOS.find((x) => x.id === tipo)!.quanto, l.maximo), foco: focoDe(p, clip, imagemDoClip(p, clip.id)),
    curva: null, desfoque: true, porque: "", por: "davi",
  };
}

export interface PropostaDeMovimento {
  movimento: Movimento | null;
  porque: string;
}

/**
 * O que se propõe a este plano enquanto a IA não tiver decidido: pouco movimento, e só com uma razão. `anterior`: o plano
 * antes deste, para não se mexerem dois seguidos.
 */
export function proporMovimento(p: Projecto, clip: Clip, anterior: Clip | null, l: Limite): PropostaDeMovimento {
  const parado = (porque: string) => ({ movimento: null, porque });
  if (!daParaMexer(l)) return parado(fraseDoLimite(l));
  if (duracao(clip) < 1500) return parado("Plano curto: parado lê-se melhor.");
  const antes = anterior && imagemDoClip(p, anterior.id);
  if (antes && temMovimento(antes) && !estaFixa(antes)) return parado("O plano antes já se mexe: este descansa.");
  if (imagemDoClip(p, clip.id)?.camadas.some((c) => c.ligada && c.tipo === "zoom")) return parado("Este plano já tem o zoom na batida.");
  const papel = vistoEm(p, clip)?.papel ?? "";
  const com = (tipo: TipoDeMovimento, porque: string) => ({ movimento: { ...novoMovimento(p, clip, tipo, l), porque, por: "ia" }, porque });
  // Numa aula só se mexe para mostrar o que está a ser explicado.
  const aula = p.objectivo?.codigo === "aula";
  if (papel === "quadro" || papel === "demonstracao") return com("aproximar", "Chega perto do que está a ser explicado.");
  if (aula) return parado("Numa aula, a câmara só se mexe para mostrar o que se explica.");
  if (papel === "resultado") return com("recuar", "Começa no pormenor e mostra o resultado inteiro.");
  if (papel === "processo") return com("aproximar", "Leva os olhos para o gesto.");
  if (papel === "produto") return com("aproximar", "Leva os olhos para o produto.");
  if (papel === "fala") return parado("Há uma pessoa a falar: parado dá mais confiança.");
  return parado("Nada neste plano pede movimento.");
}

/** Com este movimento, ou com a câmara parada. */
export const comMovimento = (m: Movimento | null) => ({ parada: _, ...i }: ImagemDoClip): ImagemDoClip => ({ ...i, movimento: m });
/** Parada porque alguém o quis: fica assim nas montagens seguintes. */
export const comCamaraParada = (i: ImagemDoClip): ImagemDoClip => ({ ...i, movimento: null, parada: true });
