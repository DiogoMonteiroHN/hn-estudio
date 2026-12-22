// O que o Davi tem a fazer agora no Montar, numa frase. Sem isto a coluna da IA é uma lista de cartões todos iguais.
import type { Projecto } from "../corte/projecto";

export type Passo = "importar" | "analisar" | "decidir" | "ver";

export function aSeguir(p: Projecto): { passo: Passo; titulo: string; texto: string } {
  const ouvidos = new Set(p.corte.transcricoes.map((t) => t.bruto_id));
  const porOuvir = p.brutos.filter((b) => !ouvidos.has(b.id)).length;
  const porDecidir = p.corte.sugestoes.filter((s) => s.estado === "pendente").length;
  if (p.brutos.length === 0) return { passo: "importar", titulo: "Importa o que filmaste", texto: "Escolhe os vídeos no cartão, ou no disco externo." };
  // Decidir vem antes de ouvir mais: o que falta ouvir pode ser um vídeo que se juntou a meio.
  if (porDecidir > 0) {
    return {
      passo: "decidir",
      titulo: porDecidir === 1 ? "Decide 1 corte" : `Decide ${porDecidir} cortes`,
      texto: "Vê cada um e carrega em «Aceitar» ou «Agora não».",
    };
  }
  if (porOuvir > 0) {
    return { passo: "analisar", titulo: "Deixa a IA propor os cortes", texto: "Escolhe a música, se o vídeo levar, e carrega em «Analisar»." };
  }
  return { passo: "ver", titulo: "Vê o vídeo até ao fim", texto: "Se estiver bem, carrega em «Rever e entregar»." };
}
