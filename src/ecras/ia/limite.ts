// O limite da IA por dia, que é de todos. Gasto, o Hub recusa cada pedido até ao dia seguinte.

/** O que o Hub responde. ⚠️ A mesma frase em `src-tauri/src/ia/ligacao.rs`. */
const RECUSA = "já se gastou o limite da IA";

/** Falhou por se ter gastado o limite do dia? No ecrã, só aqui se reconhece. */
export const acabouODia = (e: unknown): boolean => String(e).includes(RECUSA);

/** O que se diz ao parar por isso. `a`: o que ficou a meio. */
export const pareiNoLimite = (a: string): string => `Hoje ${RECUSA}, que é de todos: parei a ${a}. O que está feito fica feito, e amanhã continuas daí.`;

/** O dia de hoje; o do limite é o de Lisboa, como o destes computadores. */
export const diaDeHoje = (): string => new Date().toDateString();

/** O que se diz num vídeo que parou a meio: porquê, e o que fazer. O editor fica aberto de um dia para o outro: no seguinte, `erro` mandava
 * esperar mais um. */
export function porTerParado(erro: string, dia: string): [string, string] {
  if (!acabouODia(erro)) return [erro, "O que já está feito fica feito, e não se paga outra vez."];
  return dia === diaDeHoje() ? [erro, "Amanhã carrega em «Continuar»."] : ["Parou por se ter gastado o limite da IA de um dia.", "Já há outra vez: carrega em «Continuar» e segue daí."];
}
