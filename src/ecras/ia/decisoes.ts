// As escolhas da IA: desfazer, trancar, responder, e juntar uma montagem nova ao projecto. Só funções puras.
import { imagemDoPlano } from "../camaras/camaras.ts";
import { clipsDeVideo } from "../corte/edicao.ts";
import { comORecorteDeAntes, comPlanoQueAbre } from "./publicidade.ts";
import { ondeSeVe } from "./visto.ts";
import type { Decisao, Defeito, Ia, PlanoVisto, Projecto, Sugestao, TrechoDoBruto, Visto } from "../corte/projecto";

type Estado = Sugestao["estado"];
const comEstado = (p: Projecto, ids: string[], novo: (s: Sugestao) => Estado): Projecto["corte"] => ({
  ...p.corte,
  sugestoes: p.corte.sugestoes.map((s) => (ids.includes(s.id) ? { ...s, estado: novo(s) } : s)),
});
const comDecisao = (p: Projecto, id: string, mudar: (d: Decisao) => Decisao): Ia => ({
  ...p.ia,
  decisoes: p.ia.decisoes.map((d) => (d.id === id ? mudar(d) : d)),
});

/** Desfaz uma escolha, ou volta a pô-la: o que tinha saído volta, e o que se tinha guardado sai. */
export function trocar(p: Projecto, id: string): Projecto {
  const d = p.ia.decisoes.find((x) => x.id === id);
  if (!d || (d.estado !== "feita" && d.estado !== "desfeita")) return p;
  // Ao desfazer, o recorte saiu do vídeo com a câmara dele: ao voltar, traz a que a escolha guardou.
  const volta = d.abre && d.estado === "desfeita";
  const q = d.abre && volta ? comPlanoQueAbre(p, d.abre) : p;
  const ia = comDecisao(p, id, (x) => ({ ...x, estado: x.estado === "feita" ? "desfeita" : "feita", trancada: false, ...(x.abre && { abre: { ...x.abre, tirou_a_ia: undefined } }) }));
  return {
    ...q,
    corte: comEstado(p, d.sugestao_ids, (s) => (s.estado === "aceite" ? "recusada" : "aceite")),
    // O vídeo só abre com um: volta este, sai o que lá estava.
    ia: volta ? { ...ia, decisoes: ia.decisoes.filter((x) => x.id === id || !x.abre || x.estado !== "feita") } : ia,
  };
}

/** O motivo do corte que guarda um plano para se ver por cima de quem fala (`GUARDADO`, em `ia/montar.rs`). */
const GUARDADO = "vai por cima de quem fala";
/** O trecho que este corte tirou é o que se vê nesta escolha (`mostra`, em `ia/por_cima.rs`). */
function mostra(p: Projecto, s: Sugestao, d: Decisao): boolean {
  const c = imagemDoPlano(p, { bruto_id: s.bruto_id, entrada_ms: s.inicio_ms, saida_ms: s.fim_ms, velocidade: 1 });
  const de = d.por_cima!.de;
  return c.bruto_id === de.bruto_id && c.entrada_ms < de.fim_ms && c.saida_ms > de.inicio_ms;
}
/**
 * Um plano não se vê sozinho e por cima de quem fala: desfeito o corte que o guardava, sai de cima; e volta com ele. O que o Davi já lá tinha
 * tirado fica tirado.
 */
export function comOsDeCima(antes: Projecto, p: Projecto): Projecto {
  const aceite = (x: Projecto) => new Map(x.corte.sugestoes.filter((s) => s.motivo === GUARDADO).map((s) => [s.id, s.estado === "aceite"]));
  const [era, e] = [aceite(antes), aceite(p)];
  const mudaram = p.corte.sugestoes.filter((s) => era.has(s.id) && e.has(s.id) && era.get(s.id) !== e.get(s.id));
  if (mudaram.length === 0) return p;
  const decisoes = p.ia.decisoes.map((d) => {
    const x = d.por_cima;
    if (!x || !mudaram.some((s) => mostra(p, s, d))) return d;
    const guardado = p.corte.sugestoes.some((s) => s.estado === "aceite" && mostra(p, s, d));
    if (guardado && x.saiu_com_o_corte) return { ...d, estado: "feita", por_cima: { ...x, saiu_com_o_corte: undefined } };
    if (guardado || d.estado !== "feita") return d;
    const cor = clipsDeVideo(p).find((c) => c.por_cima && c.id.startsWith(`${d.id}-p`))?.cor ?? undefined;
    return { ...d, estado: "desfeita", por_cima: { ...x, cor, saiu_com_o_corte: true } };
  });
  return { ...p, ia: { ...p.ia, decisoes } };
}

export const trancar = (p: Projecto, id: string): Projecto => ({ ...p, ia: comDecisao(p, id, (d) => ({ ...d, trancada: !d.trancada })) });

/** «Lê-se «X» em 1 plano. Tiro do vídeo?» → «Tirei: lê-se «X» em 1 plano»: na lista já não parece por responder. */
function respondida(titulo: string, tirar: boolean): string {
  const fiz = tirar ? "Tirei" : "Deixei ficar";
  const t = titulo.replace(/\s*Tiro[^?.]*\?\s*$/, "").replace(/[.?\s]+$/, "");
  return t ? `${fiz}: ${t[0].toLocaleLowerCase("pt-PT")}${t.slice(1)}` : `${fiz} («${titulo}»)`;
}

/** Responde a uma pergunta. Fica trancada: a IA não a volta a fazer. */
export function responder(p: Projecto, id: string, tirar: boolean): Projecto {
  const d = p.ia.decisoes.find((x) => x.id === id);
  if (d?.estado !== "pergunta") return p;
  return {
    ...p,
    corte: comEstado(p, d.sugestao_ids, () => (tirar ? "aceite" : "recusada")),
    ia: comDecisao(p, id, (x) => ({ ...x, estado: "feita", trancada: true, titulo: respondida(x.titulo, tirar), fez: tirar ? "Saiu, como disseste." : "Ficou, como disseste." })),
  };
}

/** O Davi decidiu estes cortes um a um: deixam de pertencer às escolhas da IA. Uma escolha que fique sem nada sai. */
export function semEstesCortes(ia: Ia, ids: string[]): Ia {
  if (!ia?.decisoes.some((d) => d.sugestao_ids.some((x) => ids.includes(x)))) return ia;
  return {
    ...ia,
    decisoes: ia.decisoes
      .map((d) => ({ d, sugestao_ids: d.sugestao_ids.filter((x) => !ids.includes(x)) }))
      .filter(({ d, sugestao_ids }) => sugestao_ids.length > 0 || d.sugestao_ids.length === 0)
      .map(({ d, sugestao_ids }) => ({ ...d, sugestao_ids })),
  };
}

/**
 * Junta uma montagem que a IA acabou de fazer sobre `base`. `null` se entretanto o corte ou as escolhas mudaram: por
 * cima disso, a montagem desfazia o que o Davi acabou de decidir.
 */
export function comMontagem(p: Projecto, base: Projecto, r: { sugestoes: Sugestao[]; decisoes: Decisao[]; capitulos?: Ia["capitulos"]; frases?: Ia["frases"]; mal_filmado?: TrechoDoBruto[]; menos_mau?: { trecho: TrechoDoBruto; o_que: string } }): Projecto | null {
  const chave = (x: Projecto) => JSON.stringify([x.objectivo, x.brutos.map((b) => b.id), x.corte.sugestoes.map((s) => [s.id, s.estado]), x.ia.decisoes, x.linha_do_tempo.editada_a_mao]);
  if (chave(p) !== chave(base)) return null;
  const ia: Ia = { ...p.ia, visto: semOCorrigido(p), decisoes: comORecorteDeAntes(p, r.decisoes), planos: comMalFilmado(p.ia.planos, r.mal_filmado ?? []), capitulos: r.capitulos ?? [], frases: r.frases ?? [], em_uso: "" };
  return { ...p, corte: { ...p.corte, sugestoes: r.sugestoes }, ia: r.menos_mau ? { ...ia, visto: comMenosMau(ia.visto, r.menos_mau) } : ia };
}

/** Uma montagem nova deita fora as correcções da anterior: um plano corrigido que ela volte a escolher não é o Davi a desfazer a correcção. */
export const semOCorrigido = (p: Projecto): Ia["visto"] =>
  p.ia.visto && { ...p.ia.visto, defeitos: p.ia.visto.defeitos.filter((d) => d.estado !== "corrigido" || ondeSeVe(p, d) !== null) };

/** Um plano que a IA chumbou e entrou por não haver melhor: enquanto estiver no vídeo e ninguém o aceitar, não se diz «pronto» (`visto.ts`). */
function comMenosMau(visto: Ia["visto"], { trecho, o_que }: { trecho: TrechoDoBruto; o_que: string }): Visto {
  const deAntes = visto?.defeitos ?? [];
  const mesmo = (d: Defeito) => d.tipo === "mal_filmado" && d.trecho.bruto_id === trecho.bruto_id && d.trecho.inicio_ms < trecho.fim_ms && d.trecho.fim_ms > trecho.inicio_ms;
  const novo: Defeito = { id: crypto.randomUUID(), tipo: "mal_filmado", aos_ms: 0, clip_id: "", trecho, imagem: trecho, o_que: o_que || "Não está bem filmado", estado: "" };
  return {
    estado: "nao_visto", visto_em: new Date().toISOString(), porque: "", edicao: "", ...visto,
    defeitos: deAntes.some((d) => mesmo(d) && d.estado === "aceite") ? deAntes : [...deAntes.filter((d) => !mesmo(d)), novo],
  };
}

/** O que se viu de perto e não está bem filmado passa a fraco: não volta a entrar ao acertar os cortes à música nem noutra montagem. */
export function comMalFilmado(planos: PlanoVisto[], maus: TrechoDoBruto[]): PlanoVisto[] {
  return planos.map((x) => {
    const daqui = maus
      .filter((t) => t.bruto_id === x.bruto_id && t.inicio_ms < x.fim_ms && t.fim_ms > x.inicio_ms)
      .map((t) => ({ inicio_ms: Math.max(t.inicio_ms, x.inicio_ms), fim_ms: Math.min(t.fim_ms, x.fim_ms) }));
    if (daqui.length === 0) return x;
    const fraco: typeof daqui = [];
    for (const t of [...(x.fraco ?? []), ...daqui].sort((a, b) => a.inicio_ms - b.inicio_ms)) {
      const ultimo = fraco[fraco.length - 1];
      if (ultimo && t.inicio_ms <= ultimo.fim_ms) ultimo.fim_ms = Math.max(ultimo.fim_ms, t.fim_ms);
      else fraco.push({ ...t });
    }
    return { ...x, fraco, melhor_ms: (x.melhor_ms ?? []).filter((ms) => !daqui.some((t) => ms >= t.inicio_ms && ms < t.fim_ms)) };
  });
}

/** Junta um pedido por palavras feito sobre `base`. `null` se o que ele mexe mudou entretanto. */
export function comPedido(p: Projecto, base: Projecto, novo: Projecto): Projecto | null {
  const chave = (x: Projecto) => JSON.stringify([x.brutos.map((b) => b.id), x.corte.sugestoes, x.ia.decisoes, x.linha_do_tempo, x.som]);
  if (chave(p) !== chave(base)) return null;
  return {
    ...p,
    corte: { ...p.corte, sugestoes: novo.corte.sugestoes },
    ia: { ...p.ia, decisoes: novo.ia.decisoes, critica: novo.ia.critica ?? p.ia.critica },
    linha_do_tempo: novo.linha_do_tempo,
    som: novo.som,
  };
}

/**
 * Junta o que se corrigiu nos planos `ids` do vídeo acabado, visto como estava em `base` (`src-tauri/src/ia/acabado.rs`). `null` se entretanto
 * mudou, ou se se mexeu num desses planos: a câmara, a parte que se vê e o resto que lá `do_davi` protege.
 */
export function comCorreccoes(p: Projecto, base: Projecto, novo: Projecto, ids: string[]): Projecto | null {
  const chave = (x: Projecto) =>
    JSON.stringify([x.imagem.clips.filter((i) => ids.includes(i.clip_id)).map((i) => [i.clip_id, i.parada, i.movimento, i.velocidade, i.estabilizar, i.recorte, i.rodas, i.curvas, i.uma_cor, i.camadas, i.separacao]), x.brutos.map((b) => b.id), x.corte.sugestoes, x.ia.decisoes, x.ia.frases, x.linha_do_tempo, (x.motion.pecas ?? []).map((y) => [y.id, y.texto, y.por, y.ligado])]);
  if (chave(p) !== chave(base)) return null;
  const ficam = new Set((novo.motion.pecas ?? []).map((x) => x.id));
  return {
    ...p,
    corte: { ...p.corte, sugestoes: novo.corte.sugestoes },
    ia: { ...p.ia, decisoes: novo.ia.decisoes, planos: novo.ia.planos, frases: novo.ia.frases },
    motion: p.motion.pecas ? { ...p.motion, pecas: p.motion.pecas.filter((x) => ficam.has(x.id)) } : p.motion,
  };
}

export type PedidoSimples = "tirar" | "desfazer" | "sem_musica" | "outra_musica" | "sem_legendas" | "com_legendas" | "capa";
/** Pedidos tão claros que não é preciso perguntar (nem pagar) à IA. */
export function pedidoSimples(texto: string): PedidoSimples | null {
  const t = texto.toLocaleLowerCase("pt-PT").normalize("NFD").replace(/[\u0300-\u036f.!?]/g, "").trim().replace(/\s+/g, " ");
  if (/^(tira|apaga|corta) (este|esse|o) plano( daqui)?( por favor)?$/.test(t)) return "tirar";
  if (/^(desfaz|desfazer|anula|volta atras)( isso| isto)?$/.test(t)) return "desfazer";
  if (/^(tira|apaga|sem)( a)? musica( do video)?( por favor)?$/.test(t)) return "sem_musica";
  if (/^((muda|troca|escolhe) (a|de|outra) musica|outra musica)( por favor)?$/.test(t)) return "outra_musica";
  if (/^(tira|apaga|sem)( as)? legendas( do video)?( por favor)?$/.test(t)) return "sem_legendas";
  if (/^(poe|mete|com)( as)? legendas( no video| de volta)?( por favor)?$/.test(t)) return "com_legendas";
  if (/^((muda|troca|abre|faz|escolhe) (a|outra) capa|outra capa)( do video)?( por favor)?$/.test(t)) return "capa";
  return null;
}

/** As escolhas que mexem neste pedaço de um bruto (para o «Por isso» do plano). */
export function escolhasDoTrecho(p: Projecto, x: { id?: string; bruto_id: string; entrada_ms: number; saida_ms: number }): Decisao[] {
  const toca = (t: { bruto_id: string; inicio_ms: number; fim_ms: number }) =>
    t.bruto_id === x.bruto_id && t.inicio_ms <= x.saida_ms && t.fim_ms >= x.entrada_ms;
  return p.ia.decisoes.filter(
    (d) => d.estado === "feita" && (p.corte.sugestoes.some((s) => d.sugestao_ids.includes(s.id) && toca(s)) || (d.ordem.length > 0 && toca(d.ordem[0])) || (d.abre && d.abre.clip_id === x.id)),
  );
}
