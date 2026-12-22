// O que o Davi tem a fazer agora no Montar, numa frase. Sem isto a coluna da IA é uma lista de cartões todos iguais.
import { calados } from "../camaras/camaras.ts"; // ritmo
import type { Projecto, Sugestao } from "../corte/projecto";
import { porVerNoProjecto } from "../ia/planos.ts"; // olhos

export type Passo = "importar" | "analisar" | "decidir" | "ver" | "rever"; // rever: ver o que a IA montou

/** Os cortes propostos que ninguém decidiu, sem os que já aparecem como pergunta da IA. */
export function cortesPorDecidir(p: Projecto): Sugestao[] {
  const emPergunta = new Set(p.ia.decisoes.filter((d) => d.area === "corte" && d.estado === "pergunta").flatMap((d) => d.sugestao_ids));
  return p.corte.sugestoes.filter((s) => s.estado === "pendente" && !emPergunta.has(s.id));
}

/** `temIa`: a IA pode-se usar agora (`ia/disponivel.ts`). Sem ela os cortes decidem-se um a um. */
export function aSeguir(p: Projecto, temIa = false): { passo: Passo; titulo: string; texto: string } {
  const ouvidos = new Set(p.corte.transcricoes.map((t) => t.bruto_id));
  const soImagem = calados(p); // as câmaras que não dão o som não se ouvem
  const porOuvir = p.brutos.filter((b) => !ouvidos.has(b.id) && !soImagem.has(b.id)).length;
  const perguntas = p.ia.decisoes.filter((d) => d.area === "corte" && d.estado === "pergunta");
  // Um corte de que a IA faz uma pergunta decide-se ao responder-lhe: não se conta duas vezes.
  const porDecidir = cortesPorDecidir(p).length;
  const montada = p.ia.decisoes.some((d) => d.area === "corte");
  // Quem já decidiu os cortes todos à mão, ou trocou planos, não precisa que a IA monte.
  const podeMontar = temIa && !montada && p.ia.planos.length > 0 && porOuvir === 0 && !p.linha_do_tempo.editada_a_mao
    && (porDecidir > 0 || p.corte.sugestoes.length === 0);
  // Os nomes dos botões que estão mesmo no ecrã (EscolhasDaIa): mudam enquanto houver vídeos que a IA não viu.
  const comoMontar = porVerNoProjecto(p) > 0 ? "Carrega em «Ver com a IA primeiro»; depois ela monta." : "Carrega em «Montar com a IA».";
  if (p.brutos.length === 0) return { passo: "importar", titulo: "Importa o que filmaste", texto: "Carrega em «Importar brutos», à direita: do cartão ou do disco externo." };
  // Decidir vem antes de ouvir mais: o que falta ouvir pode ser um vídeo que se juntou a meio.
  if (perguntas.length > 0) {
    return {
      passo: "decidir",
      titulo: perguntas.length === 1 ? "Responde a 1 pergunta da IA" : `Responde a ${perguntas.length} perguntas da IA`,
      texto: porDecidir > 0 ? `Depois ${porDecidir === 1 ? "falta decidir 1 corte" : `faltam decidir ${porDecidir} cortes`}.` : "O resto já está montado.",
    };
  }
  if (podeMontar) return { passo: "decidir", titulo: "Deixa a IA montar o vídeo", texto: `${comoMontar} Podes desfazer cada escolha.` };
  if (porDecidir > 0) {
    return {
      passo: "decidir",
      titulo: porDecidir === 1 ? "Decide 1 corte" : `Decide ${porDecidir} cortes`,
      texto: temIa && !montada && !p.linha_do_tempo.editada_a_mao
        ? `Um a um, ou deixa a IA decidir. ${comoMontar}`
        : "Vê cada um e carrega em «Aceitar» ou «Agora não».",
    };
  }
  if (porOuvir > 0) {
    return { passo: "analisar", titulo: "Deixa a IA propor os cortes", texto: "Escolhe a música, se o vídeo levar, e carrega em «Analisar»." };
  }
  return { passo: montada ? "rever" : "ver", titulo: montada && temIa ? "Vê o que a IA montou" : "Vê o vídeo até ao fim", texto: "Se estiver bem, carrega em «Rever e entregar»." };
}
