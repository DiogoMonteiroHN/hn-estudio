// O que o Davi tem a fazer agora no Montar, numa frase. Sem isto a coluna da IA é uma lista de cartões todos iguais.
import { calados, porConfirmar } from "../camaras/camaras.ts"; // ritmo
import type { Projecto, Sugestao } from "../corte/projecto";

export type Passo = "importar" | "montar" | "responder" | "analisar" | "decidir" | "ver" | "rever"; // rever: ver o que a IA montou

/** Os cortes propostos que ninguém decidiu, sem os que já aparecem como pergunta da IA. */
export function cortesPorDecidir(p: Projecto): Sugestao[] {
  const emPergunta = new Set(p.ia.decisoes.filter((d) => d.area === "corte" && d.estado === "pergunta").flatMap((d) => d.sugestao_ids));
  return p.corte.sugestoes.filter((s) => s.estado === "pendente" && !emPergunta.has(s.id));
}

/** O vídeo já tem montagem: da IA, ou feita à mão. Até lá a coluna da esquerda é um caminho só. */
export const jaMontado = (p: Projecto) => p.linha_do_tempo.editada_a_mao || p.ia.decisoes.some((d) => d.area === "corte");

/** Já se ouviu ou percebeu alguma coisa para este vídeo: o botão grande continua daí, mesmo depois de se fechar o editor. Um vídeo curto nasce
 * ouvido, e os planos já vistos noutra peça juntam-se sozinhos: isso não é ter começado. */
export const aMeio = (p: Projecto): boolean => Boolean(p.ia.percebido) || (!p.origem && p.corte.transcricoes.length > 0);

/** Muda quando muda o que falta pagar: acabou um passo, escolheu-se outro objectivo ou disse-se que são câmaras da mesma aula. */
export const oQueMudaAConta = (p: Projecto): string =>
  JSON.stringify([p.objectivo, p.brutos.map((b) => b.id), p.gravacoes, p.ia.planos.length, p.corte.transcricoes.map((t) => Boolean(t.claude))]);

/** `temIa`: a IA pode-se usar agora (`ia/disponivel.ts`). Sem ela os cortes decidem-se um a um. */
export function aSeguir(p: Projecto, temIa = false): { passo: Passo; titulo: string; texto: string } {
  const ouvidos = new Set(p.corte.transcricoes.map((t) => t.bruto_id));
  const soImagem = calados(p); // as câmaras que não dão o som não se ouvem
  const porOuvir = p.brutos.filter((b) => !ouvidos.has(b.id) && !soImagem.has(b.id)).length;
  const perguntas = p.ia.decisoes.filter((d) => d.area === "corte" && d.estado === "pergunta");
  // Um corte de que a IA faz uma pergunta decide-se ao responder-lhe: não se conta duas vezes.
  const porDecidir = cortesPorDecidir(p).length;
  const montada = p.ia.decisoes.some((d) => d.area === "corte");
  if (p.brutos.length === 0) return { passo: "importar", titulo: "Importa o que filmaste", texto: "Carrega em «Importar brutos», à direita: do cartão ou do disco externo." };
  if (porOuvir > 0 && porConfirmar(p).length > 0) {
    return { passo: "responder", titulo: "Diz se são da mesma aula", texto: "Há vídeos que parecem gravados ao mesmo tempo. Se forem, só se ouve um deles." };
  }
  // Decidir vem antes de ouvir mais: o que falta ouvir pode ser um vídeo que se juntou a meio.
  if (perguntas.length > 0) {
    return {
      passo: "responder",
      titulo: perguntas.length === 1 ? "Responde a 1 pergunta da IA" : `Responde a ${perguntas.length} perguntas da IA`,
      texto: porDecidir > 0 ? `Depois ${porDecidir === 1 ? "falta decidir 1 corte" : `faltam decidir ${porDecidir} cortes`}.` : "O resto já está montado.",
    };
  }
  // Antes de montar há um caminho só: o botão grande. Quem já decidiu os cortes todos à mão não precisa dele.
  if (!jaMontado(p) && (porDecidir > 0 || (porOuvir > 0 && p.corte.sugestoes.every((s) => s.estado === "pendente")) || (temIa && p.corte.sugestoes.length === 0))) {
    return {
      passo: "montar",
      titulo: temIa ? "Deixa a IA montar o vídeo" : "Monta o vídeo",
      texto: `Escolhe a música, se o vídeo levar, e carrega em «${!temIa ? "Fazer o vídeo sem a IA" : aMeio(p) ? "Continuar" : "Fazer o vídeo"}».`,
    };
  }
  if (porDecidir > 0) {
    return {
      passo: "decidir",
      titulo: porDecidir === 1 ? "Decide 1 corte" : `Decide ${porDecidir} cortes`,
      texto: "Vê cada um e carrega em «Aceitar» ou «Agora não».",
    };
  }
  if (porOuvir > 0) {
    return { passo: "analisar", titulo: porOuvir === 1 ? "Há 1 vídeo novo por ouvir" : `Há ${porOuvir} vídeos novos por ouvir`, texto: "Abre «Passo a passo», em baixo, e carrega em «Analisar»." };
  }
  return { passo: montada ? "rever" : "ver", titulo: montada && temIa ? "Vê o que a IA montou" : "Vê o vídeo até ao fim", texto: "Se estiver bem, carrega em «Entregar», no topo." };
}
