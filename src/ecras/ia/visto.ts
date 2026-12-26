// O vídeo acabado está visto? Está bom? Só se diz «pronto» quando a IA o viu como está agora e não há nada por decidir. Só funções puras: quem
// o mostra à IA e corrige é `verECorrigir.ts`, e o que ela procura está em `src-tauri/src/ia/acabado.rs`.
import { imagensSeguidas, oQueSeVe } from "../camaras/camaras.ts";
import { clipsDeVideo, duracaoDoClip } from "../corte/edicao.ts";
import type { Clip, Defeito, ElementoMotion, Projecto, Visto } from "../corte/projecto";
import { imagemDoClip } from "../imagem/doClip.ts";
import { cobreOPlano, medidaDe, porMedir, tremeSemRemedio } from "../imagem/firme.ts";
import { clipDaPeca } from "../motion/sitio.ts";
import type { Ficha } from "./objectivos";
import { clipQueAbre } from "./publicidade.ts";

// ── Que vídeo é este ──

/** Quem escolheu, porquê, e os desenhos que se voltam a fazer a partir do mesmo texto: não muda a imagem. */
const NAO_SE_VE = new Set(["id", "clip_id", "por", "porque", "escolhido", "imagem", "desenho"]);

/** Sempre a mesma escrita para a mesma coisa: ao gravar e abrir, os campos por preencher aparecem ou desaparecem. */
function limpo(x: unknown): unknown {
  if (Array.isArray(x)) {
    const v = x.map((y) => limpo(y) ?? 0);
    return v.some((y) => y !== 0) ? v : undefined;
  }
  if (x && typeof x === "object") {
    const v = Object.entries(x).filter(([k]) => !NAO_SE_VE.has(k)).map(([k, y]) => [k, limpo(y)] as const).filter(([, y]) => y !== undefined);
    return v.length > 0 ? Object.fromEntries(v.sort(([a], [b]) => (a < b ? -1 : 1))) : undefined;
  }
  return x || undefined;
}

/** Um número curto para um texto comprido (FNV-1a, duas vezes). Não é segredo nenhum: só se compara. */
function resumo(t: string): string {
  return [0x811c9dc5, 0x1234567].map((s) => {
    let h = s;
    for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 0x01000193);
    return (h >>> 0).toString(16).padStart(8, "0");
  }).join("");
}

/** O que se vê neste plano, esteja onde estiver no vídeo. */
function imagemDele(p: Projecto, c: Clip) {
  const i = imagemDoClip(p, c.id);
  return [
    c.bruto_id, c.camara, c.entrada_ms, c.saida_ms, c.velocidade, c.cor,
    i && { ...i, estabilizar: i.estabilizar?.ligada ? i.estabilizar.forca : null, camadas: i.camadas.filter((x) => x.ligada) },
    (p.imagem.transicoes ?? []).find((t) => t.clip_id === c.id),
    ...(c.por_cima ? [[c.por_cima.bruto_id, c.por_cima.inicio_ms]] : []),
  ];
}
/** O que está escrito por cima deste plano. */
const escritas = (p: Projecto, c: Clip) => (p.motion.pecas ?? []).filter((x) => x.ligado && clipDaPeca(p, x)?.id === c.id);
const ligado = (e: ElementoMotion | undefined) => (e?.ligado ? e : null);
const escreve = (x: unknown) => resumo(JSON.stringify(limpo(x)) ?? "");

/** O que se vê no vídeo, num resumo que só muda se a imagem mudar. A música e o som não contam. */
export function edicaoDoVideo(p: Projecto): string {
  const { abertura, nome, fecho, marca, pecas } = p.motion;
  return resumo(JSON.stringify(limpo([
    [p.destino.largura, p.destino.altura],
    clipsDeVideo(p).map((c) => imagemDele(p, c)),
    p.imagem.acabamento,
    [abertura, nome, fecho, marca, ...(pecas ?? [])].map(ligado),
    p.legendas.blocos.length > 0 ? [p.legendas.estilo, p.legendas.blocos.map((b) => [b.inicio_ms, b.fim_ms, b.texto])] : null,
  ])));
}

/** O vídeo aos bocados: cada plano com o que está escrito por cima dele, e o que é de todos. */
export function porPlanos(p: Projecto): { planos: string[]; resto: string } {
  const { abertura, nome, fecho, marca } = p.motion;
  const { blocos, estilo } = p.legendas;
  const legenda = (c: Clip) => blocos.filter((b) => (b.inicio_ms + b.fim_ms) / 2 >= c.posicao_ms && (b.inicio_ms + b.fim_ms) / 2 < c.posicao_ms + duracaoDoClip(c)).map((b) => b.texto);
  return {
    planos: clipsDeVideo(p).map((c) => escreve([imagemDele(p, c), escritas(p, c), legenda(c)])),
    resto: escreve([[p.destino.largura, p.destino.altura], p.imagem.acabamento, [abertura, nome, fecho, marca].map(ligado), blocos.length > 0 ? estilo : null]),
  };
}

/** Os planos que mudaram desde que a IA viu o vídeo; `null` = tem de o ver todo. Tirar ou trocar a ordem não obriga a ver outra vez. */
export function porVer(p: Projecto): string[] | null {
  const v = p.ia.visto;
  if (!v?.planos || v.estado === "nao_visto") return null;
  const agora = porPlanos(p);
  if (agora.resto !== (v.resto ?? "")) return null;
  const falta = clipsDeVideo(p).filter((_, k) => !v.planos!.includes(agora.planos[k])).map((c) => c.id);
  return falta.length < agora.planos.length ? falta : null;
}

// ── Os defeitos ──

const emComum = (a: [number, number], b: [number, number]) => Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]));
type DeUmBruto = { bruto_id: string; inicio_ms: number; fim_ms: number };
/**
 * O clip em que se vê a maior parte deste trecho; um trecho maior do que o clip conta se o enche a meio. O recorte que abre o vídeo está
 * por cima de um bocado de outro plano: o que é dele é só dele, e o do plano não lhe toca. Com `imagem`, conta o que se vê: tapado ou
 * trocado o plano, o defeito já lá não está.
 */
function clipDoTrecho(p: Projecto, d: { clip_id: string; trecho: DeUmBruto; imagem?: DeUmBruto }): Clip | undefined {
  const { clip_id, imagem, trecho } = d;
  const t = imagem ?? trecho;
  const aberturas = p.ia.decisoes.flatMap((x) => (x.abre ? [x.abre.clip_id] : []));
  const em = (c: Clip) => (c.bruto_id === t.bruto_id ? emComum([c.entrada_ms, c.saida_ms], [t.inicio_ms, t.fim_ms]) : 0);
  return clipsDeVideo(p)
    .filter((c) => (aberturas.includes(c.id) || aberturas.includes(clip_id) ? c.id === clip_id : true))
    .map((c) => ({ c, visto: noQueEsta(p, c, d) }))
    .filter(({ visto }) => em(visto) > 0 && 2 * em(visto) >= Math.min(t.fim_ms - t.inicio_ms, visto.saida_ms - visto.entrada_ms))
    .sort((a, b) => em(b.visto) - em(a.visto))[0]?.c;
}
/** O defeito é da imagem que se vê neste plano, ou do plano (a frase, e os projectos de antes). */
const noQueEsta = (p: Projecto, c: Clip, d: { imagem?: DeUmBruto }): Clip => (d.imagem ? oQueSeVe(p, c) : c);

/** Onde se vê este defeito no vídeo de agora, em ms; `null` = já lá não está. */
export function ondeSeVe(p: Projecto, d: Defeito): number | null {
  const c = clipDoTrecho(p, d);
  if (!c) return null;
  // Saiu o outro: já não repete nada.
  if (d.tipo === "repetido" && d.outro && !clipDoTrecho(p, { clip_id: "", trecho: d.outro, imagem: d.imagem && d.outro })) return null;
  if (d.tipo === "frase") {
    const pecas = escritas(p, c);
    const outras = p.legendas.blocos.length > 0 || p.motion.abertura.ligado || p.motion.nome.ligado;
    // Já se tirou a frase; se ela voltou («Desfazer»), o defeito também.
    if (d.estado === "corrigido" ? !pecas.some((x) => x.por === "ia") : pecas.length === 0 && !outras) return null;
  }
  const visto = noQueEsta(p, c, d);
  return Math.round(c.posicao_ms + Math.max(0, (d.imagem ?? d.trecho).inicio_ms - visto.entrada_ms) / visto.velocidade);
}

export interface PorDecidir {
  d: Defeito;
  /** Em que plano e em que momento do vídeo de agora. */
  clip_id: string;
  aos_ms: number;
}

/** O que está mal e ainda ninguém decidiu. Uma correcção desfeita volta a contar. */
export function porDecidir(p: Projecto): PorDecidir[] {
  const v = (p.ia.visto?.defeitos ?? []).filter((d) => d.estado !== "aceite").flatMap((d): PorDecidir[] => {
    const clip = clipDoTrecho(p, d);
    const aos_ms = ondeSeVe(p, d);
    return clip && aos_ms !== null ? [{ d, clip_id: clip.id, aos_ms }] : [];
  });
  // O mesmo defeito no mesmo plano diz-se uma vez.
  return v.filter((x, i) => v.findIndex((y) => y.clip_id === x.clip_id && y.d.tipo === x.d.tipo) === i).sort((a, b) => a.aos_ms - b.aos_ms);
}

export interface Juizo {
  estado: "bom" | "mau" | "nao_visto";
  titulo: string;
  /** Porque é que ninguém o viu; vazio nos outros. */
  porque: string;
  /** Os planos que mudaram depois de a IA ver o vídeo, quando só faltam esses. */
  so?: string[];
  porDecidir: PorDecidir[];
}

/** O que se pode dizer deste vídeo sem mentir. `null` = o objectivo não pede que a IA o veja: fica como sempre foi. */
export function juizo(p: Projecto, ficha: Pick<Ficha, "ver_no_fim">, hoje = new Date()): Juizo | null {
  if (!ficha.ver_no_fim || clipsDeVideo(p).length === 0) return null;
  const v = p.ia.visto;
  const faltam = porDecidir(p);
  if (faltam.length > 0 && v?.estado !== "nao_visto") {
    const n = new Set(faltam.map((x) => x.clip_id)).size;
    return { estado: "mau", titulo: n === 1 ? "Falta decidir 1 plano" : `Falta decidir ${n} planos`, porque: "", porDecidir: faltam };
  }
  const nao = (porque: string): Juizo => ({ estado: "nao_visto", titulo: "Ninguém viu o vídeo acabado", porque, porDecidir: faltam });
  if (!v) return nao("");
  // «Hoje já se gastou o limite» só é verdade nesse dia.
  if (v.estado === "nao_visto") return nao(v.visto_em.slice(0, 10) === hoje.toISOString().slice(0, 10) ? v.porque : "Da última vez a IA não o conseguiu ver");
  if (v.edicao !== edicaoDoVideo(p)) {
    const so = porVer(p);
    if (!so) return nao("O vídeo mudou depois de a IA o ver");
    if (so.length > 0) return { estado: "nao_visto", titulo: so.length === 1 ? "Falta a IA ver 1 plano que mudou" : `Falta a IA ver ${so.length} planos que mudaram`, porque: "", so, porDecidir: faltam };
  }
  return { estado: "bom", titulo: "O vídeo está pronto", porque: "", porDecidir: [] };
}

/** O que a IA corrigiu sozinha no vídeo e continua corrigido. */
export const corrigidos = (p: Projecto): Defeito[] => (p.ia.visto?.defeitos ?? []).filter((d) => d.estado === "corrigido" && ondeSeVe(p, d) === null);

/** O Davi já respondeu pelo que se vê neste plano, ou ainda se lhe está a perguntar. */
export const jaSePergunta = (p: Projecto, clip_id: string): boolean =>
  (p.ia.visto?.defeitos ?? []).some((d) => d.tipo !== "frase" && ondeSeVe(p, d) !== null && clipDoTrecho(p, d)?.id === clip_id);

/** «Está bom assim»: quem tem a palavra final é o Davi. */
export const aceitar = (p: Projecto, ids: string[]): Projecto =>
  p.ia.visto ? { ...p, ia: { ...p.ia, visto: { ...p.ia.visto, defeitos: p.ia.visto.defeitos.map((d) => (ids.includes(d.id) ? { ...d, estado: "aceite" } : d)) } } } : p;

const trechoDe = (c: Clip) => ({ bruto_id: c.bruto_id, inicio_ms: c.entrada_ms, fim_ms: c.saida_ms });
const TREME = "Parece tremer, e não percebi como o segurar";

/**
 * O que a IA tinha apontado, ninguém decidiu e continua à vista. Quando ela não responde, é o que se sabe destes planos: `null` = de todos.
 * O que é do computador fica de fora, porque ele volta a dizê-lo.
 */
export const deAntes = (p: Projecto, clips: string[] | null): Defeito[] =>
  porDecidir(p).filter(({ d, clip_id }) => d.estado === "" && !["por_medir", "mal_filmado"].includes(d.tipo) && d.o_que !== TREME && (clips === null || clips.includes(clip_id))).map(({ d, clip_id, aos_ms }) => ({ ...d, clip_id, aos_ms }));

/** O que o computador já sabe e a IA não vê em imagens paradas: planos a tremer, por medir, ou chumbados antes de montar. */
export function doComputador(p: Projecto, daIa: Defeito[], novoId: () => string): Defeito[] {
  const daImagem = (c: Clip) => daIa.some((d) => d.clip_id === c.id && d.tipo !== "frase");
  const malFilmados = (p.ia.visto?.defeitos ?? []).flatMap((d) => {
    const c = d.tipo === "mal_filmado" ? clipDoTrecho(p, d) : undefined;
    return c && !daImagem(c) ? [{ ...d, clip_id: c.id, aos_ms: ondeSeVe(p, d) ?? 0 }] : [];
  });
  const tremem = porMedir(p, imagensSeguidas(p)).flatMap(({ clips: [clip], visto }): Defeito[] => {
    const e = medidaDe(imagemDoClip(p, clip.id), visto);
    const medido = e !== null && cobreOPlano(e, visto);
    if (daImagem(clip) || (medido && !tremeSemRemedio(e))) return [];
    return [{
      id: novoId(), tipo: medido ? "a_tremer" : "por_medir", aos_ms: clip.posicao_ms, clip_id: clip.id,
      trecho: trechoDe(clip), imagem: trechoDe(oQueSeVe(p, clip)),
      o_que: medido ? TREME : "Não consegui medir se treme", estado: "",
    }];
  });
  return [...malFilmados, ...tremem];
}

/**
 * Os defeitos novos, com o que o Davi já tinha dito destes planos. O que ele aceitou fica aceite; e num plano em que ele aceitou ou desfez
 * alguma coisa não se volta a mexer: `aCorrigir` são só os outros.
 */
export function comoAntes(p: Projecto, novos: Defeito[]): { defeitos: Defeito[]; aCorrigir: Defeito[] } {
  const ditos = (p.ia.visto?.defeitos ?? []).filter((d) => d.estado === "aceite" || (d.estado === "corrigido" && ondeSeVe(p, d) !== null));
  const mesmo = (a: Defeito, b: Defeito) => clipDoTrecho(p, a)?.id === b.clip_id && (a.tipo === "frase") === (b.tipo === "frase");
  const defeitos = novos.map((d) => (ditos.some((x) => x.estado === "aceite" && x.tipo === d.tipo && mesmo(x, d)) ? { ...d, estado: "aceite" } : d));
  // O que ele disse guarda-se, mesmo que desta vez a IA não repare: desfazer uma correcção é escolher aquele plano.
  const dele = ditos.flatMap((x): Defeito[] => {
    const agora = defeitos.filter((d) => mesmo(x, d));
    if (x.estado === "aceite") return agora.some((d) => d.tipo === x.tipo) ? [] : [x];
    return [agora.length > 0 ? x : { ...x, estado: "aceite" }];
  });
  return { defeitos: [...defeitos, ...dele], aCorrigir: defeitos.filter((d) => d.estado === "" && !ditos.some((x) => mesmo(x, d))) };
}

/** Os planos que a IA ainda não viu como estão: com imagens novas, ou com outra coisa escrita. Tirar não obriga a ver outra vez. */
export function mudados(antes: Projecto, depois: Projecto): string[] {
  /** Menos do que isto a mais numa ponta é a música a acertar o corte. */
  const FOLGA_MS = 150;
  const velhos = clipsDeVideo(antes).map((c) => oQueSeVe(antes, c));
  // O recorte que abre mostra outra coisa do que o plano de onde sai: só se compara com ele próprio.
  const abre = [clipQueAbre(antes), clipQueAbre(depois)];
  const comparam = (a: Clip, b: Clip) => a.id === b.id || !(abre.includes(a.id) || abre.includes(b.id));
  const comum = (a: Clip, b: Clip) => (a.bruto_id === b.bruto_id && comparam(a, b) ? emComum([a.entrada_ms, a.saida_ms], [b.entrada_ms, b.saida_ms]) : 0);
  return clipsDeVideo(depois)
    .filter((k) => {
      const c = oQueSeVe(depois, k);
      const era = velhos.filter((x) => comum(x, c) > 0).sort((a, b) => comum(b, c) - comum(a, c))[0];
      if (!era || c.saida_ms - c.entrada_ms - comum(era, c) >= FOLGA_MS) return true;
      const lia = escritas(antes, era).map((x) => x.texto);
      return escritas(depois, c).some((x) => !lia.includes(x.texto));
    })
    .map((c) => c.id);
}

export const comVisto = (p: Projecto, visto: Visto): Projecto => ({ ...p, ia: { ...p.ia, visto } });
