// Um plano que entrou no lugar de outro, ou que passou a mostrar outro bocado: mede-se só esse, como a montagem mediu os outros (a parte que se
// vê, o tremor, a cor e, num anúncio, a luz no produto e a câmara). Nada disto se paga, e nenhum outro plano muda. O que falhar fica por fazer e
// diz-se; a troca está feita.
import { invoke } from "@tauri-apps/api/core";
import { imagemDoPlano } from "../camaras/camaras";
import { clipsDeVideo } from "../corte/edicao";
import { comMudanca, deslizar, ladosDoPlano, trocarPlano } from "../corte/noMesmoSitio";
import { alterarProjecto, type Projecto, type TrechoDoBruto } from "../corte/projecto";
import { comAcertosNosLivres, ePublicidade, planoAIgualar, type Acerto } from "../imagem/acabamento";
import { comImagem, imagemDoClip } from "../imagem/doClip";
import { comEstesFirmes, medirOsQueCresceram } from "../imagem/estabilizarPlanos";
import type { NoMontar } from "../montar/contexto";
import { iaPorCimaPor, iaRecortar } from "./api";
import { avisosDaTroca, trazFala } from "./avisosDaTroca";
import { comRecortes } from "./enquadrarPlanos";
import { fichaDe } from "./fichas";
import { comPostos } from "./passagens";
import { camaraAteAoFim, clipQueAbre, comCamaraLenta, comProdutos } from "./publicidade";

async function acertar(antes: Projecto, depois: Projecto, ids: Set<string>): Promise<{ p: Projecto; avisos: string[] }> {
  const avisos: string[] = [];
  let p = depois;
  /** Um que falhe não leva os outros. */
  const passo = async (falhou: string, f: (q: Projecto) => Promise<Projecto>) => {
    p = await f(p).catch((e) => {
      avisos.push(`${falhou}: ${(e instanceof Error ? e.message : String(e)).replace(/\.$/, "")}.`);
      return p;
    });
  };
  // Pela ordem da montagem: o tremor, a cor e a luz medem-se na parte que se vê.
  await passo("Não enquadrei este plano pelo que interessa", async (q) => comRecortes(q, (await iaRecortar(q)).filter((x) => ids.has(x.clip_id))));
  await passo("Não consegui ver se este plano treme", async (q) => {
    const firme = await medirOsQueCresceram(antes, q);
    // Num vídeo em que ninguém pediu para se ver o tremor, também não se vê o deste.
    return q.imagem.clips.some((i) => i.estabilizar && !ids.has(i.clip_id)) ? comEstesFirmes(firme, ids) : firme;
  });
  if (fichaDe(p.objectivo.codigo).cor_igual) {
    await passo("A cor deste plano ficou como foi filmada", async (q) => {
      const planos = clipsDeVideo(q).map((c) => planoAIgualar(q, c));
      if (planos.length < 2 || !planos.some((x) => ids.has(x.clip_id) && !x.cor)) return q;
      const brutos = q.brutos.filter((b) => planos.some((x) => x.bruto_id === b.id));
      // Acerta-se pelos que lá estavam, que não mudam: o que entra não diz qual é a cor certa.
      const acertos = (await invoke<Acerto[]>("imagem_igualar_sozinho", { brutos, planos, entram: [...ids], limpo: ePublicidade(q) })).filter((a) => ids.has(a.clip_id));
      if (acertos.some((a) => a.nota_se)) avisos.push("A cor deste plano ainda se nota ao lado dos outros. Vê-a no separador «Cor».");
      return comAcertosNosLivres(q, acertos);
    });
  }
  if (ePublicidade(p)) {
    await passo("A luz deste plano ficou ao meio da imagem, sem procurar o produto", async (q) => {
      // O recorte que abre o vídeo traz a luz e a câmara dele, e um plano por cima não as leva (`acabarOVideo.ts`).
      const c = clipsDeVideo(q).find((x) => ids.has(x.id) && !x.por_cima && x.id !== clipQueAbre(q));
      const visto = c && imagemDoPlano(q, c);
      const bruto = q.brutos.find((b) => b.id === visto?.bruto_id);
      if (!c || !visto || !bruto) return q;
      const caixas = await invoke<([number, number, number, number] | null)[]>("imagem_produto", { planos: [[bruto, visto.entrada_ms, visto.saida_ms]] });
      const comLuz = comProdutos(q, [c], caixas);
      const movimento = imagemDoClip(comCamaraLenta(comLuz), c.id)?.movimento ?? null;
      return comImagem(comLuz, c.id, (i) => ({ ...i, movimento }));
    });
  }
  return { p, avisos };
}

type Onde = Pick<NoMontar, "caminho" | "projecto" | "edicao">;
type Feita = { p: Projecto; ids: Set<string> } | null;

/**
 * Faz a mudança e acerta o plano, num só passo do «Desfazer». Mede-se fora da fila, para não prender o que se fizer entretanto; se o vídeo mudar
 * a meio, a conta faz-se outra vez. Devolve o que convém saber; `null` = o plano já não estava lá, e nada mudou.
 */
async function mudar({ caminho, projecto, edicao }: Onde, nome: string, f: (p: Projecto) => Feita | Promise<Feita>): Promise<string[] | null> {
  let base = await alterarProjecto(caminho, projecto.id, (p) => p);
  for (let vez = 0; base && vez < 3; vez++) {
    const feita = await f(base);
    if (!feita) return null;
    const { p: medido, avisos } = await acertar(base, feita.p, feita.ids);
    const antes: Projecto = base;
    let agora: Projecto = antes;
    let serviu = false;
    await edicao.editar(nome, (p) => {
      const q = comMudanca(p, antes, medido);
      [agora, serviu] = [p, q !== null];
      return q ?? p;
    });
    if (serviu) return [...avisosDaTroca(antes, medido, feita.ids), ...avisos];
    base = agora;
  }
  throw new Error(base ? "o vídeo mudou enquanto se media o plano. Tenta outra vez" : "o projecto aberto já é outro");
}
/** O plano que ficou no lugar deste: os lados todos. */
const noLugar = (p: Projecto, q: Projecto, clipId: string): Feita => (q === p ? null : { p: q, ids: new Set(ladosDoPlano(p, clipId)?.clips.map((c) => c.id)) });

/** `era`: o vídeo para que a IA escolheu o plano. Se entretanto alguém mexeu nos planos, a escolha já não serve e fica o que essa pessoa fez. */
const mexeram = (p: Projecto, era?: Projecto) => {
  const planos = (q: Projecto) => JSON.stringify(clipsDeVideo(q).map((c) => [c.id, c.bruto_id, c.entrada_ms, c.saida_ms, c.por_cima?.bruto_id, c.por_cima?.inicio_ms]));
  return era !== undefined && planos(p) !== planos(era);
};

export const trocarEAcertar = (m: Onde, clipId: string, novo: TrechoDoBruto, era?: Projecto) =>
  mudar(m, "Trocar o plano", (p) => (mexeram(p, era) ? null : noLugar(p, trocarPlano(p, clipId, novo), clipId)));

export const deslizarEAcertar = (m: Onde, clipId: string, ms: number) =>
  mudar(m, "Usar outro bocado do plano", (p) => {
    const q = deslizar(p, clipId, ms);
    if (q === p) throw new Error("para esse lado não há mais nada livre");
    if (trazFala(p, q, clipId)) throw new Error("nesse bocado ouve-se alguém a falar. Escolhe outro");
    return noLugar(p, q, clipId);
  });

/** Por cima de quem fala, a partir de `aosMs` do vídeo: a voz fica, e a cara volta a seguir. */
export const taparEAcertar = (m: Onde, clipId: string, aosMs: number, novo: TrechoDoBruto, viu: string, era?: Projecto) =>
  mudar(m, "Pôr outra imagem por cima da voz", async (p) => {
    if (mexeram(p, era)) return null;
    const x = await iaPorCimaPor(p, clipId, aosMs, novo, viu);
    if (x.postos === 0) throw new Error((x.avisos[0] ?? "não cabia ali").replace(/\.$/, ""));
    const q = comPostos(p, x);
    return { p: q.linha_do_tempo.editada_a_mao ? q : camaraAteAoFim(q), ids: new Set(x.decisoes[x.decisoes.length - 1].clip_ids) };
  });
