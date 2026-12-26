// Antes da primeira montagem: a receita do objectivo, conforme haja ou não alguém a falar, a voz limpa, e uma música da biblioteca quando
// ninguém fala e não se escolheu nenhuma. Quem escolhe é `doObjectivo.ts`; aqui só se põe. É a receita que diz à IA quem manda no ritmo.
import { invoke } from "@tauri-apps/api/core";
import { edicaoDe } from "../corte/edicaoDoProjecto";
import { porMusica, semOrigem } from "../corte/musicaDaPeca";
import { alterarProjecto, type Musica, type Projecto } from "../corte/projecto";
import { bibliotecaLer, receitaAplicar, receitasLer } from "../ritmo/api";
import { guardarContagem } from "../ritmo/contar";
import { VOLUME_DE_ORIGEM } from "../ritmo/musicaNova";
import { contadas, musicaDe } from "../ritmo/ritmo";
import { brutosComVoz, comVozLimpa, musicaParaMontar, receitaParaMontar, vozPorLimpar } from "./doObjectivo";

/** `feito` e `avisos`: frases sem ponto final. O que falhar não impede de montar. */
export async function prepararMontagem(p: Projecto, caminho: string, dizer?: (texto: string) => void): Promise<{ projecto: Projecto; feito: string[]; avisos: string[] }> {
  const feito: string[] = [];
  const avisos: string[] = [];
  const { editar, transformar, encaixar } = edicaoDe(caminho, p.id);
  const falhou = (o_que: string) => (e: unknown) => void avisos.push(`${o_que}: ${String(e).replace(/^Error: /, "").replace(/\.$/, "")}`);
  const deAgora = async () => (await alterarProjecto(caminho, p.id, (x) => x)) ?? p;

  const escolhida = receitaParaMontar(p);
  if (escolhida) {
    await (async () => {
      const r = (await receitasLer()).find((x) => x.id === escolhida);
      if (!r) return;
      await transformar(`Receita: ${r.nome}`, async (x) => {
        const m = musicaDe(x);
        const novo = await receitaAplicar(x, r);
        // O volume que o Davi já tinha dado à música fica.
        return m && m.volume_db !== VOLUME_DE_ORIGEM ? porMusica(novo, m) : novo;
      });
    })().catch(falhou("O estilo ficou por escolher"));
  }

  // Aqui, e não no fim: quem parar a meio e carregar outra vez já não está na primeira montagem, e a voz ficava como foi gravada.
  if (vozPorLimpar(p)) {
    dizer?.("A limpar a voz");
    await (async () => {
      const quais = brutosComVoz(p);
      const ruidosa = await invoke<boolean>("som_sala_ruidosa", { brutos: p.brutos.filter((b) => quais.includes(b.id)) }).catch(() => false);
      await editar("Limpar e realçar a voz", (x) => comVozLimpa(x, ruidosa));
      feito.push(ruidosa ? "Limpei o ruído da sala e realcei a voz" : "Realcei a voz");
    })().catch(falhou("A voz ficou como foi gravada"));
  }

  const musica = musicaDe(p) ? null : musicaParaMontar(p, await bibliotecaLer().catch(() => []));
  if (musica) {
    dizer?.("A escolher uma música da tua biblioteca");
    await (async () => {
      const nova = await invoke<Musica>("musica_ler", { caminho: musica.caminho });
      let posta = false;
      await editar("Música da biblioteca", (x) => {
        posta = !musicaDe(x);
        return posta ? porMusica(semOrigem(x), nova) : x;
      });
      if (posta) feito.push(`Pus a música «${nova.nome.replace(/\.[^.]+$/, "")}», da tua biblioteca. Troca-a em «Estilo e música»`);
    })().catch(falhou("A música ficou por pôr"));
  }

  const agora = await deAgora();
  const m = musicaDe(agora);
  if (m && !contadas(agora)) {
    dizer?.("A contar as batidas da música");
    await (async () => {
      if (await guardarContagem(caminho, p.id, m.caminho, false)) await encaixar("Cortes com a música", false, (x) => ({ ...x, ritmo: { ...x.ritmo, encaixar: true } }));
    })().catch(falhou("Não contei as batidas da música"));
  }
  return { projecto: await deAgora(), feito, avisos };
}
