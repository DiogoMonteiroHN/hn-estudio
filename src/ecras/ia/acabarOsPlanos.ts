// O que se faz aos planos depois de montados, aqui no computador e sem custo: tirar o tremor e, numa técnica, pôr a unha sempre no
// mesmo sítio e o logótipo pequeno em baixo. Se não der, a montagem fica feita na mesma.
import { lerMarca } from "../capa/marca";
import { edicaoDe } from "../corte/edicaoDoProjecto";
import { alterarProjecto } from "../corte/projecto";
import { estabilizarTodos } from "../imagem/estabilizarPlanos";
import { acertarMarca } from "../motion/MarcaNoVideo";
import { iaEnquadrar } from "./api";
import { comEnquadramento } from "./passagens";

/** Devolve o que fez e o que ficou por fazer, em frases. */
export async function acabarOsPlanos(id: string, caminho: string, parou: () => boolean = () => false): Promise<{ feito: string[]; avisos: string[] }> {
  const feito: string[] = [];
  const avisos: string[] = [];
  const p = parou() ? null : await alterarProjecto(caminho, id, (x) => x);
  const { firmes, aTremer } = !p ? { firmes: 0, aTremer: 0 } : await estabilizarTodos(p, caminho, "ia", parou).catch(() => ({ firmes: 0, aTremer: 0 }));
  if (firmes > 0) feito.push(firmes === 1 ? "Estabilizei 1 plano que tremia" : `Estabilizei ${firmes} planos que tremiam`);
  if (aTremer > 0) avisos.push(aTremer === 1 ? "1 plano ainda treme: não percebi como a câmara mexeu. Vê se vale a pena trocá-lo" : `${aTremer} planos ainda tremem: não percebi como a câmara mexeu. Vê se vale a pena trocá-los`);
  if (parou()) return { feito, avisos };
  // Depois de estabilizar: isso também amplia, e conta para o sítio da unha.
  if (await enquadrar(id, caminho).catch(() => false)) feito.push("Pus a unha no mesmo sítio nos vários passos");
  if (await porMarca(id, caminho).catch(() => false)) feito.push("Pus o logótipo pequeno em baixo");
  return { feito, avisos };
}

/** Escolhe outra vez, com o que está no vídeo agora. Devolve se pôs algum plano no sítio dos outros. */
export async function enquadrar(id: string, caminho: string): Promise<boolean> {
  const agora = await alterarProjecto(caminho, id, (x) => x);
  const e = agora && (await iaEnquadrar(agora));
  if (!e || (!e.decisao && e.tirar.length === 0)) return false;
  await edicaoDe(caminho, id).editar("Pôr a unha sempre no mesmo sítio", (q) => comEnquadramento(q, e));
  return e.decisao !== null;
}

/** O Montar também o faz ao abrir a peça; aqui é para quem vai do lote direito ao Entregar. */
async function porMarca(id: string, caminho: string): Promise<boolean> {
  const p = await alterarProjecto(caminho, id, (x) => x);
  return p !== null && (await acertarMarca(p, caminho, { estado: await lerMarca(p.peca.marca), cor: "" }));
}
