// Ritmo · contas do ecrã sobre as batidas, sem React nem Tauri (testes/ritmo.test.ts). Contar as batidas e encaixar os
// cortes faz-se no Rust (src-tauri/src/ritmo/).
import { imagemDoPlano } from "../camaras/camaras.ts";
import { clipsDeVideo, duracaoDoClip } from "../corte/edicao.ts";
import type { Musica, Projecto, Ritmo, Traducao } from "../corte/projecto";

/** Um corte a menos disto de uma batida está na batida (meia imagem a 30 por segundo; igual em ritmo/encaixe.rs). */
export const NA_BATIDA_MS = 17;

export const musicaDe = (p: Projecto): Musica | null =>
  p.linha_do_tempo.faixas.find((f) => f.tipo === "audio" && f.musica)?.musica ?? null;

/** As batidas guardadas são as desta música? */
export const contadas = (p: Projecto): boolean => {
  const m = musicaDe(p);
  return m !== null && p.ritmo.ficheiro === m.caminho;
};

export interface Batida {
  /** Na linha do tempo. */
  ms: number;
  forte: boolean;
  /** Há um corte aqui. */
  corte: boolean;
}

export const totalDaLinha = (p: Projecto) => clipsDeVideo(p).reduce((t, c) => t + duracaoDoClip(c), 0);

/** As batidas que se ouvem até ao fim da linha do tempo. */
export function batidasNaLinha(p: Projecto): Batida[] {
  const m = musicaDe(p);
  if (!m || !contadas(p)) return [];
  const fortes = new Set(p.ritmo.fortes_ms);
  const total = totalDaLinha(p);
  const cortes = cortesDaLinha(p);
  return p.ritmo.batidas_ms
    .map((b) => ({ ms: b - m.inicio_no_ficheiro_ms, forte: fortes.has(b) }))
    .filter((b) => b.ms >= 0 && b.ms <= total + NA_BATIDA_MS)
    .map((b) => ({ ...b, corte: cortes.some((c) => Math.abs(c - b.ms) <= NA_BATIDA_MS) }));
}

/** Onde cada plano acaba, na linha do tempo (o último é o fecho). */
export function cortesDaLinha(p: Projecto): number[] {
  let t = 0;
  return clipsDeVideo(p).map((c) => (t += duracaoDoClip(c)));
}

/** Batidas por compasso: quantas há de uma forte à seguinte. */
export function compassoDe(r: Pick<Ritmo, "batidas_ms" | "fortes_ms">): number {
  if (r.fortes_ms.length < 2) return 4;
  const [a, b] = r.fortes_ms;
  return Math.max(1, r.batidas_ms.filter((x) => x >= a && x < b).length);
}

const comFortesDesde = (r: Ritmo, batidas_ms: number[], i: number, compasso: number): Ritmo => ({
  ...r,
  batidas_ms,
  fortes_ms: batidas_ms.filter((_, k) => k % compasso === i % compasso),
});

/** A contagem apanhou o dobro das batidas: fica uma em cada duas, a contar das fortes. */
export function metade(r: Ritmo): Ritmo {
  const i = Math.max(0, r.batidas_ms.indexOf(r.fortes_ms[0]));
  const c = compassoDe(r);
  const batidas = r.batidas_ms.filter((_, k) => k % 2 === i % 2);
  return { ...comFortesDesde(r, batidas, Math.max(0, batidas.indexOf(r.fortes_ms[0])), c), bpm: r.bpm && Math.round(r.bpm * 5) / 10 };
}

/** A contagem apanhou metade das batidas: junta-se uma a meio de cada duas. */
export function dobro(r: Ritmo): Ritmo {
  const c = compassoDe(r);
  const batidas = r.batidas_ms.flatMap((b, k) => (k + 1 < r.batidas_ms.length ? [b, Math.round((b + r.batidas_ms[k + 1]) / 2)] : [b]));
  return { ...comFortesDesde(r, batidas, Math.max(0, batidas.indexOf(r.fortes_ms[0])), c), bpm: r.bpm && Math.round(r.bpm * 20) / 10 };
}

/** «A forte é esta»: a batida mais perto de `noFicheiro` (ms no ficheiro da música) passa a primeira do compasso. */
export function forteAqui(r: Ritmo, noFicheiro: number): Ritmo {
  if (r.batidas_ms.length === 0) return r;
  const i = r.batidas_ms.reduce((k, b, j) => (Math.abs(b - noFicheiro) < Math.abs(r.batidas_ms[k] - noFicheiro) ? j : k), 0);
  return comFortesDesde(r, r.batidas_ms, i, compassoDe(r));
}

/** O primeiro ponto forte onde a música já toca há pelo menos uma batida: bom sítio para começar o vídeo. */
export const primeiraForte = (r: Ritmo): number | null => r.fortes_ms[0] ?? null;

const ORIGENS = [
  { id: "envato", nome: "Envato" },
  { id: "hub", nome: "Hub" },
  { id: "outra", nome: "Outra" },
];
/** Já não se escolhe, mas há projectos, músicas e receitas gravados com ela: continuam a mostrar de onde vieram. */
const ANTIGAS = [{ id: "artlist", nome: "Artlist" }];
export const nomeDaOrigem = (id: string | null) => [...ORIGENS, ...ANTIGAS].find((o) => o.id === id)?.nome ?? null;
/** As que se podem escolher; uma antiga só aparece no ficheiro que já a tem, para não a perder ao mexer na licença. */
export const origensPara = (gravada: string | null) => [...ANTIGAS.filter((o) => o.id === gravada), ...ORIGENS];

/**
 * O que confirmar antes de publicar: a licença da música e dos vídeos que não foram filmados, e os planos feitos com IA.
 * São avisos: não impedem de exportar.
 */
export function avisosDasFontes(p: Projecto): string[] {
  const avisos: string[] = [];
  const faixa = p.linha_do_tempo.faixas.find((f) => f.tipo === "audio" && f.musica && !f.mudo);
  const licenca = (oQue: string, origem: string | null, licenca: string | null) => {
    if (!licenca) avisos.push(`${oQue} não tem licença escrita. Escreve-a em «Estilo e música» antes de publicar.`);
    // Só há disto em projectos antigos, mas podem voltar a sair como anúncio.
    else if (origem === "artlist" && /social/i.test(licenca)) avisos.push(`${oQue} tem a licença «${licenca}» do Artlist, que não cobre anúncios pagos.`);
  };
  if (faixa?.musica) licenca(`A música «${semExtensao(faixa.musica.nome)}»`, p.ritmo.origem, p.ritmo.licenca);
  // O que se vê conta mesmo quando o som é de outro.
  const usados = new Set(clipsDeVideo(p).flatMap((c) => [c.bruto_id, imagemDoPlano(p, c).bruto_id]));
  const fontes = (p.ritmo.fontes ?? []).filter((f) => usados.has(f.bruto_id));
  const nome = (id: string) => semExtensao(p.brutos.find((b) => b.id === id)?.nome ?? "?");
  for (const f of fontes) licenca(`O vídeo «${nome(f.bruto_id)}»`, f.origem, f.licenca);
  for (const s of p.sons ?? []) licenca(`O ${s.tipo === "voz" ? "som da voz" : "efeito"} «${semExtensao(s.nome)}»`, s.origem, s.licenca);
  const somDeIa = [
    ...(faixa?.musica && p.ritmo.feito_com_ia ? [`a música «${semExtensao(faixa.musica.nome)}»`] : []),
    ...(p.sons ?? []).filter((s) => s.feito_com_ia).map((s) => `«${semExtensao(s.nome)}»`),
  ];
  if (somDeIa.length > 0) avisos.push(`Há som feito com IA (${somDeIa.join(", ")}): põe o rótulo de IA ao publicar.`);
  const deIa = fontes.filter((f) => f.feito_com_ia).map((f) => `«${nome(f.bruto_id)}»`);
  if (deIa.length > 0) {
    avisos.push(`Há imagem feita com IA (${deIa.join(", ")}): põe o rótulo de IA ao publicar. Unhas, resultado e cor do produto têm de ser filmados.`);
  }
  return avisos;
}

interface DeOndeVeio {
  caminho: string;
  /** Onde está agora, se mudou de sítio. */
  mudou_para?: string | null;
  origem: string | null;
  licenca: string | null;
  certificado?: string | null;
  feito_com_ia: boolean;
}
/** O que a biblioteca sabe deste ficheiro. Um que mudou de sítio conhece-se pelos dois caminhos; se houver outro que ficou mesmo neste, ganha esse. */
export function naBiblioteca<T extends DeOndeVeio>(itens: T[], caminho: string): T | undefined {
  const sabe = (x: T) => x.origem || x.feito_com_ia;
  const daqui = itens.filter((x) => x.caminho === caminho);
  return daqui.find(sabe) ?? itens.find((x) => x.mudou_para === caminho && sabe(x)) ?? daqui[0];
}

/** Os brutos que vieram da pasta vigiada, com o que o Davi disse deles. Devolve o mesmo projecto se não houver nada a mudar. */
export function comFontes(p: Projecto, itens: DeOndeVeio[]): Projecto {
  const de = (caminho: string) => {
    const x = naBiblioteca(itens, caminho);
    return x && (x.origem || x.feito_com_ia) ? x : undefined;
  };
  const so = (x: { origem: string | null; licenca: string | null; certificado?: string | null; feito_com_ia?: boolean }) =>
    ({ origem: x.origem, licenca: x.licenca, certificado: x.certificado ?? null, feito_com_ia: x.feito_com_ia ?? false });
  const antes = (p.ritmo.fontes ?? []).map((f) => ({ bruto_id: f.bruto_id, ...so(f) }));
  const ids = new Set(p.brutos.map((b) => b.id));
  const fontes = antes.filter((f) => ids.has(f.bruto_id));
  for (const b of p.brutos) {
    const x = de(b.original.caminho);
    if (!x) continue;
    const nova = { bruto_id: b.id, ...so(x) };
    const i = fontes.findIndex((f) => f.bruto_id === b.id);
    if (i < 0) fontes.push(nova);
    else fontes[i] = nova;
  }
  const m = musicaDe(p);
  const daMusica = so((m && de(m.caminho)) || p.ritmo);
  if (JSON.stringify([fontes, daMusica]) === JSON.stringify([antes, so(p.ritmo)])) return p;
  return { ...p, ritmo: { ...p.ritmo, fontes, ...daMusica } };
}

export const semExtensao = (nome: string) => nome.replace(/\.[^.]+$/, "");

export const QUEM_MANDA = [
  { id: "voz", nome: "Voz", explica: "Corta-se pelas frases. Só o fecho cai na batida." },
  { id: "misto", nome: "Misto", explica: "Abertura, fecho e planos sem fala na batida. Onde se fala, corta-se pela frase." },
  { id: "musica", nome: "Música", explica: "Todos os cortes vão para as batidas fortes, sem nunca partir uma palavra." },
] as const;

// ── Aberturas e línguas ──

/** O vídeo como está e mais duas. */
export const MAXIMO_DE_ABERTURAS = 2;

/** Como se reconhece um plano: o número e o que lá se diz (ou o nome do bruto). */
export function nomeDoPlano(p: Projecto, clipId: string): string {
  const clips = clipsDeVideo(p);
  const i = clips.findIndex((c) => c.id === clipId);
  const c = clips[i];
  if (!c) return "Plano que já não existe";
  const visto = p.ia?.planos.find((x) => x.bruto_id === c.bruto_id && x.descricao && Math.min(x.fim_ms, c.saida_ms) - Math.max(x.inicio_ms, c.entrada_ms) > 0);
  const fala = (p.corte.transcricoes.find((t) => t.bruto_id === c.bruto_id)?.palavras ?? [])
    .filter((w) => (w.inicio_ms + w.fim_ms) / 2 >= c.entrada_ms && (w.inicio_ms + w.fim_ms) / 2 < c.saida_ms)
    .slice(0, 6)
    .map((w) => w.texto);
  const oQue = visto?.descricao ?? (fala.length ? `«${fala.join(" ")}…»` : semExtensao(p.brutos.find((b) => b.id === c.bruto_id)?.nome ?? "?"));
  return `Plano ${i + 1}: ${oQue}`;
}

/** Nome do ficheiro de uma versão. Sem ninguém a ter lido, di-lo no nome, para não se publicar por engano. */
export function nomeDaVersao(titulo: string, p: Projecto, v: { abertura: string | null; lingua: string; por_ler: boolean }): string {
  const partes = [titulo];
  if (v.abertura) partes.push(`abertura ${p.ritmo.versoes.aberturas.indexOf(v.abertura) + 2}`);
  if (v.lingua !== "pt") partes.push(`${nomeDaLingua(v.lingua).toLowerCase()}${v.por_ler ? " (por ler)" : ""}`);
  return partes.join(" · ");
}

export const LINGUAS = [{ id: "es", nome: "Espanhol" }] as const;
export const nomeDaLingua = (id: string) => (id === "pt" ? "Português" : (LINGUAS.find((l) => l.id === id)?.nome ?? id));

export const comVersoes = (p: Projecto, m: Partial<Ritmo["versoes"]>): Projecto => ({ ...p, ritmo: { ...p.ritmo, versoes: { ...p.ritmo.versoes, ...m } } });

/** Guarda uma tradução no lugar da que havia nessa língua. */
export const comTraducao = (p: Projecto, t: Traducao): Projecto =>
  comVersoes(p, { traducoes: [...p.ritmo.versoes.traducoes.filter((x) => x.lingua !== t.lingua), t] });

/** Corrigir uma frase à mão: quem já a tinha lido tem de a ler outra vez. */
export function corrigirFrase(p: Projecto, lingua: string, chave: string, original: string, texto: string): Projecto {
  const t = p.ritmo.versoes.traducoes.find((x) => x.lingua === lingua);
  const f = t?.frases.find((x) => x.chave === chave && x.original === original);
  if (!t || !f || f.texto === texto) return p;
  return comTraducao(p, { ...t, lida_por: null, frases: t.frases.map((x) => (x === f ? { ...x, texto } : x)) });
}
