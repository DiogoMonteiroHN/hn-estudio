// Ouvir, ver e montar uma peça de seguida: o mesmo caminho no lote (Hoje) e no botão «Montar com a IA» (Montar).
// Cada passo guarda o que fez: carregar outra vez continua do que falta, sem pagar duas vezes.
import { edicaoDe } from "../corte/edicaoDoProjecto";
import { ouvirOQueFalta } from "../corte/PrimeiroCorte";
import { alterarProjecto, esperarGravacao, projectoAbrir, type Projecto } from "../corte/projecto";
import { estabilizarTodos } from "../imagem/estabilizarPlanos";
import { calados, porConfirmar } from "../camaras/camaras";
import { procurarAula } from "../camaras/procura";
import { iaEstado } from "./api";
import { montarProjecto } from "./EscolhasDaIa";
import { FICHAS } from "./fichas";
import { PARADO } from "./fila";
import { objectivoProposto } from "./objectivos";
import { dolares } from "./planos";
import { verTudo } from "./VerBrutos";

export type PassoDaMontagem = "a_ouvir" | "a_ver" | "a_montar";

export interface AndamentoDaMontagem {
  passo: (p: PassoDaMontagem) => void;
  /** O que já se gastou nesta vez, em dólares. */
  custou: (dolares: number) => void;
  parou: () => boolean;
  /** O projecto como está no disco, antes de se começar; pode recusar, com um erro. */
  aberto?: (p: Projecto) => void;
}

/** Ficou por ouvir ou por ver parte do material: quem pediu decide se tenta outra vez ou se monta sem isso. */
export class FicouPorFazer extends Error {}

/** `dito`: o custo de ver e montar que a pessoa aceitou. `tudo`: em vez de montar sem o que falhou, pára e diz. */
export async function montarPeca(caminho: string, dito: number, comIa: boolean, a: AndamentoDaMontagem, tudo = false): Promise<{ notas: string[]; custou: number }> {
  const seParou = () => {
    if (a.parou()) throw new Error(PARADO);
  };
  const notas: string[] = [];
  let custou = 0;
  await esperarGravacao(caminho);
  let p = await projectoAbrir(caminho);
  a.aberto?.(p);
  const { id } = p;
  /** Como está agora: no ecrã que o tenha aberto, ou no disco. */
  const deAgora = async () => {
    const x = await alterarProjecto(caminho, id, (y) => y);
    if (!x) throw new Error("o ficheiro já é de outra peça");
    return x;
  };
  const { mudarCorte } = edicaoDe(caminho, id);
  /** O objectivo, se ainda ninguém o escolheu: pelo título ou, depois de vistos os brutos, pelo que lá está. */
  const propor = async () => {
    const o = objectivoProposto(FICHAS, p);
    if (o) p = (await alterarProjecto(caminho, id, (x) => ({ ...x, objectivo: o }))) ?? p;
  };
  await propor();

  // Uma aula com várias câmaras: sem resposta, ouvia-se e pagava-se a mesma aula mais do que uma vez.
  await procurarAula(p, caminho);
  p = await deAgora();
  if (porConfirmar(p).length > 0) throw new Error("abre a peça e responde se os vídeos são da mesma aula");
  const soImagem = calados(p);
  if (p.brutos.some((b) => !soImagem.has(b.id) && !p.corte.transcricoes.some((t) => t.bruto_id === b.id))) {
    a.passo("a_ouvir");
    const erros = await ouvirOQueFalta(p, mudarCorte);
    p = await deAgora();
    if (p.corte.transcricoes.length === 0) throw new Error(erros[0]?.[1] ?? "não se ouviu nenhum vídeo");
    if (tudo && erros.length > 0) throw new FicouPorFazer(erros.map(([nome, e]) => `${nome}: ${e}`).join(" "));
    notas.push(...erros.map(([nome, e]) => `${nome} ficou de fora: ${e}`));
  }
  seParou();
  if (comIa) {
    a.passo("a_ver");
    const v = await verTudo(p, caminho, dito);
    if (v.custou) a.custou((custou += v.custou));
    if (v.confirmar !== null) {
      if (tudo) throw new FicouPorFazer(`Há mais para ver do que parecia: custa cerca de ${dolares(v.confirmar)}.`);
      throw new Error(`custava mais do que o previsto (${dolares(v.confirmar)}): abre a peça e confirma`);
    }
    p = await deAgora();
    if (tudo && !a.parou() && v.avisos.length > 0 && (await iaEstado(p)).some((e) => e.por_ver > 0)) throw new FicouPorFazer(v.avisos.join(" "));
    notas.push(...v.avisos);
    await propor();
  }
  seParou();
  a.passo("a_montar");
  const m = await montarProjecto(p, mudarCorte, comIa);
  p = await deAgora();
  custou += m.custou;
  // Filmado à mão: tira-se o tremor aos planos que ficaram. Se não der, a montagem fica feita na mesma.
  const firmes = a.parou() ? 0 : await estabilizarTodos(p, caminho, "ia", a.parou).catch(() => 0);
  if (firmes > 0) notas.push(firmes === 1 ? "Estabilizei 1 plano que tremia" : `Estabilizei ${firmes} planos que tremiam`);
  const perguntas = p.ia.decisoes.filter((d) => d.estado === "pergunta").length;
  if (perguntas > 0) notas.unshift(perguntas === 1 ? "Tem 1 pergunta para ti" : `Tem ${perguntas} perguntas para ti`);
  return { notas: [...notas, ...m.avisos], custou };
}
