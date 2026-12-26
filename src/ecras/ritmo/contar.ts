// Ritmo · Contar as batidas da música de um vídeo e guardá-las nele, e escolher onde ela começa. Usam-no a escolha da música
// (Batidas.tsx) e o clique que faz o vídeo (ia/acabarOVideo.ts).
import { invoke } from "@tauri-apps/api/core";
import { comEntrada, type Edicao } from "../corte/edicaoDoProjecto";
import { alterarProjecto, type Musica } from "../corte/projecto";
import { bibliotecaLer, receitasLer, ritmoContar, ritmoEntrada } from "./api";
import { ePublicidade } from "../imagem/acabamento";
import { comContagem, type Lida } from "./musicaNova";
import { contadas, musicaDe } from "./ritmo";

/** Tudo o que é preciso para pôr esta música no vídeo. Só falha se ela não se conseguir abrir. */
export async function lerMusica(caminho: string): Promise<Lida> {
  const [musica, contagem, itens, receitas] = await Promise.all([
    invoke<Musica>("musica_ler", { caminho }),
    ritmoContar(caminho).catch(() => null),
    bibliotecaLer().catch(() => []),
    receitasLer().catch(() => []),
  ]);
  return { musica, contagem, item: itens.find((x) => x.caminho === caminho) ?? null, receitas };
}

/**
 * Conta as batidas de `caminho` e guarda-as no projecto. Devolve se os cortes devem ir até elas. Pelo ficheiro do projecto, porque
 * entretanto pode ter-se saído do Montar; e à parte dos cortes: desfazer os cortes não deita a contagem fora.
 * `soContar`: o vídeo já estava cortado com esta música, e fica como está.
 */
export async function guardarContagem(ficheiro: string, id: string, caminho: string, soContar: boolean): Promise<boolean> {
  const contagem = await ritmoContar(caminho);
  const item = (await bibliotecaLer().catch(() => [])).find((x) => x.caminho === caminho) ?? null;
  const receitas = await receitasLer().catch(() => []);
  let ligar = false;
  const p = await alterarProjecto(ficheiro, id, (p) => {
    const r = comContagem(p, caminho, { contagem, item, receitas }, soContar);
    ligar = r.ligar;
    return r.p;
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
