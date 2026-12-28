// Ouvir, ver e montar uma peça de seguida: o mesmo caminho no lote (Hoje) e no botão «Fazer o vídeo» (Montar).
// Cada passo guarda o que fez: carregar outra vez continua do que falta, sem pagar duas vezes.
import { comCorDosVizinhos, semConversao } from "../corte/corDosVizinhos";
import { edicaoDe } from "../corte/edicaoDoProjecto";
import { ouvirOQueFalta } from "../corte/PrimeiroCorte";
import { alterarProjecto, esperarGravacao, projectoAbrir, type Bruto, type Projecto } from "../corte/projecto";
import { calados, porConfirmar } from "../camaras/camaras";
import { jaMontado } from "../montar/aSeguir";
import { semRemedio } from "../montar/faltas";
import { procurarSozinho } from "../montar/ligados";
import { procurarAula } from "../camaras/procura";
import { iaEstado, iaPerceber } from "./api";
import { acabarOVideo } from "./acabarOVideo";
import { montarProjecto } from "./EscolhasDaIa";
import { comPercebido } from "./doObjectivo";
import { FICHAS, fichaDe } from "./fichas";
import { PARADO } from "./fila";
import { acabouODia, pareiNoLimite } from "./limite";
import { objectivoProposto } from "./objectivos";
import { dolares } from "./planos";
import { prepararMontagem } from "./prepararMontagem";
import { verTudo } from "./VerBrutos";
import { juizo, type Juizo } from "./visto";

export type PassoDaMontagem = "a_ouvir" | "a_ver" | "a_montar" | "a_acabar";

export interface AndamentoDaMontagem {
  passo: (p: PassoDaMontagem) => void;
  /** O que já se gastou nesta vez, em dólares. */
  custou: (dolares: number) => void;
  parou: () => boolean;
  /** O que se está a fazer dentro do passo, quando não há outro aviso. */
  dizer?: (texto: string) => void;
  /** O projecto como está, antes de se começar; pode recusar, com um erro. */
  aberto?: (p: Projecto) => void;
}

const lista = (v: string[]) => v.join(", ").replace(/, ([^,]*)$/, " e $1");

/** Ficou por ouvir ou por ver parte do material: quem pediu decide se tenta outra vez ou se monta sem isso. */
export class FicouPorFazer extends Error {}

/** Se um passo falhar: «para» e diz; «fila» monta sem isso, com uma nota; «segue» também, porque alguém o pediu. O limite do dia pára também a
 * fila: o vídeo saía sem a IA, com a primeira montagem já gasta, e no dia seguinte não continuava. */
export type SeFalhar = "para" | "fila" | "segue";

/** `dito`: o custo de ver e montar que a pessoa aceitou. `rever`: ver outra vez o que se viu antes das regras de agora, com esse custo já em `dito`.
 * `notas` é o que se tem de saber; `feito`, o que se acrescentou à montagem; `visto`, o que a IA disse do vídeo acabado. */
export async function montarPeca(caminho: string, dito: number, comIa: boolean, a: AndamentoDaMontagem, seFalhar: SeFalhar, rever = false): Promise<{ notas: string[]; feito: string[]; custou: number; visto: Juizo | null }> {
  const seParou = () => {
    if (a.parou()) throw new Error(PARADO);
  };
  const seAcabouODia = (falhas: unknown[], aFazer: string) => {
    if (seFalhar === "segue" || !falhas.some(acabouODia)) return;
    // Sem nada ouvido não há o que montar: não se propõe montar sem o que falta.
    throw p.corte.transcricoes.length > 0 ? new FicouPorFazer(pareiNoLimite(aFazer)) : new Error(pareiNoLimite(aFazer));
  };
  const notas: string[] = [];
  let custou = 0;
  await esperarGravacao(caminho);
  const { id } = await projectoAbrir(caminho);
  /** Como está agora: no ecrã que o tenha aberto, ou no disco. */
  const deAgora = async () => {
    const x = await alterarProjecto(caminho, id, (y) => y);
    if (!x) throw new Error("o ficheiro já é de outra peça");
    return x;
  };
  // O ecrã grava 1,5 s depois da última mudança: quem carrega no botão mal acaba a importação ainda não tem os brutos no disco.
  let p = await deAgora();
  a.aberto?.(p);
  const { mudarCorte } = edicaoDe(caminho, id);
  /** O objectivo, se ainda ninguém o escolheu: pelo título, pelo que a IA percebeu ou pelo que se viu nos brutos. */
  const propor = async () => {
    const o = objectivoProposto(FICHAS, p);
    if (o) p = (await alterarProjecto(caminho, id, (x) => ({ ...x, objectivo: o }))) ?? p;
  };
  await propor();

  // Antes de se pagar: com um ficheiro de cor por saber, a IA no fim não via o vídeo nem ele se exportava.
  const cor = comCorDosVizinhos(p);
  if (cor.quais.length > 0) p = (await alterarProjecto(caminho, id, (x) => comCorDosVizinhos(x).projecto)) ?? p;
  // Até haver montagem diz-se sempre: decidiu-se numa vez que parou a meio, e ninguém o chegou a ler.
  const semCerteza = jaMontado(p) ? cor.quais : p.brutos.filter((b) => b.media.cor.fonte === "vizinhos").map((b) => b.nome);
  if (semCerteza.length > 0) {
    notas.push(`Não se vê se ${lista(semCerteza)} ${semCerteza.length === 1 ? "foi filmado" : "foram filmados"} em log: a cor ficou normal, como nos outros vídeos. Se sair deslavado, escolhe S-Log3 na lista dos brutos`);
  }

  // Uma aula com várias câmaras: sem resposta, ouvia-se e pagava-se a mesma aula mais do que uma vez.
  await procurarAula(p, caminho);
  p = await deAgora();
  if (porConfirmar(p).length > 0) throw new Error("abre a peça e responde se os vídeos são da mesma aula");

  // Depois de se saber se é uma aula: aí, uma câmara que não se vê por omissão não pára o vídeo.
  const hdr = semConversao(p);
  if (hdr.length > 0) {
    const varios = hdr.length > 1;
    // Tirar dos brutos a câmara do som desfazia a aula.
    const sai = hdr.some((x) => x.da_o_som) ? "Na aula com várias câmaras, escolhe o som de outra" : `${varios ? "Tira-os" : "Tira-o"} dos brutos`;
    const cores = [...new Set(hdr.map((x) => x.cor))];
    throw new Error(
      `${lista(hdr.map((x) => x.nome))} ${varios ? "foram filmados" : "foi filmado"} em ${lista(cores)}, que o editor ainda não converte: o vídeo podia não sair no fim. ${sai}, ou, se a etiqueta estiver enganada, escolhe S-Log3 ou Rec.709 na lista deles. Parei antes de gastar mais`,
    );
  }

  const soImagem = calados(p);
  const porOuvir = (b: Bruto) => !soImagem.has(b.id) && !p.corte.transcricoes.some((t) => t.bruto_id === b.id);
  // Também antes de se pagar. Com o disco desligado e tudo ouvido, monta-se com as cópias de ver; só a exportação o pede.
  const procura = await procurarSozinho(p, caminho);
  const faltam = procura ? semRemedio(p, procura, porOuvir) : [];
  if (faltam.length > 0) throw new Error(`Não encontro ${lista(faltam)}. Liga o disco, ou diz ao editor onde ${faltam.length === 1 ? "está" : "estão"}, em «Procurar numa pasta»`);

  if (p.brutos.some(porOuvir)) {
    a.passo("a_ouvir");
    // Com a IA, só se ouve: ela lê o texto com as regras do objectivo, que ainda não se sabe qual é.
    const erros = await ouvirOQueFalta(p, mudarCorte, comIa ? "ouvir" : "novos");
    p = await deAgora();
    seAcabouODia(erros.map(([, e]) => e), "ouvir os vídeos");
    if (p.corte.transcricoes.length === 0) throw new Error(erros[0]?.[1] ?? "não se ouviu nenhum vídeo");
    if (seFalhar === "para" && erros.length > 0) throw new FicouPorFazer(erros.map(([nome, e]) => `${nome}: ${e}`).join(" "));
    notas.push(...erros.map(([nome, e]) => `${nome} ficou de fora: ${e}`));
  }
  seParou();
  if (comIa) {
    a.passo("a_ver");
    a.dizer?.("A perceber para que é o vídeo e como foi filmado");
    try {
      const { percebido, custou: c } = await iaPerceber(p);
      if (c) a.custou((custou += c));
      p = (await alterarProjecto(caminho, id, (x) => comPercebido(x, percebido, fichaDe(x.objectivo.codigo)))) ?? p;
      await propor();
    } catch (e) {
      seAcabouODia([e], "perceber para que é o vídeo");
      notas.push(`A IA não percebeu para que é o vídeo (${String(e).replace(/\.$/, "")}): vê se o objectivo está certo`);
    }
    seParou();
    if (p.corte.transcricoes.some((t) => t.claude === null && t.palavras.length > 0)) {
      a.dizer?.("A ler o que se diz");
      const erros = await ouvirOQueFalta(p, mudarCorte, "claude");
      seAcabouODia(erros.map(([, e]) => e), "ler o que se diz");
      notas.push(...erros.map(([nome, e]) => `${nome}: a IA não leu o texto (${e.replace(/\.$/, "")})`));
      p = await deAgora();
    }
    seParou();
    a.dizer?.("");
    const v = await verTudo(p, caminho, dito, rever);
    if (v.custou) a.custou((custou += v.custou));
    seAcabouODia(v.avisos, "ver os vídeos");
    if (v.confirmar !== null) {
      if (seFalhar === "para") throw new FicouPorFazer(`Há mais para ver do que parecia: custa cerca de ${dolares(v.confirmar)}.`);
      throw new Error(`custava mais do que o previsto (${dolares(v.confirmar)}): abre a peça e confirma`);
    }
    p = await deAgora();
    if (seFalhar === "para" && !a.parou() && v.avisos.length > 0 && (await iaEstado(p)).some((e) => e.por_ver > 0)) throw new FicouPorFazer(v.avisos.join(" "));
    notas.push(...v.avisos);
    await propor();
  }
  seParou();
  a.passo("a_montar");
  const primeira = !p.ia.decisoes.some((d) => d.area === "corte");
  const feito: string[] = [];
  if (primeira) {
    const x = await prepararMontagem(p, caminho, a.dizer);
    p = x.projecto;
    feito.push(...x.feito);
    notas.push(...x.avisos);
    a.dizer?.("");
    seParou();
  }
  const m = await montarProjecto(p, mudarCorte, comIa).catch((e) => {
    if (!acabouODia(e)) throw e;
    seAcabouODia([e], "montar");
    notas.push("Hoje já não há IA para montar: montei só com as regras do corte");
    return montarProjecto(p, mudarCorte, false);
  });
  a.custou((custou += m.custou));
  a.passo("a_acabar");
  const fim = await acabarOVideo({ id, caminho, comIa, primeira, parou: a.parou, dizer: a.dizer });
  custou += fim.custou;
  notas.push(...fim.avisos);
  p = await deAgora();
  const perguntas = p.ia.decisoes.filter((d) => d.estado === "pergunta").length;
  if (perguntas > 0) notas.unshift(perguntas === 1 ? "Tem 1 pergunta para ti" : `Tem ${perguntas} perguntas para ti`);
  return { notas: [...notas, ...m.avisos], feito: [...feito, ...fim.feito], custou, visto: juizo(p, fichaDe(p.objectivo.codigo)) };
}
