// O último passo do clique: a IA vê o vídeo tal como sai, corrige-se o que tem correcção certa e ela confirma só o que mudou. Uma volta, e
// nunca mais: o que ficar por decidir diz-se no ecrã, com o momento (`visto.ts`). O que ela procura está em `src-tauri/src/ia/acabado.rs`.
// O que grava, paga ou exporta vem de fora (`verOAcabado.ts`), para se poder provar com respostas inventadas (testes/visto.test.ts).
import { clipsDeVideo } from "../corte/edicao.ts";
import type { Defeito, Projecto } from "../corte/projecto";
import type { VistoNoFim } from "./api";
import { comCorreccoes } from "./decisoes.ts";
import { comoAntes, comVisto, deAntes, doComputador, edicaoDoVideo, juizo, mudados, ondeSeVe, porPlanos, porVer } from "./visto.ts";

export interface Maos {
  /** O projecto como está agora. */
  ler: () => Promise<Projecto>;
  /** Grava fora do «Desfazer»: o que se viu não deixa de se ter visto. */
  gravar: (f: (p: Projecto) => Projecto) => Promise<unknown>;
  /** Muda o corte num passo do «Desfazer»; devolve os avisos. */
  mudarCorte: (nome: string, f: (p: Projecto) => Projecto) => Promise<string[]>;
  /** Paga-se. `so`: os clips que mudaram; vazio = todos. */
  ver: (p: Projecto, so: string[]) => Promise<VistoNoFim>;
  corrigir: (p: Projecto, defeitos: Defeito[]) => Promise<{ projecto: Projecto | null; defeitos: Defeito[]; feito: string[] }>;
  /** A luz, a cor, a câmara, o tremor e as frases nos planos que entraram; os que já estavam ficam como estão. */
  acabarOutraVez: () => Promise<{ avisos: string[] }>;
  parou: () => boolean;
  dizer: (texto: string) => void;
}

const novoId = () => crypto.randomUUID();
/** Um erro como frase: maiúscula no princípio e sem o ponto do fim. */
const frase = (e: unknown) => {
  const t = (e instanceof Error ? e.message : String(e)).trim().replace(/\.$/, "") || "Não se conseguiu falar com a IA";
  return t[0].toLocaleUpperCase("pt-PT") + t.slice(1);
};

/** Escreve o que se viu. `de`: o vídeo que se viu; `porque`: a razão de não contar como visto, ou `null`. */
export const guardar = (m: Pick<Maos, "gravar">, de: Projecto, porque: string | null, defeitos: Defeito[]) =>
  m.gravar((p) => {
    const visto = { estado: porque === null ? "bom" : "nao_visto", visto_em: new Date().toISOString(), porque: porque ?? "", edicao: edicaoDoVideo(de), ...(porque === null && porPlanos(de)), defeitos };
    const q = comVisto(p, visto);
    return juizo(q, { ver_no_fim: true })?.estado === "mau" ? comVisto(p, { ...visto, estado: "mau" }) : q;
  });

type Vista = Pick<Awaited<ReturnType<Maos["ver"]>>, "defeitos" | "por_ver" | "porque">;
/** Pagou-se e não veio nada que se aproveite. */
const semResposta = (v: Vista) => v.porque !== null && v.defeitos.length === 0 && v.por_ver.length === 0;

/** O que ela viu, com o que se sabia dos planos por que não respondeu, ou não se lhe perguntaram (`fora`), e o que só o computador sabe. `null` = não viu nenhum. */
function comOsDeAntes(p: Projecto, v: Vista | null, fora: string[] = []) {
  const antes = deAntes(p, v === null || semResposta(v) ? null : [...v.por_ver, ...fora]);
  const daIa = [...(v?.defeitos ?? []), ...antes];
  const doPc = doComputador(p, daIa, novoId);
  return { doPc, velhos: new Set(antes.map((d) => d.id)), ...comoAntes(p, [...daIa, ...doPc]) };
}

export async function verECorrigir(comIa: boolean, m: Maos): Promise<{ feito: string[]; avisos: string[]; custou: number }> {
  const r = { feito: [] as string[], avisos: [] as string[], custou: 0 };
  const p = await m.ler();
  if (clipsDeVideo(p).length === 0) return r;
  /** Ninguém o viu, mas o que o computador sabe diz-se na mesma. */
  const semVer = async (porque: string) => {
    await guardar(m, p, porque, comOsDeAntes(p, null).defeitos);
    return r;
  };
  if (!comIa) return semVer("Fez-se sem a IA");
  if (m.parou()) return semVer("Paraste antes de a IA o ver");

  m.dizer("A IA a ver o vídeo acabado");
  const visto = await m.ver(p, []).catch(frase);
  if (typeof visto === "string") return semVer(visto);
  r.custou += visto.custou;
  const { doPc, velhos, defeitos: todos, aCorrigir } = comOsDeAntes(p, visto);
  // O que só o computador diz (treme, não se mediu) não chega para trocar um plano: diz-se.
  const daIa = aCorrigir.filter((d) => visto.defeitos.some((x) => x.id === d.id));
  let defeitos = todos;
  let q = p;
  if (daIa.length > 0 && !m.parou()) {
    m.dizer("A corrigir o que a IA viu");
    const c = await m.corrigir(p, daIa).catch(frase);
    if (typeof c === "string") r.avisos.push(`Não se corrigiu o que a IA viu: ${c}`);
    else if (c.projecto) {
      const novo = c.projecto;
      let serviu = false;
      const avisos = await m.mudarCorte("Corrigir o que a IA viu", (x) => {
        const y = comCorreccoes(x, p, novo, daIa.map((d) => d.clip_id));
        serviu = y !== null;
        return y ?? x;
      });
      if (serviu) {
        defeitos = defeitos.map((d) => c.defeitos.find((x) => x.id === d.id) ?? d);
        r.feito.push(...c.feito);
        r.avisos.push(...avisos);
        // Se isto parar a meio, o que fica escrito é verdade.
        await guardar(m, p, "Falta confirmar o que se corrigiu", defeitos);
        r.avisos.push(...(await m.acabarOutraVez().catch((e) => ({ avisos: [`Os planos que entraram ficaram por acabar: ${frase(e)}`] }))).avisos);
        q = await m.ler();
        // Deu-se por corrigido e ainda lá está: volta a ser por decidir.
        const [agora, visto] = [q, q.ia.visto];
        const ainda = c.defeitos.filter((d) => d.estado === "corrigido" && ondeSeVe(agora, d) !== null).map((d) => d.id);
        const repor = (v: Defeito[]) => v.map((d) => (ainda.includes(d.id) ? { ...d, estado: "" } : d));
        defeitos = repor(defeitos);
        // Também no que se acabou de gravar: senão parecia que alguém o tinha desfeito, e ficava aceite.
        if (visto) q = comVisto(q, { ...visto, defeitos: repor(visto.defeitos) });
      } else r.avisos.push("Mudaste o vídeo enquanto a IA o via, e ficou o que fizeste");
    }
  }

  // Só o que mudou, e o que ela deixou por responder.
  const clips = clipsDeVideo(q).map((c) => c.id);
  const so = [...new Set([...mudados(p, q), ...visto.por_ver])].filter((id) => clips.includes(id));
  let porque = visto.porque;
  let novos: Defeito[] = [];
  if (so.length > 0 && m.parou()) porque = "Paraste antes de a IA confirmar o que se corrigiu";
  else if (so.length > 0) {
    m.dizer("A IA a confirmar o que mudou");
    const outra = await m.ver(q, so).catch(frase);
    if (typeof outra === "string") porque = `A IA não chegou a ver ${so.length === 1 ? "1 plano" : `${so.length} planos`}. ${outra}`;
    else {
      r.custou += outra.custou;
      [novos, porque] = [outra.defeitos, outra.porque];
      // Dos que ela viu agora vale o que disse agora.
      if (!semResposta(outra)) defeitos = defeitos.filter((d) => !velhos.has(d.id) || !so.includes(d.clip_id) || outra.por_ver.includes(d.clip_id));
    }
  } else if (visto.por_ver.length > 0) porque = null; // os que faltavam já não estão no vídeo
  const daIaAgora = [...defeitos.filter((d) => !doPc.some((x) => x.id === d.id)), ...novos];
  const agora = comoAntes(q, [...novos, ...doComputador(q, daIaAgora.filter((d) => d.estado === "" && ondeSeVe(q, d) !== null), novoId)]).defeitos;
  await guardar(m, q, porque, [...agora, ...daIaAgora.filter((d) => !agora.some((x) => x.id === d.id))]);
  return r;
}

/**
 * «A IA vê agora», a pedido: só vê e diz. Quem já lhe mexeu não quer os planos a trocar sozinhos. Se ela já viu o resto, vê só o que mudou; e se
 * isso falhar, o que ela já tinha visto continua visto. Devolve o que custou.
 */
export async function soVer(m: Pick<Maos, "ler" | "gravar" | "ver">): Promise<{ custou: number | null; falhou: string }> {
  const p = await m.ler();
  const so = porVer(p) ?? [];
  const fora = so.length > 0 ? clipsDeVideo(p).map((c) => c.id).filter((id) => !so.includes(id)) : [];
  const r = await m.ver(p, so).catch(frase);
  const falhou = typeof r === "string" ? r : (r.porque ?? "");
  if (so.length === 0 || !falhou) await guardar(m, p, falhou || null, comOsDeAntes(p, typeof r === "string" ? null : r, fora).defeitos);
  return { custou: typeof r === "string" ? null : r.custou, falhou: so.length > 0 ? falhou : "" };
}
