// Do vídeo montado ao vídeo acabado, no mesmo clique: os planos firmes, a cor igual, as transições e os movimentos, as frases e o cartão
// da marca no fim. Cada coisa é um passo do «Desfazer», e nada passa por cima do que o Davi escolheu. Só as transições se pagam.
// O que falhar fica por fazer e diz-se: a montagem já está feita.
import { invoke } from "@tauri-apps/api/core";
import { coresDeDestaque, lerMarca } from "../capa/marca";
import { clipsDeVideo } from "../corte/edicao";
import { edicaoDe } from "../corte/edicaoDoProjecto";
import { alterarProjecto, type Projecto } from "../corte/projecto";
import { ACABAMENTOS, comAcabamentoDoVideo, comAcertosNosLivres, planoAIgualar, type Acerto } from "../imagem/acabamento";
import { fechoPorTocar } from "../motion/fecho";
import { desenharEGuardar, logoDoFecho, porDesenhar, type DaMarca } from "../motion/Motion";
import { comFrasesDaIa } from "../motion/pecas";
import { desenharPecas } from "../motion/PecasEntrePartes";
import { propostaPara } from "../ritmo/objectivos";
import { acabarOsPlanos } from "./acabarOsPlanos";
import { iaPassagens } from "./api";
import { fichaDe } from "./fichas";
import { comEscolhas } from "./passagens";

export interface Acabar {
  id: string;
  caminho: string;
  /** Sem ela não se escolhem transições nem movimentos. */
  comIa: boolean;
  /** A primeira montagem desta peça: só então se põe o acabamento, porque «Nenhum» não fica escrito em lado nenhum. */
  primeira: boolean;
  parou?: () => boolean;
  /** O que se está a fazer agora, para o ecrã. */
  dizer?: (texto: string) => void;
}

/** `feito` e `avisos`: frases sem ponto final. `custou`: em dólares. */
export async function acabarOVideo(a: Acabar): Promise<{ feito: string[]; avisos: string[]; custou: number }> {
  const { id, caminho } = a;
  const feito: string[] = [];
  const avisos: string[] = [];
  let custou = 0;
  const { editar } = edicaoDe(caminho, id);
  const deAgora = async () => {
    const p = await alterarProjecto(caminho, id, (x) => x);
    if (!p) throw new Error("o ficheiro já é de outra peça");
    return p;
  };
  /** Um passo de cada vez; um que falhe não leva os outros. */
  const passo = async (dizer: string, falhou: string, f: () => Promise<void>) => {
    if (a.parou?.()) return;
    a.dizer?.(dizer);
    await f().catch((e) => avisos.push(`${falhou}: ${(e instanceof Error ? e.message : String(e)).replace(/\.$/, "")}`));
  };

  a.dizer?.("A tirar o tremor dos planos");
  const planos = await acabarOsPlanos(id, caminho, a.parou);
  feito.push(...planos.feito);
  avisos.push(...planos.avisos);

  const inicio = await deAgora();
  const ficha = fichaDe(inicio.objectivo.codigo);
  if (clipsDeVideo(inicio).length === 0) return { feito, avisos, custou };

  if (ficha.cor_igual) {
    await passo("A pôr a cor igual em todos os planos", "A cor ficou como foi filmada", async () => {
      const n = await igualarCores(await deAgora(), editar);
      if (n > 0) feito.push(n === 1 ? "Acertei a cor de 1 plano pela dos outros" : `Acertei a cor de ${n} planos, para ficarem iguais`);
    });
  }
  if (a.comIa) {
    await passo("A escolher as transições e os movimentos", "As transições ficaram por escolher", async () => {
      const p = await deAgora();
      const r = await iaPassagens(p);
      custou += r.custou;
      const novo = r.projecto;
      if (!novo) return;
      let serviu = true;
      await editar("Escolher transições e movimentos", (q) => {
        const x = comEscolhas(q, p, novo);
        serviu = x !== null;
        return x ?? q;
      });
      if (!serviu) avisos.push("Mudaste o vídeo enquanto a IA escolhia as transições, e ficou o que fizeste");
      else if (r.transicoes + r.movimentos > 0) feito.push([r.transicoes && plural(r.transicoes, "transição", "transições"), r.movimentos && plural(r.movimentos, "movimento", "movimentos")].filter(Boolean).join(" e "));
    });
  }
  if (ficha.frases) {
    await passo("A escrever as frases", "As frases ficaram por pôr", async () => {
      let n = 0;
      await editar("Pôr as frases", (q) => {
        const x = comFrasesDaIa(q, () => crypto.randomUUID());
        n = (x.motion.pecas ?? []).filter((y) => y.tipo === "frase" && y.por === "ia").length;
        return x;
      });
      if (n > 0) feito.push(plural(n, "frase", "frases"));
      const p = await deAgora();
      await desenharPecas(p, await daMarca(p), caminho);
    });
  }
  if (ficha.acaba_com_marca) {
    await passo("A pôr a marca no fim", "O cartão da marca ficou por pôr", async () => {
      const p = await deAgora();
      const falta = await porFecho(p, caminho, editar);
      if (falta === null) feito.push("O cartão da marca no fim");
      else if (falta) avisos.push(falta);
    });
  }
  const { acabamento } = ficha;
  if (a.primeira && acabamento) {
    await passo("A dar o acabamento", "O acabamento ficou por pôr", () =>
      editar("Acabamento do vídeo", (q) => (q.imagem.acabamento ? q : comAcabamentoDoVideo(q, { ...ACABAMENTOS.find((x) => x.id === acabamento)!.valores }))));
  }
  return { feito, avisos, custou };
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Compara os planos entre si e acerta os que ainda não têm cor escolhida. Devolve quantos mudou. */
async function igualarCores(p: Projecto, editar: ReturnType<typeof edicaoDe>["editar"]): Promise<number> {
  const planos = clipsDeVideo(p).map((c) => planoAIgualar(p, c));
  if (planos.length < 2) return 0;
  const brutos = p.brutos.filter((b) => planos.some((x) => x.bruto_id === b.id));
  const acertos = await invoke<Acerto[]>("imagem_igualar_sozinho", { brutos, planos });
  const n = acertos.filter((x) => x.cor).length;
  if (n > 0) await editar("Pôr a cor igual em todos os planos", (q) => comAcertosNosLivres(q, acertos));
  return n;
}

async function daMarca(p: Projecto): Promise<DaMarca> {
  const estado = await lerMarca(p.peca.marca);
  return { estado, cor: coresDeDestaque(estado.tipo === "lida" ? estado.marca : null)[0].hex };
}

/**
 * O cartão com a marca no fim. Só com a marca lida do Hub (sem ela podia sair o nome de outra) e já desenhado: ligado por desenhar, não
 * deixava exportar. Devolve `null` se o pôs, "" se não era preciso, ou o que faltou.
 */
async function porFecho(p: Projecto, caminho: string, editar: ReturnType<typeof edicaoDe>["editar"]): Promise<string | null> {
  if (!fechoPorTocar(p)) return "";
  const m = await daMarca(p);
  if (m.estado.tipo === "sem_marca") return "Sem cartão no fim: a peça não tem marca no Hub";
  if (m.estado.tipo !== "lida") return "Sem cartão no fim: a marca não se leu do Hub";
  const logo_id = await logoDoFecho(m.estado.marca);
  if (!logo_id) return "Sem cartão no fim: nenhum logótipo da marca se vê bem em branco";
  const e = { ...p.motion.fecho, ligado: true, logo_id, texto_2: propostaPara(p)?.fecho ?? "" };
  const desenho = porDesenhar("fecho", e, p, m);
  if (!desenho) return "";
  const { imagem } = await desenharEGuardar("fecho", e, p, m, caminho);
  await editar("Pôr a marca no fim", (q) => (fechoPorTocar(q) ? { ...q, motion: { ...q.motion, fecho: { ...e, imagem, desenho } } } : q));
  return null;
}
