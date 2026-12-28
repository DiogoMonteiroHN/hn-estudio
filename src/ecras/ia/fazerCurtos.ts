// Procurar os vídeos curtos de uma gravação, cortar os que se escolheram e pô-los na fila de «Fazer o vídeo». Fora do ecrã: continua ao mudar
// de separador ou de peça, e o que se pagou guarda-se no projecto da gravação.
import { useSyncExternalStore } from "react";
import { porConfirmar } from "../camaras/camaras";
import { procurarAula, RESPONDE_PRIMEIRO } from "../camaras/procura";
import { lerMotor, ouvirOQueFalta } from "../corte/PrimeiroCorte";
import { edicaoDe } from "../corte/edicaoDoProjecto";
import { alterarProjecto, projectoAbrir, projectoCaminhoPorOmissao, projectoGravar, type Curto, type Projecto } from "../corte/projecto";
import { lembrarProjectoDaPeca } from "../inicio/guardado";
import { curtoCriar, iaCurtos, iaCurtosCusto } from "./api";
import { comCadenciaDaCamara, comCaminho, comCurtos, porOuvir } from "./curtos";
import { acabouODia, pareiNoLimite } from "./limite";
import { montarLote, pararSo, quantasParagens, type Peca } from "./lote";

export interface Trabalho {
  /** O que se está a fazer, para se ler; `null` = parado. */
  agora: string | null;
  /** Está a cortar os escolhidos, e não a procurar: pode-se parar. */
  aCortar: boolean;
  erros: string[];
  /** O que custou a última procura, em dólares, com a transcrição. */
  custou: number | null;
}
const NADA: Trabalho = { agora: null, aCortar: false, erros: [], custou: null };
const todos = new Map<string, Trabalho>();
const ouvintes = new Set<() => void>();
const ler = (id: string) => todos.get(id) ?? NADA;
function mudar(id: string, m: Partial<Trabalho>) {
  todos.set(id, { ...ler(id), ...m });
  ouvintes.forEach((f) => f());
}
export const useFazerCurtos = (id: string) =>
  useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => void ouvintes.delete(f);
    },
    () => ler(id),
  );

const frase = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\.$/, "");

/** Como está agora: no ecrã que o tenha aberto, ou no disco. */
async function deAgora(caminho: string, id: string): Promise<Projecto> {
  const p = await alterarProjecto(caminho, id, (x) => x);
  if (!p) throw new Error("o ficheiro já é de outra peça");
  return p;
}

/** Ouve o que falta, lê o que se diz e junta à lista os trechos que a IA propõe. PAGA-SE. */
export async function procurarCurtos(caminho: string, id: string): Promise<void> {
  if (ler(id).agora) return;
  mudar(id, { ...NADA, agora: "A começar" });
  const erros: string[] = [];
  try {
    let p = await deAgora(caminho, id);
    let ouvir = 0;
    if (porOuvir(p) > 0) {
      // Duas câmaras da mesma aula, sem se saber que o são, ouviam-se e pagavam-se as duas.
      mudar(id, { agora: "A ver se os vídeos são da mesma aula" });
      await procurarAula(p, caminho);
      p = await deAgora(caminho, id);
      if (porConfirmar(p).length > 0) throw new Error(RESPONDE_PRIMEIRO);
    }
    if (porOuvir(p) > 0) {
      mudar(id, { agora: "A ouvir o que se diz. Numa gravação de uma hora demora uns minutos" });
      if (lerMotor() === "scribe") ouvir = (await iaCurtosCusto(p)).ouvir;
      const maus = await ouvirOQueFalta(p, edicaoDe(caminho, id).mudarCorte, "ouvir");
      // Escolher só pelo que se ouviu a tempo gastava a procura com meia gravação.
      if (maus.some(([, e]) => acabouODia(e))) throw new Error(pareiNoLimite("ouvir"));
      erros.push(...maus.map(([nome, e]) => `${nome} ficou de fora: ${e.replace(/\.$/, "")}`));
      p = await deAgora(caminho, id);
      if (p.corte.transcricoes.length === 0) throw new Error(erros.length > 0 ? "não se ouviu nenhum vídeo" : "não há nada para ouvir");
    }
    mudar(id, { agora: "A ler o que se diz e a escolher os trechos. Demora cerca de um minuto" });
    const r = await iaCurtos(p);
    await alterarProjecto(caminho, id, (x) => comCurtos(x, r.curtos, r.nota));
    mudar(id, { agora: null, erros, custou: r.custou + ouvir });
  } catch (e) {
    mudar(id, { agora: null, erros: [`Não procurei os vídeos curtos: ${frase(e)}`, ...erros] });
  }
}

/** O projecto de um curto: o que já se cortou antes, ou um novo, acabado de cortar e gravado. */
async function projectoDoCurto(caminho: string, id: string, curtoId: string): Promise<Peca> {
  const p = await deAgora(caminho, id);
  const feito = p.ia.curtos?.find((x) => x.id === curtoId)?.caminho;
  if (feito) {
    const antes = await projectoAbrir(feito).catch(() => null);
    if (antes) return { caminho: feito, projecto: antes };
  }
  const novo = comCadenciaDaCamara(await curtoCriar(p, caminho, curtoId));
  const dele = await projectoCaminhoPorOmissao(novo.id);
  const gravado = await projectoGravar(dele, novo);
  // Com o prefixo: sozinho, o id passava por uma peça do Hub.
  lembrarProjectoDaPeca(`curto:${novo.id}`, dele);
  await alterarProjecto(caminho, id, (x) => comCaminho(x, curtoId, dele));
  return { caminho: dele, projecto: gravado };
}

/** Corta os escolhidos e deixa-os a fazer, um a um. Um que falhe não leva os outros. `dito` e `comIa`: o custo que se mostrou para cada um, e se
 * se disse que era com a IA. */
export async function fazerCurtos(caminho: string, id: string, titulos: Curto[], ids: string[], dito: (curtoId: string) => number, comIa: boolean): Promise<void> {
  if (ler(id).agora || ids.length === 0) return;
  mudar(id, { ...NADA, agora: "A começar", aCortar: true });
  const erros: string[] = [];
  const antes = quantasParagens();
  aParar.delete(id);
  const parou = () => aParar.has(id) || quantasParagens() !== antes;
  const titulo = (curtoId: string) => titulos.find((x) => x.id === curtoId)?.titulo ?? "";
  /** Os que já se cortaram, ou não deram. */
  let vistos = 0;
  for (const [k, curtoId] of ids.entries()) {
    if (parou()) break;
    mudar(id, { agora: ids.length === 1 ? "A cortar o vídeo do ficheiro original" : `A cortar do ficheiro original: ${k + 1} de ${ids.length}` });
    try {
      const x = await projectoDoCurto(caminho, id, curtoId);
      vistos++;
      if (parou()) break;
      void montarLote([{ ...x, dito: dito(curtoId), comIa }]);
    } catch (e) {
      erros.push(`Não cortei «${titulo(curtoId)}»: ${frase(e)}`);
      vistos++;
    }
  }
  const ficaram = ids.length - vistos;
  if (parou() && ficaram > 0) erros.push(`Paraste: ${ficaram === 1 ? "1 ficou" : `${ficaram} ficaram`} por cortar`);
  mudar(id, { agora: null, aCortar: false, erros });
}

/** As gravações em que se pediu para parar de cortar. */
const aParar = new Set<string>();
/** Pára os curtos desta gravação, depois do passo que está a meio. O resto da fila continua, e os que já se cortaram ficam na lista. */
export function pararCurtos(id: string, curtos: Curto[]) {
  if (ler(id).aCortar) {
    aParar.add(id);
    mudar(id, { agora: "A parar" });
  }
  pararSo(curtos.flatMap((x) => x.caminho ?? []));
}
