// Para que serve o vídeo: propor o objectivo e o que ele obriga a conferir. Só funções puras (as fichas vêm de fora).
import type { Objectivo, PlanoVisto, Projecto } from "../corte/projecto";

export interface Ficha {
  codigo: string;
  nome: string;
  /** Palavras do título que apontam para este objectivo (minúsculas, sem acentos). */
  pistas: string[];
  conferir: string[];
  antes_de_desmontar: string[];
  /** As intenções das versões que se propõem do mesmo material. */
  versoes: { nome: string; como: string }[];
  /** As transições que a IA pode propor; vazio = sempre corte seco. */
  passagens: { quais: string[] };
  /** O que tem de estar dito ou escrito no vídeo. */
  precisa: { nome: string; padrao: string }[];
  /** O logótipo pequeno em baixo liga-se sozinho (ecras/motion/marcaPequena.ts). */
  marca_fixa?: boolean;
  /** Só no fim da montagem (ia/acabarOVideo.ts): a cor igual em todos os planos, o cartão com a marca no fim e o acabamento. */
  cor_igual?: boolean;
  acaba_com_marca?: boolean;
  /** O id de um dos ACABAMENTOS (imagem/acabamento.ts). */
  acabamento?: string;
  /** Quanto se chega à cara, um corte sim e outro não, para disfarçar os cortes a meio da fala; sem ele, não se faz. */
  saltos?: number;
  /** Uma frase curta por ideia. */
  frases?: boolean;
  /** A IA vê o vídeo acabado antes de se dizer que está pronto (ia/verECorrigir.ts). */
  ver_no_fim?: boolean;
}

/** «Promoção do curso de gel» tem pistas de três: ganha o primeiro desta lista. */
const ORDEM = ["promocao", "aviso", "testemunho", "aula", "evento", "humor", "falar", "produto", "tecnica"];

const normal = (t: string) => t.toLocaleLowerCase("pt-PT").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Pistas da técnica que também vêm no nome dos produtos: sozinhas, «Gel Cristal» tanto é o frasco como a aplicação. */
const TAMBEM_SAO_PRODUTOS = ["gel", "verniz", "unhas", "manicure"];

export function proporPeloTitulo(fichas: Ficha[], titulo: string, menos: string[] = []): string | null {
  const t = ` ${normal(titulo).replace(/[^a-z0-9]+/g, " ").trim()} `;
  return ORDEM.find((c) => fichas.find((f) => f.codigo === c)?.pistas.some((x) => !menos.includes(x) && t.includes(` ${x} `))) ?? null;
}

/** Pelo que está nos brutos já vistos: o que ocupa mais tempo. */
export function proporPeloQueSeVe(planos: PlanoVisto[]): string | null {
  const uteis = planos.filter((x) => x.papel && x.papel !== "descartar" && x.papel !== "grafismo");
  const total = uteis.reduce((s, x) => s + x.fim_ms - x.inicio_ms, 0);
  if (total === 0) return null;
  const parte = (...papeis: string[]) => uteis.filter((x) => papeis.includes(x.papel)).reduce((s, x) => s + x.fim_ms - x.inicio_ms, 0) / total;
  if (parte("quadro") >= 0.25) return "aula";
  if (parte("publico", "espaco", "ambiente", "reaccao") >= 0.5) return "evento";
  if (parte("produto") >= 0.5) return "produto";
  if (parte("processo", "resultado") >= 0.5) return "tecnica";
  if (parte("fala") >= 0.6) return "falar";
  return null;
}

/** Ainda ninguém decidiu nada neste vídeo: o objectivo pode mudar sozinho. */
export const porComecar = (p: Projecto) =>
  !p.linha_do_tempo.editada_a_mao && !p.ia.decisoes.some((d) => d.area === "corte") && !p.corte.sugestoes.some((s) => s.estado !== "pendente");

/**
 * O objectivo a pôr no projecto, ou `null` se fica como está. O que o Davi escolheu nunca muda. Depois vale o que a IA percebeu (viu tudo, ouviu
 * e leu o que se vai publicar), a não ser que tenha dúvidas e o título o diga. Sem ela, o título vale mais do que as imagens, a não ser que só
 * diga «gel» e nas imagens haja sobretudo frascos.
 */
export function objectivoProposto(fichas: Ficha[], p: Projecto): Objectivo | null {
  if (p.objectivo.por === "davi" || !porComecar(p)) return null;
  const pelasImagens = proporPeloQueSeVe(p.ia.planos);
  const semIa = proporPeloTitulo(fichas, p.peca.titulo, pelasImagens === "produto" ? TAMBEM_SAO_PRODUTOS : []) ?? pelasImagens;
  const x = p.ia.percebido;
  const codigo = x && fichas.some((f) => f.codigo === x.objectivo) && !(semIa && (x.certeza === "baixa" || x.objectivo === "outro")) ? x.objectivo : semIa;
  return codigo && codigo !== p.objectivo.codigo ? { codigo, texto: "", por: "ia" } : null;
}

/** Só depois de vistos os brutos se fica a saber se este vídeo é de um produto: o que isso custa a mais diz-se antes. */
export const podeSerDeProduto = (fichas: Ficha[], p: Projecto): boolean =>
  p.objectivo.por !== "davi" && porComecar(p) && proporPeloTitulo(fichas, p.peca.titulo, TAMBEM_SAO_PRODUTOS) === null;

const clips = (p: Projecto) => p.linha_do_tempo.faixas.filter((f) => f.tipo === "video").flatMap((f) => f.clips);

/** O que o objectivo obriga a dizer e não se ouve nem se lê no vídeo montado. Procura palavras: pode falhar, por isso só avisa. */
export function faltaDizer(p: Projecto, ficha: Pick<Ficha, "precisa">): string[] {
  const v = clips(p);
  if (ficha.precisa.length === 0 || v.length === 0) return [];
  const dito = p.corte.transcricoes.flatMap((t) =>
    t.palavras.filter((w) => v.some((c) => c.bruto_id === t.bruto_id && w.inicio_ms >= c.entrada_ms - 60 && w.fim_ms <= c.saida_ms + 60)).map((w) => w.texto),
  );
  const escrito = [p.motion?.abertura, p.motion?.nome, p.motion?.fecho].flatMap((m) => (m?.ligado ? [m.texto, m.texto_2] : []));
  const tudo = normal([...dito, ...escrito].join(" "));
  return ficha.precisa.filter((x) => !new RegExp(x.padrao).test(tudo)).map((x) => x.nome);
}

/** Os capítulos no vídeo montado. O primeiro começa sempre no zero (o YouTube obriga); os de trechos que saíram não aparecem. */
export const capitulosNoVideo = (p: Projecto): { aos_ms: number; titulo: string }[] => ondeFicamOsCapitulos(p).map(({ aos_ms, titulo }) => ({ aos_ms, titulo }));

/** O mesmo, com o lugar de cada um em `ia.capitulos` (para os mudar, ecras/aula). */
export function ondeFicamOsCapitulos(p: Projecto): { indice: number; aos_ms: number; titulo: string }[] {
  const v = clips(p);
  const r = (p.ia.capitulos ?? []).flatMap((x, indice) => {
    const c = v.find((c) => c.bruto_id === x.bruto_id && x.inicio_ms < c.saida_ms && x.inicio_ms >= c.entrada_ms - 1500);
    return c ? [{ indice, aos_ms: Math.round(c.posicao_ms + Math.max(0, x.inicio_ms - c.entrada_ms) / c.velocidade), titulo: x.titulo }] : [];
  });
  r.sort((a, b) => a.aos_ms - b.aos_ms);
  return r.map((x, i) => (i === 0 ? { ...x, aos_ms: 0 } : x));
}
