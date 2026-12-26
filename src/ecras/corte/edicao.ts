// F1 · Edição à mão: clips da linha do tempo, texto das legendas e o histórico de desfazer.
// Só funções puras e só tipos importados: correm nos testes com o Node (testes/edicao.test.ts).
import { porCadencia } from "./cadencia.ts";
import type { Clip, Imagem, LinhaDoTempo, Musica, Projecto, SomSolto, Sugestao } from "./projecto";

/** Um pedaço nunca fica mais curto do que isto (ms). */
export const PEDACO_MINIMO_MS = 200;

export const duracaoDoClip = (c: Pick<Clip, "entrada_ms" | "saida_ms" | "velocidade">) => Math.round((c.saida_ms - c.entrada_ms) / c.velocidade);

/** O mesmo plano com outro trecho do som. O que está por cima anda com ele, como em `Clip::com_trecho` (`projecto/modelo.rs`). */
export function comTrecho(c: Clip, entrada_ms: number, saida_ms: number): Clip {
  const x = c.por_cima;
  const inicio_ms = x ? Math.max(0, x.inicio_ms + Math.round((entrada_ms - c.entrada_ms) / c.velocidade)) : 0;
  return { ...c, entrada_ms, saida_ms, ...(x && { por_cima: { ...x, inicio_ms } }) };
}

/** Entre estes dois não há corte no que se ouve: só entra, ou sai, um plano por cima de quem fala (`Clip::so_tapa`, em `modelo.rs`). */
export const soTapa = (a: Clip, b: Clip) => Boolean(a.por_cima || b.por_cima) && a.bruto_id === b.bruto_id && a.saida_ms === b.entrada_ms;

/** Os planos como se ouvem: com um por cima, a fala é uma só e a palavra a meio não se parte (`clips_encostados`, em `corte/legendas.rs`). */
export function comoSeOuve(clips: Clip[]): Clip[] {
  const junta = (i: number) => i > 0 && i < clips.length && soTapa(clips[i - 1], clips[i]) && clips[i - 1].velocidade === clips[i].velocidade;
  return clips.flatMap((c, i) => {
    let k = i;
    while (junta(k + 1)) k++;
    return junta(i) ? [] : [{ ...c, saida_ms: clips[k].saida_ms }];
  });
}

/** Os clips de «Vídeo 1», pela ordem em que se vêem. */
export function clipsDeVideo(p: Projecto): Clip[] {
  const v = p.linha_do_tempo.faixas.find((f) => f.tipo === "video")?.clips ?? [];
  return [...v].sort((a, b) => a.posicao_ms - b.posicao_ms);
}

/** Até quanto o corte pode ter tirado ao princípio de um trecho sem se perder o que lhe está preso (`CORTADO_MS`, em `motion/mod.rs`). */
const CORTADO_MS = 1500;
/**
 * O plano a que uma frase, um passo ou um capítulo está preso: o que mostra esse instante do bruto ou, se um corte lho tirou, o que começa logo a
 * seguir. O recorte que abre o vídeo (`abre`) repete um bocado de um dos planos: é do plano. As mesmas contas de `plano_preso`, em `motion/mod.rs`.
 */
export function planoPreso(clips: Clip[], abre: string | null, bruto_id: string, ms: number): Clip | undefined {
  const v = clips.filter((c) => c.bruto_id === bruto_id && ms < c.saida_ms && ms >= c.entrada_ms - CORTADO_MS);
  const dele = v.some((c) => c.id !== abre) ? v.filter((c) => c.id !== abre) : v;
  return dele.find((c) => ms >= c.entrada_ms) ?? dele[0];
}

/** Encosta os clips uns aos outros, pela ordem dada (não há buracos na linha do tempo). */
export function encostar(clips: Clip[]): Clip[] {
  let posicao_ms = 0;
  return clips.map((c) => {
    const novo = c.posicao_ms === posicao_ms ? c : { ...c, posicao_ms };
    posicao_ms += duracaoDoClip(c);
    return novo;
  });
}

/** Troca os clips de «Vídeo 1». A música e as outras faixas ficam como estão. */
export function comClips(p: Projecto, clips: Clip[], editadaAMao: boolean): Projecto {
  const i = p.linha_do_tempo.faixas.findIndex((f) => f.tipo === "video");
  const faixas: LinhaDoTempo["faixas"] =
    i < 0
      ? [{ id: "v1", tipo: "video", nome: "Vídeo 1", clips, mudo: false }, ...p.linha_do_tempo.faixas]
      : p.linha_do_tempo.faixas.map((f, j) => (j === i ? { ...f, clips } : f));
  const eram = i < 0 ? [] : p.linha_do_tempo.faixas[i].clips;
  // Os lados de uma escolha chamam-se sempre pelo nome dela (`nome` e `depois`, em `ia/por_cima.rs`): os efeitos deles esperam que ela volte.
  const daEscolha = (id: string) => (p.ia?.decisoes ?? []).some((d) => d.por_cima && (id.startsWith(`${d.id}-p`) || id.startsWith(`${d.id}-d`)));
  const imagem = herdarImagem(p.imagem, eram, clips, daEscolha);
  return { ...p, ...(imagem && { imagem }), ...(p.sons?.length && { sons: sonsPresos(p.sons, eram, clips) }), linha_do_tempo: { ...p.linha_do_tempo, faixas, editada_a_mao: editadaAMao } };
}

/** Um som cujo plano deixou de haver passa para o que ficou com esse instante: ao destapar quem fala, os pedaços dele voltam a ser um só. */
function sonsPresos(sons: SomSolto[], eram: Clip[], sao: Clip[]): SomSolto[] {
  const dele = (id: string) => (c: Clip) => c.id === id || c.por_cima?.plano === id;
  return sons.map((s) => {
    const era = eram.find(dele(s.clip_id));
    if (!era || sao.some(dele(s.clip_id))) return s;
    const tem = (c: Clip) => c.bruto_id === era.bruto_id && s.no_bruto_ms >= c.entrada_ms && s.no_bruto_ms <= c.saida_ms;
    // Noutro que já o mostrava não: tirou-se o plano do som, e ele sai com o plano.
    const novo = sao.find((c) => tem(c) && !eram.some((x) => x.id === c.id && tem(x)));
    return novo ? { ...s, clip_id: novo.por_cima?.plano || novo.id } : s;
  });
}

/**
 * A cor avançada e os efeitos (`imagem`) guardam-se por clip. Um clip com id novo (dividido, ou montado outra vez) fica
 * com os do clip antigo que mostrava mais do mesmo trecho; os keyframes acertam-se ao início novo.
 */
function herdarImagem(imagem: Imagem | undefined, eram: Clip[], sao: Clip[], esperam: (id: string) => boolean): Imagem | undefined {
  if (!imagem?.clips.length) return imagem;
  // Os efeitos são do que se vê: num plano por cima de quem fala, do outro ficheiro.
  const visto = (c: Clip): Clip => (c.por_cima ? { ...c, bruto_id: c.por_cima.bruto_id, entrada_ms: c.por_cima.inicio_ms, saida_ms: c.por_cima.inicio_ms + duracaoDoClip(c), velocidade: 1 } : c);
  // Quem está tapado também conta: um pedaço dele que se destape fica com o que era dele, e não com o que se via por cima.
  const tapados = eram.flatMap((c) => (c.por_cima?.plano ? [{ ...c, id: c.por_cima.plano, por_cima: null }] : []));
  const [antes, depois] = [[...eram.map(visto), ...tapados], sao.map(visto)];
  const comuns = (a: Clip, b: Clip) => (a.bruto_id === b.bruto_id ? Math.min(a.saida_ms, b.saida_ms) - Math.max(a.entrada_ms, b.entrada_ms) : 0);
  // O recorte que abre o vídeo mostra o mesmo que o plano de onde sai: entre os dois, é o que estava neste sítio.
  const ali = (a: Clip, c: Clip) => c.posicao_ms >= a.posicao_ms && c.posicao_ms < a.posicao_ms + duracaoDoClip(a);
  // E é ampliado muitas vezes: só passa a um pedaço dele próprio, quando se divide.
  const deRecorte = (a: Clip, c: Clip) =>
    imagem.clips.some((x) => x.clip_id === a.id && x.movimento?.tipo === "abrir") && !(depois.some((x) => x.id === a.id) && c.entrada_ms >= a.entrada_ms && c.saida_ms <= a.saida_ms && ali(a, c));
  const novas = depois
    .filter((c) => !antes.some((a) => a.id === c.id) && !imagem.clips.some((x) => x.clip_id === c.id))
    .flatMap((c) => {
      const pai = antes.reduce<Clip | null>((m, a) => {
        if (deRecorte(a, c)) return m;
        const [dele, melhor] = [comuns(a, c), m ? comuns(m, c) : 0];
        return dele > Math.max(0, melhor) || (m && dele === melhor && ali(a, c) && !ali(m, c)) ? a : m;
      }, null);
      const dele = pai && imagem.clips.find((x) => x.clip_id === pai.id);
      if (!pai || !dele) return [];
      const passou = Math.round((c.entrada_ms - antes.find((a) => a.id === pai.id)!.entrada_ms) / c.velocidade);
      const acertar = <T extends { chaves: { tempo_ms: number }[] }>(v: T[]) => v.map((k) => ({ ...k, chaves: k.chaves.map((x) => ({ ...x, tempo_ms: x.tempo_ms - passou })) }));
      // A velocidade só passa se o trecho dela ficou inteiro neste: metade de uma câmara lenta não é nada.
      const v = dele.velocidade && { ...dele.velocidade, inicio_ms: dele.velocidade.inicio_ms - passou, fim_ms: dele.velocidade.fim_ms - passou };
      const velocidade = v && v.inicio_ms >= 0 && v.fim_ms <= duracaoDoClip(c) + 1 ? v : null;
      return [{ ...dele, clip_id: c.id, ...(dele.velocidade && { velocidade }), camadas: acertar(dele.camadas), luz: acertar(dele.luz ?? []), ...(dele.movimento && { movimento: { ...dele.movimento, inicio_ms: dele.movimento.inicio_ms - passou, fim_ms: dele.movimento.fim_ms - passou } }),
        ...(dele.separacao?.foco && { separacao: { ...dele.separacao, foco: { ...dele.separacao.foco, chaves: dele.separacao.foco.chaves.map((k) => ({ ...k, tempo_ms: k.tempo_ms - passou })) } } }) }];
    });
  // Os de quem ficou todo tapado esperam por ele.
  const clips = [...imagem.clips.filter((x) => esperam(x.clip_id) || depois.some((c) => c.id === x.clip_id || c.por_cima?.plano === x.clip_id)), ...novas];
  return novas.length === 0 && clips.length === imagem.clips.length ? imagem : { ...imagem, clips };
}

/** O clip que está debaixo do cursor. */
export function clipEm(clips: Clip[], ms: number): Clip | undefined {
  return clips.find((c) => ms >= c.posicao_ms && ms < c.posicao_ms + duracaoDoClip(c));
}

/** O ponto do bruto que se vê quando o cursor está em `ms`. */
const noBruto = (c: Clip, ms: number) => c.entrada_ms + Math.round((ms - c.posicao_ms) * c.velocidade);

/** Divide em dois o clip debaixo do cursor. `null` se o cursor está perto demais de uma ponta. */
export function dividir(clips: Clip[], ms: number, novoId: () => string): Clip[] | null {
  const c = clipEm(clips, ms);
  if (!c) return null;
  const corte = noBruto(c, ms);
  if (corte - c.entrada_ms < PEDACO_MINIMO_MS || c.saida_ms - corte < PEDACO_MINIMO_MS) return null;
  return encostar(clips.flatMap((x) => (x === c ? [comTrecho(c, c.entrada_ms, corte), { ...comTrecho(c, corte, c.saida_ms), id: novoId() }] : [x])));
}

export const apagar = (clips: Clip[], id: string): Clip[] => encostar(clips.filter((c) => c.id !== id));

/** Muda a entrada e/ou a saída (tempos do bruto), sem sair do bruto nem encolher demais. `deCima`: quanto dura o ficheiro que está por cima. */
export function aparar(clips: Clip[], id: string, para: { entrada_ms?: number; saida_ms?: number }, duracaoDoBruto: number, deCima = Infinity): Clip[] {
  const entre = (x: number, min: number, max: number) => Math.round(Math.max(min, Math.min(max, x)));
  return encostar(
    clips.map((c) => {
      if (c.id !== id) return c;
      const x = c.por_cima;
      const [primeira, ultima] = x ? [c.entrada_ms - x.inicio_ms * c.velocidade, c.entrada_ms + (deCima - x.inicio_ms) * c.velocidade] : [0, duracaoDoBruto];
      const entrada_ms = para.entrada_ms === undefined ? c.entrada_ms : entre(para.entrada_ms, Math.max(0, primeira), c.saida_ms - PEDACO_MINIMO_MS);
      const saida_ms = para.saida_ms === undefined ? c.saida_ms : entre(para.saida_ms, entrada_ms + PEDACO_MINIMO_MS, Math.min(duracaoDoBruto, ultima));
      return comTrecho(c, entrada_ms, saida_ms);
    }),
  );
}

/** Apara pelo cursor: «começa aqui» ou «acaba aqui», no clip debaixo dele. */
export function apararNoCursor(clips: Clip[], ms: number, lado: "entrada" | "saida"): Clip[] | null {
  const c = clipEm(clips, ms);
  if (!c) return null;
  const ponto = noBruto(c, ms);
  const fica = lado === "entrada" ? c.saida_ms - ponto : ponto - c.entrada_ms;
  if (fica < PEDACO_MINIMO_MS || (lado === "entrada" && ponto === c.entrada_ms)) return null;
  return encostar(clips.map((x) => (x === c ? (lado === "entrada" ? comTrecho(c, ponto, c.saida_ms) : comTrecho(c, c.entrada_ms, ponto)) : x)));
}

/** Leva o clip para a posição `indice` (contada já sem ele). */
export function mover(clips: Clip[], id: string, indice: number): Clip[] {
  const c = clips.find((x) => x.id === id);
  if (!c) return clips;
  const resto = clips.filter((x) => x.id !== id);
  const i = Math.max(0, Math.min(resto.length, indice));
  return encostar([...resto.slice(0, i), c, ...resto.slice(i)]);
}

// ── Texto das legendas ──

const normal = (s: string) =>
  s
    .toLocaleLowerCase("pt-PT")
    .normalize("NFD")
    .replace(/[^\p{L}\p{N}]/gu, "");

/**
 * Distribui o texto novo de uma legenda pelas palavras que já lá estavam (`antigas`), para cada uma manter o seu tempo.
 * As palavras que não mudaram ficam no sítio; as que se acrescentam juntam-se à vizinha; as que se tiram ficam vazias.
 */
export function distribuir(antigas: string[], texto: string): string[] {
  const novas = texto.split(/\s+/).filter(Boolean);
  if (novas.length === antigas.length && antigas.every((a) => !/\s/.test(a))) return novas;
  const velhas = antigas.flatMap((a, dono) => a.split(/\s+/).filter(Boolean).map((t) => ({ t: normal(t), dono })));
  const n = novas.map(normal);
  // Maior sequência comum: quem não mudou.
  const m = Array.from({ length: velhas.length + 1 }, () => new Array<number>(n.length + 1).fill(0));
  for (let i = velhas.length - 1; i >= 0; i--)
    for (let j = n.length - 1; j >= 0; j--)
      m[i][j] = velhas[i].t === n[j] ? m[i + 1][j + 1] + 1 : Math.max(m[i + 1][j], m[i][j + 1]);
  const saida = antigas.map(() => [] as string[]);
  let i = 0;
  let j = 0;
  let ultimo = 0;
  while (i < velhas.length || j < n.length) {
    if (i < velhas.length && j < n.length && velhas[i].t === n[j]) {
      ultimo = velhas[i].dono;
      saida[ultimo].push(novas[j]);
      i++;
      j++;
      continue;
    }
    // Um troço que mudou: vai das palavras velhas i..i2 para as novas j..j2.
    let i2 = i;
    let j2 = j;
    while ((i2 < velhas.length || j2 < n.length) && !(i2 < velhas.length && j2 < n.length && velhas[i2].t === n[j2] && m[i2][j2] === m[i2 + 1][j2 + 1] + 1)) {
      if (j2 >= n.length || (i2 < velhas.length && m[i2 + 1][j2] >= m[i2][j2 + 1])) i2++;
      else j2++;
    }
    const donos = [...new Set(velhas.slice(i, i2).map((v) => v.dono))];
    novas.slice(j, j2).forEach((t, k) => {
      const dono = donos.length > 0 ? donos[Math.min(k, donos.length - 1)] : j === 0 && i2 < velhas.length ? velhas[i2].dono : ultimo;
      saida[dono].push(t);
    });
    if (donos.length > 0) ultimo = donos[donos.length - 1];
    i = i2;
    j = j2;
  }
  return saida.map((x) => x.join(" "));
}

export type TextoCorrigido = Projecto["legendas"]["textos"][number];
export interface Origem {
  bruto_id: string;
  inicio_ms: number;
  ouvido: string;
}

/**
 * As correcções com o texto novo de uma legenda. Uma palavra que volta a ser a que se ouviu não é correcção, mas se já lá estava fica escrita: é
 * por haver palavras escritas num plano que se sabe que é para se ouvir (`ia/voz.ts`).
 */
export function corrigirLegenda(textos: TextoCorrigido[], origens: Origem[], antigas: string[], texto: string): TextoCorrigido[] {
  const novas = distribuir(antigas, texto);
  const chave = (o: { bruto_id: string; inicio_ms: number }) => `${o.bruto_id}|${o.inicio_ms}`;
  const ja = new Set(textos.map(chave));
  const mudam = new Map(origens.map((o, i) => [chave(o), { o, texto: novas[i] }]));
  return [
    ...textos.filter((t) => !mudam.has(chave(t))),
    ...[...mudam.values()]
      .filter((x) => x.texto !== x.o.ouvido || ja.has(chave(x.o)))
      .map((x) => ({ bruto_id: x.o.bruto_id, inicio_ms: x.o.inicio_ms, ouvido: x.o.ouvido, texto: x.texto })),
  ];
}

/**
 * Depois de uma análise nova, volta a encaixar as correcções à mão nas palavras iguais mais próximas (até 0,5 s).
 * As que não encaixam saem, e devolvem-se para se avisar o Davi.
 */
export function reencaixarTextos(
  textos: TextoCorrigido[],
  antes: Projecto["corte"]["transcricoes"],
  depois: Projecto["corte"]["transcricoes"],
): { textos: TextoCorrigido[]; perdidas: TextoCorrigido[] } {
  const perdidas: TextoCorrigido[] = [];
  const ficam = textos.flatMap((c) => {
    const velha = antes.find((t) => t.bruto_id === c.bruto_id);
    const nova = depois.find((t) => t.bruto_id === c.bruto_id);
    // A mesma audição (o Claude só mexe no texto, não nos tempos), ou nada de novo sobre este bruto.
    if (!nova || !velha || velha.feita_em === nova.feita_em) return [c];
    const iguais = nova.palavras
      .filter((w) => normal(w.texto) === normal(c.ouvido) && Math.abs(w.inicio_ms - c.inicio_ms) <= 500)
      .sort((a, b) => Math.abs(a.inicio_ms - c.inicio_ms) - Math.abs(b.inicio_ms - c.inicio_ms));
    if (iguais.length === 0) {
      if (c.texto !== c.ouvido) perdidas.push(c);
      return [];
    }
    return [{ ...c, inicio_ms: iguais[0].inicio_ms }];
  });
  return { textos: ficam, perdidas };
}

// ── Desfazer e refazer ──

/** O que o desfazer guarda: só o que o Davi decide neste ecrã. */
export interface Fatia {
  clips: Clip[];
  editada: boolean;
  /** Cor avançada, luz e efeitos por clip. */
  imagem?: Imagem;
  textos: TextoCorrigido[];
  estados: Record<string, Sugestao["estado"]>;
  /** Inteiras: a montagem da IA cria algumas («hum») e refaz as que estavam por decidir. Ao desfazer, voltam as de antes; ao refazer, as dela. */
  sugestoes?: Sugestao[];
  /** Quem manda nos cortes e o que a música mudou neles (ecras/ritmo). */
  ritmo?: Pick<Projecto["ritmo"], "manda" | "encaixar" | "acertos">;
  /**
   * O resto do projecto, por área (`AREAS`). Num passo guardado só ficam as áreas que ele mudou: mexer na música ou na cor
   * fora do desfazer não estraga os passos de antes.
   */
  resto?: Partial<Record<string, unknown>>;
}

interface Area {
  ler: (p: Projecto) => unknown;
  por: (p: Projecto, valor: never) => Projecto;
}
const area = <T>(ler: (p: Projecto) => T, por: (p: Projecto, valor: T) => Projecto): Area => ({ ler, por });
const naFaixaDaMusica = (p: Projecto) => p.linha_do_tempo.faixas.find((f) => f.musica);
const naMusica = (p: Projecto, m: Partial<Musica>): Projecto => ({ ...p, linha_do_tempo: { ...p.linha_do_tempo, faixas: p.linha_do_tempo.faixas.map((f) => (f.musica ? { ...f, musica: { ...f.musica, ...m } } : f)) } });
/** Estas mudam por arrasto ou no separador delas. Se alguém lhes mexeu depois, ficam como estão, e o passo desfaz-se na mesma. */
const POR_ARRASTO = ["comeco", "entrada", "saida", "volume", "mudo", "titulo", "nome", "fecho", "texto_do_fecho", "estilo"];
/** O que o desfazer também repõe, quando se muda com `edicao.editar` ou `edicao.transformar`. */
const AREAS: Record<string, Area> = {
  batidas: area(
    ({ ritmo: r }) => r && { ficheiro: r.ficheiro, bpm: r.bpm, batidas_ms: r.batidas_ms, fortes_ms: r.fortes_ms },
    (p, x) => ({ ...p, ritmo: { ...p.ritmo, ...x } }),
  ),
  /** O que se contou nela a mais do que as batidas: muda com a música, e não com as batidas acertadas à mão. */
  partes: area(
    ({ ritmo: r }) => r && { compassos: r.compassos, pausas_ms: r.pausas_ms, entradas: r.entradas, remate: r.remate },
    (p, x) => ({ ...p, ritmo: { ...p.ritmo, ...x } }),
  ),
  /** Quem escolheu onde a música começa: vai com o início dela. */
  inicio: area((p) => p.ritmo?.inicio_por ?? null, (p, inicio_por) => ({ ...p, ritmo: { ...p.ritmo, inicio_por } })),
  receita: area(
    ({ ritmo: r }) => r && { receita_id: r.receita_id, visual: r.visual, origem: r.origem, licenca: r.licenca, certificado: r.certificado, feito_com_ia: r.feito_com_ia },
    (p, x) => ({ ...p, ritmo: { ...p.ritmo, ...x } }),
  ),
  // Onde ela começa conta à parte: muda sozinho quando os cortes mudam, e o volume e o resto mexem-se fora do desfazer.
  musica: area(
    (p) => { const f = naFaixaDaMusica(p); return f?.musica && { ...f, mudo: false, musica: { ...f.musica, inicio_no_ficheiro_ms: 0, entrada_ms: 0, saida_ms: 0, volume_db: 0 } }; },
    (p, x) => {
      const faixas = p.linha_do_tempo.faixas.filter((f) => !f.musica);
      const era = naFaixaDaMusica(p);
      const { inicio_no_ficheiro_ms = 0, entrada_ms = 1000, saida_ms = 2000, volume_db = -10 } = era?.musica ?? {};
      return { ...p, linha_do_tempo: { ...p.linha_do_tempo, faixas: x?.musica ? [...faixas, { ...x, mudo: era?.mudo ?? false, musica: { ...x.musica, inicio_no_ficheiro_ms, entrada_ms, saida_ms, volume_db } }] : faixas } };
    },
  ),
  comeco: area((p) => naFaixaDaMusica(p)?.musica?.inicio_no_ficheiro_ms ?? null, (p, ms) => naMusica(p, ms === null ? {} : { inicio_no_ficheiro_ms: ms })),
  entrada: area((p) => naFaixaDaMusica(p)?.musica?.entrada_ms ?? null, (p, ms) => naMusica(p, ms === null ? {} : { entrada_ms: ms })),
  saida: area((p) => naFaixaDaMusica(p)?.musica?.saida_ms ?? null, (p, ms) => naMusica(p, ms === null ? {} : { saida_ms: ms })),
  volume: area((p) => naFaixaDaMusica(p)?.musica?.volume_db ?? null, (p, db) => naMusica(p, db === null ? {} : { volume_db: db })),
  mudo: area((p) => naFaixaDaMusica(p)?.mudo ?? null, (p, mudo) => ({ ...p, linha_do_tempo: { ...p.linha_do_tempo, faixas: p.linha_do_tempo.faixas.map((f) => (f.musica && mudo !== null ? { ...f, mudo } : f)) } })),
  sons: area((p) => p.sons, (p, sons) => ({ ...p, sons })), // Envato
  // O desenho das peças não conta: faz-se sozinho a seguir, e refaz-se se o desfazer mudar o texto.
  pecas: area(
    (p) => (p.motion?.pecas ?? []).map((x) => ({ ...x, imagem: null, desenho: null })),
    (p, x) => ({ ...p, motion: { ...p.motion, pecas: x.map((n) => { const a = p.motion.pecas?.find((y) => y.id === n.id); return a && a.texto === n.texto && a.texto_2 === n.texto_2 && a.cor === n.cor ? { ...n, imagem: a.imagem, desenho: a.desenho } : n; }) } }),
  ),
  // O desenho fica: é por ele que se sabe que a montagem já o tinha posto, e que quem desfez não o quer outra vez.
  titulo: area(
    (p) => p.motion?.abertura && { ...p.motion.abertura, imagem: null, desenho: null },
    (p, x) => (x ? { ...p, motion: { ...p.motion, abertura: { ...x, imagem: p.motion.abertura.imagem, desenho: p.motion.abertura.desenho } } } : p),
  ),
  nome: area(
    (p) => p.motion?.nome && { ...p.motion.nome, imagem: null, desenho: null },
    (p, x) => (x ? { ...p, motion: { ...p.motion, nome: { ...x, imagem: p.motion.nome.imagem } } } : p),
  ),
  /** O cartão do fim: com ele muda o sítio onde a música acaba, e os dois desfazem-se juntos. */
  fecho: area(
    (p) => p.motion?.fecho && { ligado: p.motion.fecho.ligado, duracao_ms: p.motion.fecho.duracao_ms },
    (p, x) => (x ? { ...p, motion: { ...p.motion, fecho: { ...p.motion.fecho, ...x } } } : p),
  ),
  /** À parte do cartão: escrever nele depois de o ligar não pode impedir de o desligar. */
  texto_do_fecho: area(
    (p) => p.motion?.fecho && { texto: p.motion.fecho.texto, texto_2: p.motion.fecho.texto_2 },
    (p, x) => (x ? { ...p, motion: { ...p.motion, fecho: { ...p.motion.fecho, ...x } } } : p),
  ),
  // Afinar o tamanho a seguir não pode impedir de voltar a pôr as legendas que se tiraram.
  estilo: area(({ legendas: { estilo } }) => ({ ...estilo, ligadas: undefined }), (p, { ligadas: _, ...x }) => ({ ...p, legendas: { ...p.legendas, estilo: { ...p.legendas.estilo, ...x } } })),
  legendas: area((p) => p.legendas.estilo?.ligadas ?? true, (p, ligadas) => ({ ...p, legendas: { ...p.legendas, estilo: { ...p.legendas.estilo, ligadas } } })),
  gravacoes: area((p) => p.gravacoes, (p, gravacoes) => ({ ...p, gravacoes })), // várias câmaras
  objectivo: area((p) => p.objectivo, (p, objectivo) => ({ ...p, objectivo })), // olhos
  cadencia: area((p) => p.destino && { fps: p.destino.fps, por: p.cadencia_por ?? "" }, porCadencia), // imagem
  som: area((p) => p.som, (p, som) => ({ ...p, som })),
  imagem: area((p) => p.imagem, (p, imagem) => ({ ...p, imagem })),
  // olhos: as escolhas da IA e os cortes que só existem por causa delas (os outros repõem-se pelos `estados`).
  ia: area(
    (p) => ({ decisoes: p.ia?.decisoes ?? [], capitulos: p.ia?.capitulos ?? [], frases: p.ia?.frases ?? [], em_uso: p.ia?.em_uso ?? "", critica: p.ia?.critica ?? null, planos: p.corte.sugestoes.filter((s) => s.tipo === "plano") }),
    (p, x) => ({
      ...p,
      ia: { ...p.ia, decisoes: x.decisoes, capitulos: x.capitulos ?? p.ia.capitulos, frases: x.frases ?? p.ia.frases, em_uso: x.em_uso, critica: x.critica },
      corte: { ...p.corte, sugestoes: [...p.corte.sugestoes.filter((s) => s.tipo !== "plano"), ...x.planos] },
    }),
  ),
};
const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export interface Passo {
  nome: string;
  antes: Fatia;
  depois: Fatia;
}
export interface Historico {
  feitos: Passo[];
  desfeitos: Passo[];
}
export const HISTORICO_VAZIO: Historico = { feitos: [], desfeitos: [] };
const MAXIMO_DE_PASSOS = 100;

export const fatiaDe = (p: Projecto): Fatia => ({
  clips: clipsDeVideo(p),
  editada: p.linha_do_tempo.editada_a_mao,
  imagem: p.imagem,
  textos: p.legendas.textos,
  estados: Object.fromEntries(p.corte.sugestoes.map((s) => [s.id, s.estado])),
  sugestoes: p.corte.sugestoes,
  ritmo: p.ritmo && { manda: p.ritmo.manda, encaixar: p.ritmo.encaixar, acertos: p.ritmo.acertos },
  resto: Object.fromEntries(Object.entries(AREAS).map(([nome, a]) => [nome, a.ler(p)])),
});

/** O mesmo objecto com as chaves por ordem, a qualquer fundura (o disco pode devolvê-las por outra). */
const ordenada = (x: unknown): unknown =>
  Array.isArray(x)
    ? x.map(ordenada)
    : x && typeof x === "object"
      ? Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, ordenada(v)])
      : x;

/** Compara pelo conteúdo (o projecto pode ter voltado do disco). As sugestões por decidir não contam: a análise refá-las. */
export function iguais(a: Fatia, b: Fatia): boolean {
  const chave = (f: Fatia) =>
    JSON.stringify([
      f.clips.map((c) => Object.entries(c).sort(([x], [y]) => (x < y ? -1 : 1))),
      f.editada,
      ordenada(f.imagem),
      f.textos.map((t) => [t.bruto_id, t.inicio_ms, t.texto]),
      Object.entries(f.estados).filter(([, e]) => e !== "pendente").sort(([x], [y]) => (x < y ? -1 : 1)),
      f.ritmo && [f.ritmo.manda, f.ritmo.encaixar, f.ritmo.acertos.map((a) => [a.clip_id, a.antes, a.depois])],
    ]);
  return chave(a) === chave(b) && Object.keys(a.resto ?? {}).every((k) => !(k in (b.resto ?? {})) || igual(a.resto?.[k], b.resto?.[k]));
}

export function porFatia(p: Projecto, f: Fatia): Projecto {
  let q = comClips(p, f.clips, f.editada);
  for (const [nome, valor] of Object.entries(f.resto ?? {})) q = AREAS[nome].por(q, valor as never);
  // Uma decidida que não havia nesta altura nasceu do passo que se desfaz. As que são da IA («plano») vão com a área dela.
  const nasceu = (s: Sugestao) => f.sugestoes && s.tipo !== "plano" && s.estado !== "pendente" && !(s.id in f.estados);
  const ficam = q.corte.sugestoes.filter((s) => !nasceu(s));
  // Uma por decidir que uma análise entretanto refez não se repete; e a de um bruto que já se tirou não volta.
  const jaCa = (s: Sugestao) => ficam.some((x) => x.id === s.id || (s.estado === "pendente" && x.tipo === s.tipo && x.bruto_id === s.bruto_id && x.inicio_ms < s.fim_ms && x.fim_ms > s.inicio_ms));
  const voltam = (f.sugestoes ?? []).filter((s) => s.tipo !== "plano" && !jaCa(s) && p.brutos.some((b) => b.id === s.bruto_id));
  return {
    ...q,
    ...(f.ritmo && { ritmo: { ...q.ritmo, ...f.ritmo } }),
    ...(f.imagem && { imagem: f.imagem }),
    legendas: { ...q.legendas, textos: f.textos },
    corte: { ...q.corte, sugestoes: [...ficam, ...voltam].map((s) => (f.estados[s.id] ? { ...s, estado: f.estados[s.id] } : s)) },
  };
}

export function registar(h: Historico, passo: Passo): Historico {
  if (iguais(passo.antes, passo.depois)) return h;
  const mudaram = Object.keys(AREAS).filter((k) => !igual(passo.antes.resto?.[k], passo.depois.resto?.[k]));
  const so = (f: Fatia): Fatia => ({ ...f, resto: Object.fromEntries(mudaram.map((k) => [k, f.resto?.[k]])) });
  passo = { ...passo, antes: so(passo.antes), depois: so(passo.depois) };
  return { feitos: [...h.feitos, passo].slice(-MAXIMO_DE_PASSOS), desfeitos: [] };
}

/**
 * Anda um passo para trás ou para a frente. `null` se não há passo, ou se o projecto entretanto mudou por outro lado
 * (tirou-se um bruto, chegou uma análise): repor um estado antigo por cima disso estragava-o.
 */
export function andarNoHistorico(p: Projecto, h: Historico, sentido: "desfazer" | "refazer"): { p: Projecto; h: Historico; nome: string } | null {
  const passo = (sentido === "desfazer" ? h.feitos : h.desfeitos).slice(-1)[0] as Passo | undefined;
  if (!passo) return null;
  const [de, para] = sentido === "desfazer" ? [passo.depois, passo.antes] : [passo.antes, passo.depois];
  const agora = fatiaDe(p);
  const ficam = POR_ARRASTO.filter((k) => k in (de.resto ?? {}) && !igual(agora.resto?.[k], de.resto?.[k]));
  const sem = (f: Fatia): Fatia => ({ ...f, resto: Object.fromEntries(Object.entries(f.resto ?? {}).filter(([k]) => !ficam.includes(k))) });
  if (!iguais(agora, sem(de))) return null;
  return {
    p: porFatia(p, sem(para)),
    nome: passo.nome,
    h:
      sentido === "desfazer"
        ? { feitos: h.feitos.slice(0, -1), desfeitos: [...h.desfeitos, passo] }
        : { feitos: [...h.feitos, passo], desfeitos: h.desfeitos.slice(0, -1) },
  };
}
