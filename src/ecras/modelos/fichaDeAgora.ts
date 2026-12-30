// Uma medida aberta na Foto ou no Vetor a partir de uma lista já lida.
interface UmTrabalho<D> { caminho: string; dados: D | null }
/**
 * A lista pode ser de antes de se mudar a peça em todas as medidas: gravar com a ficha dela trazia de volta os números de
 * camadas que já não existem. Só para o que é de um conjunto, e só essa parte da ficha: o resto é de quem abre.
 */
export async function comAFichaDeAgora<D extends object>(trabalhos: () => Promise<UmTrabalho<D>[]>, tr: UmTrabalho<D>): Promise<D | null> {
  if (!tr.dados || !("conjunto" in tr.dados) || !tr.dados.conjunto) return tr.dados;
  const agora = (await trabalhos().catch(() => [])).find((x) => x.caminho === tr.caminho)?.dados;
  return agora && "conjunto" in agora ? { ...tr.dados, conjunto: agora.conjunto } : tr.dados;
}
