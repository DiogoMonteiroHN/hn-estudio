// O que o clique escolhe sozinho pelo objectivo do vídeo e pela maneira como foi filmado: a receita e a música antes de montar; a voz
// limpa, o título, o nome de quem fala e as partes com nome depois. Só funções puras; quem as chama é montarPeca.ts e acabarOVideo.ts.
// Nada disto toca no que alguém já escolheu.
import { clipsDeVideo, duracaoDoClip } from "../corte/edicao.ts";
import type { ElementoMotion, PecaDoMotion, Percebido, Projecto } from "../corte/projecto";
import { comPecas, novaPeca, pecasNoVideo, proporPecas } from "../motion/pecas.ts";
import { vistoEm } from "../imagem/assunto.ts";
import { MINIMO_MS, semTituloDesde } from "../motion/tempos.ts";
import { propostaPara, somPorTocar } from "../ritmo/objectivos.ts";
import { musicaDe } from "../ritmo/ritmo.ts";
import { ePublicidade } from "../imagem/acabamento.ts";
import type { Ficha } from "./objectivos.ts";
import { alguemExplica } from "./publicidade.ts";
import { explica } from "./voz.ts";

// ── Antes de montar ──

/** O mesmo que em `ia/publicidade.rs`: menos do que isto dito não é uma explicação. */
const VOZ_PALAVRAS = 10;
/** Como se filma quem fala para quem vê. Nos outros ficheiros a voz pode ser de quem está atrás da câmara. */
const FALA_SE = new Set(["para_a_camara", "conversa", "sala", "ecra", "ja_montado"]);

/** Há no material alguém a falar para quem vê o vídeo: diante da câmara, ou a explicar atrás dela. */
export function haVoz(p: Projecto): boolean {
  return p.corte.transcricoes.some((t) => {
    if (t.palavras.length < VOZ_PALAVRAS) return false;
    const como = p.ia.percebido?.brutos.find((b) => b.bruto_id === t.bruto_id)?.como;
    if (como && FALA_SE.has(como)) return true;
    return explica(p, t.bruto_id) || p.legendas.textos.some((x) => x.bruto_id === t.bruto_id);
  });
}

/** Sem ninguém a falar, estes montam-se pela música; com alguém a falar, os segundos deixam de ser só música. */
const PELA_MUSICA: Record<string, string> = { tecnica: "casa-so-o-resultado", falar: "casa-ao-ritmo", promocao: "casa-ao-ritmo", aviso: "casa-ao-ritmo", outro: "casa-ao-ritmo" };
const COM_VOZ: Record<string, string> = { evento: "casa-passo-a-passo", humor: "casa-passo-a-passo", outro: "casa-a-voz-primeiro" };

/** A receita com que se monta, ou `null` se fica como está: já se escolheu uma, mexeu-se no ritmo, ou é um anúncio, que tem regras suas. */
export function receitaParaMontar(p: Projecto): string | null {
  const r = p.ritmo;
  const codigo = p.objectivo.codigo || "outro";
  if (codigo === "produto" || r.receita_id || r.manda !== "misto" || r.visual.cor || r.visual.imagem) return null;
  return (haVoz(p) ? COM_VOZ : PELA_MUSICA)[codigo] ?? propostaPara(p)?.receita ?? null;
}

/** O que se sabe de uma música guardada (`ItemDaBiblioteca`, em ritmo/api.ts). */
export interface MusicaGuardada {
  caminho: string;
  tipo: string;
  duracao_ms: number;
  licenca: string | null;
  por_perguntar: boolean;
  existe: boolean;
  entrou_em: string;
  contagem: unknown;
}
/** Menos do que isto repete-se a meio de um vídeo curto. */
const MUSICA_CURTA_MS = 30_000;

/**
 * Um vídeo em que ninguém fala não vive sem música. Sem nenhuma escolhida, serve a última que entrou na biblioteca com a licença escrita; sem
 * licença, ou por perguntar de onde veio, nunca.
 */
export function musicaParaMontar(p: Projecto, guardadas: MusicaGuardada[]): MusicaGuardada | null {
  // Um vídeo que já vem montado traz a música dele.
  const jaMontado = p.ia.percebido?.brutos.some((x) => x.como === "ja_montado" && p.brutos.find((b) => b.id === x.bruto_id)?.media.audio);
  if (musicaDe(p) || haVoz(p) || jaMontado || ["aula", "testemunho"].includes(p.objectivo.codigo)) return null;
  const servem = guardadas.filter((x) => x.tipo === "musica" && x.existe && !x.por_perguntar && x.licenca?.trim() && x.duracao_ms >= MUSICA_CURTA_MS);
  return servem.sort((a, b) => Number(b.contagem !== null) - Number(a.contagem !== null) || b.entrou_em.localeCompare(a.entrou_em))[0] ?? null;
}

// ── A voz ──

/** Os brutos em que se ouve falar no que ficou no vídeo. */
export function brutosComVoz(p: Projecto): string[] {
  const clips = clipsDeVideo(p);
  return p.corte.transcricoes.filter((t) => t.palavras.some((w) => clips.some((c) => c.bruto_id === t.bruto_id && w.inicio_ms < c.saida_ms && w.fim_ms > c.entrada_ms))).map((t) => t.bruto_id);
}
export const vozPorLimpar = (p: Projecto): boolean => somPorTocar(p) && alguemExplica(p);
/** `ruidosa`: a sala está perto da voz. Num evento ou numa graça o que se ouve à volta faz parte: limpa-se sempre pouco. */
export const comVozLimpa = (p: Projecto, ruidosa: boolean): Projecto =>
  vozPorLimpar(p) ? { ...p, som: { ...p.som, limpar: ruidosa && !["evento", "humor"].includes(p.objectivo.codigo) ? "muito" : "pouco", realcar: true } } : p;

// ── O título ──

const vazio = (e: ElementoMotion) => !e.ligado && e.desenho === null && e.imagem === null && e.texto.trim() === "";
/** Lê-se a uns 17 letras por segundo; menos do que 2,5 s passa sem se dar por ele. */
const LETRA_MS = 60;
const TITULO_MS: [number, number] = [2500, 4000];
export const paraLerOTitulo = (texto: string) => Math.min(TITULO_MS[1], Math.max(TITULO_MS[0], 600 + texto.replaceAll("*", "").length * LETRA_MS));

/** O título que a IA encontrou no que se disse ou escreveu, por cima dos primeiros segundos. Um anúncio não leva: abre no produto e tem as frases dele. */
export function comTitulo(p: Projecto): Projecto {
  // Num vídeo curto o título já se escolheu com ele à vista. Se acaba em «…», é só o princípio do que se diz.
  const escolhido = p.origem && !p.peca.titulo.endsWith("…") ? p.peca.titulo.trim() : "";
  const texto = escolhido || (p.ia.percebido?.titulo.trim() ?? "");
  if (!texto || !(p.origem || propostaPara(p)?.titulo) || !vazio(p.motion.abertura) || ePublicidade(p)) return p;
  const total = clipsDeVideo(p).reduce((t, c) => t + duracaoDoClip(c), 0);
  const duracao_ms = paraLerOTitulo(texto);
  // Num vídeo de poucos segundos o título não pode ser o vídeo todo.
  if (total < 2 * duracao_ms) return p;
  return { ...p, motion: { ...p.motion, abertura: { ...p.motion.abertura, ligado: true, texto, inicio_ms: 0, duracao_ms } } };
}

// ── O nome de quem fala ──

const NOME_MS = 3500;
/** Menos do que isto não chega para ler quem é. */
const NOME_MINIMO_MS = 2200;
/** Espera que quem vê olhe primeiro para a cara. */
const DEPOIS_DE_ENTRAR_MS = 400;

/**
 * O nome e o que faz cada pessoa, na primeira vez que fala no vídeo e depois do título. Os que alguém escreveu, corrigiu ou tirou ficam como
 * estão; os que a montagem tinha posto trocam-se pelos de agora.
 */
export function comNomes(p: Projecto, novoId: () => string): Projecto {
  const pecas = p.motion.pecas ?? [];
  const minhas = pecas.filter((x) => !(x.tipo === "nome" && x.por === "ia"));
  const base = minhas.length === pecas.length ? p : comPecas(p, minhas);
  if (!propostaPara(p)?.nome || p.motion.nome.ligado || ePublicidade(p)) return base;
  const livreDe = semTituloDesde(p);
  const clips = clipsDeVideo(p);
  const nomes = minhas.filter((x) => x.tipo === "nome");
  const ditos = new Set(nomes.map((x) => x.texto.trim().toLocaleLowerCase("pt-PT")));
  // Só se guarda uma pessoa por ficheiro (`ia/perceber.rs`): um nome escrito nesse ficheiro é o dela corrigido, e o errado não volta.
  const novas = (p.ia.percebido?.pessoas ?? []).flatMap((quem): PecaDoMotion[] => {
    if (ditos.has(quem.nome.trim().toLocaleLowerCase("pt-PT")) || nomes.some((x) => x.bruto_id === quem.bruto_id)) return [];
    const palavras = p.corte.transcricoes.find((t) => t.bruto_id === quem.bruto_id)?.palavras ?? [];
    for (const [k, c] of clips.entries()) {
      // Com outro plano por cima, ouve-se a pessoa mas não se vê.
      if (c.bruto_id !== quem.bruto_id || c.por_cima || !palavras.some((w) => w.inicio_ms < c.saida_ms && w.fim_ms > c.entrada_ms)) continue;
      const quando = Math.max(c.posicao_ms + DEPOIS_DE_ENTRAR_MS, livreDe);
      const outro = clips.findIndex((y, i) => i > k && (y.bruto_id !== c.bruto_id || Boolean(y.por_cima)));
      const ate = (clips[outro < 0 ? clips.length : outro] ?? { posicao_ms: Infinity }).posicao_ms;
      const fim = Math.min(ate, clips[clips.length - 1].posicao_ms + duracaoDoClip(clips[clips.length - 1]));
      // Um corte a meio da mesma fala não tira o nome: conta até se deixar de ver a pessoa. Mas começa neste clip.
      if (quando >= c.posicao_ms + duracaoDoClip(c) || fim - quando < NOME_MINIMO_MS) continue;
      const no_bruto_ms = Math.round(c.entrada_ms + (quando - c.posicao_ms) * c.velocidade);
      return [{ ...novaPeca({ tipo: "nome", bruto_id: c.bruto_id, no_bruto_ms, texto: quem.nome }, "ia", novoId()), texto_2: quem.funcao, duracao_ms: Math.min(NOME_MS, fim - quando) }];
    }
    return [];
  });
  return novas.length === 0 ? base : comPecas(base, [...minhas, ...novas]);
}

// ── As partes com nome ──

/**
 * Os capítulos de uma aula, e os passos de uma técnica que se ouviram ou que são um gesto que se reconhece de o ver (limar, pintar a pétala). O
 * nome de um produto que ninguém disse continua a pedir confirmação: com o nome errado, ensina mal. Os que a montagem tinha posto trocam-se pelos
 * de agora, a não ser que alguém tenha mexido num: então ficam todos como estão, que a ordem deles já é dessa pessoa.
 */
export function comPartes(p: Projecto, novoId: () => string): { projecto: Projecto; postas: PecaDoMotion["tipo"] | null; porConfirmar: number } {
  const daParte = (x: Pick<PecaDoMotion, "tipo">) => x.tipo === "capitulo" || x.tipo === "passo";
  const pecas = p.motion.pecas ?? [];
  const minhas = pecas.filter((x) => !(daParte(x) && x.por === "ia"));
  if (!ePublicidade(p) && minhas.some(daParte)) return { projecto: p, postas: null, porConfirmar: 0 };
  const base = minhas.length === pecas.length ? p : comPecas(p, minhas);
  if (ePublicidade(p)) return { projecto: base, postas: null, porConfirmar: 0 };
  const v = proporPecas(base).filter(daParte);
  if (v.length < 2) return { projecto: base, postas: null, porConfirmar: 0 };
  const certas = v.filter((x) => x.tipo === "capitulo" || x.de === "fala" || x.de === "gesto");
  const porConfirmar = v.length - certas.length;
  if (certas.length < 2) return { projecto: base, postas: null, porConfirmar: v.length };
  const com = comPecas(base, [...minhas, ...certas.map(({ de: _, ...s }) => novaPeca(s, "ia", novoId()))]);
  if (v[0].tipo !== "passo") return { projecto: com, postas: v[0].tipo, porConfirmar };
  // O nome de um gesto não fica por cima do que já é outra coisa: o resultado, ou quem explica.
  const clips = clipsDeVideo(com);
  const acaba = new Map(pecasNoVideo(com).map((x) => [x.peca.id, (clips.find((c) => c.posicao_ms > x.inicio_ms && vistoEm(com, c)?.papel !== "processo")?.posicao_ms ?? Infinity) - x.inicio_ms]));
  const pecasCertas = com.motion.pecas!.map((x) => (x.tipo === "passo" && x.por === "ia" ? { ...x, duracao_ms: Math.min(x.duracao_ms, acaba.get(x.id) ?? Infinity) } : x));
  return { projecto: comPecas(com, pecasCertas), postas: "passo", porConfirmar };
}

/** Quantas peças destas ficaram mesmo à vista. */
export const quantasSeVeem = (p: Projecto, tipo: PecaDoMotion["tipo"]): number => pecasNoVideo(p).filter((x) => x.peca.tipo === tipo && x.fim_ms - x.inicio_ms >= MINIMO_MS).length;

// ── O cartão do fim ──

/** Olha-se para o logótipo, e depois lê-se: o mesmo que se dá a uma frase (`ler_ms`, em `ia/publicidade.rs`). */
const ANTES_DE_LER_MS = 1200;
const CARTAO_MS: [number, number] = [2000, 6000];
export const paraLerOCartao = (texto: string, texto_2: string) => Math.min(CARTAO_MS[1], Math.max(CARTAO_MS[0], ANTES_DE_LER_MS + (texto.length + texto_2.length) * LETRA_MS));

/** A data, o local e a inscrição, num vídeo que tem de os dizer, com o tempo de os ler. Num cartão só com a marca não muda nada. */
export function oQueDizOFecho(p: Projecto, ficha: Pick<Ficha, "precisa">): Pick<ElementoMotion, "texto" | "texto_2" | "duracao_ms"> | null {
  const linhas = (ficha.precisa.length > 0 ? (p.ia.percebido?.cartao ?? []) : []).map((x) => x[0].toLocaleUpperCase("pt-PT") + x.slice(1));
  if (linhas.length === 0) return null;
  // «Inscreve-te no link da bio» é a própria chamada: não se diz «Inscreve-te» outra vez por baixo.
  const chamada = propostaPara(p)?.fecho ?? "";
  const dela = chamada ? linhas.find((x) => x.toLocaleLowerCase("pt-PT").startsWith(chamada.toLocaleLowerCase("pt-PT"))) : undefined;
  const texto = linhas.filter((x) => x !== dela).join(" · ");
  const texto_2 = dela ?? chamada;
  return { texto, texto_2, duracao_ms: paraLerOCartao(texto, texto_2) };
}

// ── O que a IA percebeu agora ──

const APAGADO = { ligado: false, texto: "", texto_2: "", imagem: null, desenho: null };

/**
 * Guarda o que a IA percebeu. O título e o cartão do fim que a montagem escreveu com o que ela tinha percebido antes passam a dizer o de agora: no Hub
 * pode ter mudado a data. Muda só o texto, e já: se a montagem parar a meio, o vídeo não fica sem eles, e um que alguém desligou continua desligado.
 * Os que alguém escreveu ou mudou ficam.
 */
export function comPercebido(p: Projecto, percebido: Percebido, ficha: Pick<Ficha, "precisa">): Projecto {
  const q = { ...p, ia: { ...p.ia, percebido } };
  if (!p.ia.percebido) return q;
  let { abertura, fecho } = p.motion;
  const [tituloDantes, titulo] = [p.ia.percebido.titulo.trim(), percebido.titulo.trim()];
  if (tituloDantes && titulo !== tituloDantes && abertura.texto === tituloDantes) {
    const duracao_ms = abertura.duracao_ms === paraLerOTitulo(tituloDantes) ? paraLerOTitulo(titulo) : abertura.duracao_ms;
    if (titulo) abertura = { ...abertura, texto: titulo, duracao_ms, imagem: null, desenho: null };
    else if (abertura.ligado) abertura = { ...abertura, ...APAGADO };
  }
  // Sem data nem local para dizer, a montagem põe só a chamada.
  const chamada = propostaPara(p)?.fecho ?? "";
  const cartao = (x: Projecto) => oQueDizOFecho(x, ficha) ?? (chamada ? { texto: "", texto_2: chamada, duracao_ms: fecho.duracao_ms } : null);
  const oMesmo = (a: Pick<ElementoMotion, "texto" | "texto_2"> | null, b: Pick<ElementoMotion, "texto" | "texto_2"> | null) => a?.texto === b?.texto && a?.texto_2 === b?.texto_2;
  const [era, passa] = [cartao(p), cartao(q)];
  if (era && oMesmo(fecho, era) && !oMesmo(era, passa)) {
    if (passa) fecho = { ...fecho, ...passa, duracao_ms: ePublicidade(p) || fecho.duracao_ms !== era.duracao_ms ? fecho.duracao_ms : passa.duracao_ms, imagem: null, desenho: null };
    else if (fecho.ligado) fecho = { ...fecho, ...APAGADO, logo_id: null };
  }
  return abertura === p.motion.abertura && fecho === p.motion.fecho ? q : { ...q, motion: { ...q.motion, abertura, fecho } };
}
