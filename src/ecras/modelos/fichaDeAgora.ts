// Uma medida aberta na Foto ou no Vetor ao mesmo tempo que a peça muda em todas.
import { ErroDoMotor } from "../../motores/erro";

interface UmTrabalho<D> { caminho: string; dados: D | null }
/**
 * A lista pode ser de antes de se mudar a peça em todas as medidas: gravar com a ficha dela trazia de volta os números de
 * camadas que já não existem. Só para o que é de um conjunto, e só essa parte da ficha: o resto é de quem abre.
 * Se não se conseguir ler, não se abre: com a ficha antiga gravava-se por cima da nova.
 */
export async function comAFichaDeAgora<D extends object>(trabalhos: () => Promise<UmTrabalho<D>[]>, tr: UmTrabalho<D>): Promise<D | null> {
  if (!tr.dados || !("conjunto" in tr.dados) || !tr.dados.conjunto) return tr.dados;
  const achado = (await trabalhos()).find((x) => x.caminho === tr.caminho);
  if (achado && !achado.dados) throw new ErroDoMotor("outro", tr.caminho);
  const agora = achado?.dados;
  return agora && "conjunto" in agora ? { ...tr.dados, conjunto: agora.conjunto } : tr.dados;
}

let troca: Promise<unknown> | null = null;
const aAbrir = new Set<Promise<unknown>>();
/** Abrir um trabalho no editor: se os ficheiros se estão a trocar, espera. Senão abria o antigo, e gravava-o por cima do novo. */
export async function abrirForaDaTroca<T>(abrir: () => Promise<T>): Promise<T> {
  while (troca) await troca;
  const p = abrir();
  aAbrir.add(p);
  try { return await p; } finally { aAbrir.delete(p); }
}
/** Trocar os ficheiros sem ninguém os abrir pelo meio: `largar` já apanha o que se estava a abrir. */
export async function trocarSozinho<T>(largar: () => Promise<unknown>, trocar: () => Promise<T>): Promise<T> {
  while (troca) await troca;
  let acabou = () => {};
  troca = new Promise<void>((ok) => { acabou = ok; });
  try {
    await Promise.allSettled(aAbrir);
    await largar();
    return await trocar();
  } finally { troca = null; acabou(); }
}
