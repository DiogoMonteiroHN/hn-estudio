// O que o Davi tem a fazer agora no Montar, numa frase. Sem isto a coluna da IA é uma lista de cartões todos iguais.
import type { Projecto, Sugestao } from "../corte/projecto";

export type Passo = "importar" | "analisar" | "decidir" | "ver";

/** Os cortes propostos que ninguém decidiu, sem os que já aparecem como pergunta da IA. */
export function cortesPorDecidir(p: Projecto): Sugestao[] {
  const emPergunta = new Set(p.ia.decisoes.filter((d) => d.estado === "pergunta").flatMap((d) => d.sugestao_ids));
  return p.corte.sugestoes.filter((s) => s.estado === "pendente" && !emPergunta.has(s.id));
}

export function aSeguir(p: Projecto): { passo: Passo; titulo: string; texto: string } {
  const ouvidos = new Set(p.corte.transcricoes.map((t) => t.bruto_id));
  const porOuvir = p.brutos.filter((b) => !ouvidos.has(b.id)).length;
  const perguntas = p.ia.decisoes.filter((d) => d.estado === "pergunta");
  // Um corte de que a IA faz uma pergunta decide-se ao responder-lhe: não se conta duas vezes.
  const porDecidir = cortesPorDecidir(p).length;
  if (p.brutos.length === 0) return { passo: "importar", titulo: "Importa o que filmaste", texto: "Escolhe os vídeos no cartão, ou no disco externo." };
  // Decidir vem antes de ouvir mais: o que falta ouvir pode ser um vídeo que se juntou a meio.
  if (perguntas.length > 0) {
    return {
      passo: "decidir",
      titulo: perguntas.length === 1 ? "Responde a 1 pergunta da IA" : `Responde a ${perguntas.length} perguntas da IA`,
      texto: porDecidir > 0 ? `Depois ${porDecidir === 1 ? "falta decidir 1 corte" : `faltam decidir ${porDecidir} cortes`}.` : "O resto já está montado.",
    };
  }
  if (porDecidir > 0) {
    return {
      passo: "decidir",
      titulo: porDecidir === 1 ? "Decide 1 corte" : `Decide ${porDecidir} cortes`,
      texto: "Um a um, em baixo, ou deixa a IA montar por ti.",
    };
  }
  if (porOuvir > 0) {
    return { passo: "analisar", titulo: "Deixa a IA propor os cortes", texto: "Escolhe a música, se o vídeo levar, e carrega em «Analisar»." };
  }
  return { passo: "ver", titulo: "Vê o vídeo até ao fim", texto: "Se estiver bem, carrega em «Rever e entregar»." };
}
