// O que se faz aos planos depois de montados, aqui no computador e sem custo: tirar o tremor e, numa técnica, pôr a unha sempre no
// mesmo sítio e o logótipo pequeno em baixo. Se não der, a montagem fica feita na mesma.
import { lerMarca } from "../capa/marca";
import { edicaoDe } from "../corte/edicaoDoProjecto";
import { alterarProjecto } from "../corte/projecto";
import { estabilizarTodos } from "../imagem/estabilizarPlanos";
import { acertarMarca } from "../motion/MarcaNoVideo";
import { iaEnquadrar } from "./api";
import { avisosDoTremor } from "./conferirPlanos";
import { comEnquadramento } from "./passagens";

/** Devolve o que fez e o que ficou por fazer, em frases. `tremor`: os planos que ainda tremem ou que não se conseguiram medir. */
export async function acabarOsPlanos(id: string, caminho: string, parou: () => boolean = () => false): Promise<{ feito: string[]; avisos: string[]; tremor: string[] }> {
  const feito: string[] = [];
  const avisos: string[] = [];
  const p = parou() ? null : await alterarProjecto(caminho, id, (x) => x);
  const nada = { firmes: 0, aTremer: 0, porMedir: 0 };
  const t = !p ? nada : await estabilizarTodos(p, caminho, "ia", parou).catch((e) => ({ ...nada, erro: String(e) }));
  if (t.firmes > 0) feito.push(t.firmes === 1 ? "Estabilizei 1 plano que tremia" : `Estabilizei ${t.firmes} planos que tremiam`);
  const tremor = avisosDoTremor(parou() ? { ...t, porMedir: 0 } : t);
  if (parou()) return { feito, avisos, tremor };
  // Depois de estabilizar: isso também amplia, e conta para o sítio da unha.
  if (await enquadrar(id, caminho).catch(() => false)) feito.push("Pus a unha no mesmo sítio nos vários passos");
  if (await porMarca(id, caminho).catch(() => false)) feito.push("Pus o logótipo pequeno em baixo");
  return { feito, avisos, tremor };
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
