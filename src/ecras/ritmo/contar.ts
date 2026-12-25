// Ritmo · Contar as batidas da música de um vídeo e guardá-las nele, e escolher onde ela começa. Usam-no a escolha da música
// (Batidas.tsx) e o clique que faz o vídeo (ia/acabarOVideo.ts).
import { comEntrada, type Edicao } from "../corte/edicaoDoProjecto";
import { alterarProjecto } from "../corte/projecto";
import { porMusica } from "../corte/Musica";
import { bibliotecaLer, receitasLer, ritmoContar, ritmoEntrada } from "./api";
import { ePublicidade } from "../imagem/acabamento";
import { propostaPara } from "./objectivos";
import { contadas, musicaDe } from "./ritmo";

/** O volume com que uma música entra (modelo.rs): só se muda se ninguém lhe mexeu. */
export const VOLUME_DE_ORIGEM = -10;

/**
 * Conta as batidas de `caminho` e guarda-as no projecto. Devolve se os cortes devem ir até elas. Pelo ficheiro do projecto, porque
 * entretanto pode ter-se saído do Montar; e à parte dos cortes: desfazer os cortes não deita a contagem fora.
 * `soContar`: o vídeo já estava cortado com esta música, e fica como está.
 */
export async function guardarContagem(ficheiro: string, id: string, caminho: string, soContar: boolean): Promise<boolean> {
  const { onda: _, versao: __, ...c } = await ritmoContar(caminho);
  // O que se sabe da origem dela; sem nada guardado, vale o que a receita trouxe.
  const item = (await bibliotecaLer().catch(() => [])).find((x) => x.caminho === caminho);
  // A receita escolhida (ou, sem nenhuma, a deste objectivo) pode dizer que não se corta nas batidas, e a que volume fica.
  const receitas = await receitasLer().catch(() => []);
  let ligar = false;
  const p = await alterarProjecto(ficheiro, id, (p) => {
    ligar = false;
    // Se se escolheu outra música, esta contagem já não serve.
    if (musicaDe(p)?.caminho !== caminho) return p;
    const primeira = p.ritmo.ficheiro === null;
    const r = receitas.find((x) => x.id === (p.ritmo.receita_id ?? propostaPara(p)?.receita));
    ligar = !soContar && (primeira ? r?.encaixar !== false : p.ritmo.encaixar);
    const m = musicaDe(p);
    if (!soContar && primeira && m && r?.volume_db != null && m.volume_db === VOLUME_DE_ORIGEM) p = porMusica(p, { ...m, volume_db: r.volume_db });
    const de = { origem: item?.origem ?? p.ritmo.origem, licenca: item?.licenca ?? p.ritmo.licenca };
    // Um vídeo que já estava cortado fica como está: sem o final contado, a música não muda de sítio sozinha à primeira edição.
    return { ...p, ritmo: { ...p.ritmo, ...c, ...(soContar && { remate: null }), ...de, ficheiro: caminho } };
  });
  return p !== null && ligar;
}

/**
 * A música passa a começar onde entra com força na gama ou no logótipo (num anúncio) ou onde acaba com o vídeo (nos outros), e os cortes
 * acertam-se às batidas dela. Sem `aPedido`, o que o Davi escolheu fica.
 */
export async function entrarComAMusica(ficheiro: string, id: string, edicao: Pick<Edicao, "transformar">, aPedido: boolean): Promise<Awaited<ReturnType<typeof ritmoEntrada>>> {
  const p = await alterarProjecto(ficheiro, id, (x) => x);
  const caminho = p && contadas(p) && (!p.ritmo.compassos?.length || (!p.ritmo.remate && !ePublicidade(p))) ? musicaDe(p)?.caminho : null;
  if (caminho) {
    // Contado antes de se guardarem as pausas, as entradas e o final: juntam-se, sem tocar nas batidas que o Davi acertou.
    const { compassos, pausas_ms, entradas, remate } = await ritmoContar(caminho);
    await alterarProjecto(ficheiro, id, (x) => (x.ritmo.ficheiro === caminho ? { ...x, ritmo: { ...x.ritmo, compassos, pausas_ms, entradas, remate } } : x));
  }
  let r: Awaited<ReturnType<typeof ritmoEntrada>> = { comeco: null, encaixe: null, porque: null };
  await edicao.transformar(p && !ePublicidade(p) ? "A música acaba com o vídeo" : "A gama entra com a música", async (x) => {
    r = await ritmoEntrada(x, aPedido);
    return comEntrada(x, r);
  });
  return r;
}
