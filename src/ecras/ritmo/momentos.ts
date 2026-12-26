// Ritmo · Os sons próprios de um vídeo de publicidade: a luz a acender, a gama a entrar e o logótipo. Aqui só se liga, se desliga e se
// dá o volume; onde soam e como soam decide-se no Rust (src-tauri/src/ritmo/momentos.rs e entrada.rs), para o visor e para a exportação.
import type { Momentos, Musica, Projecto } from "../corte/projecto";
import { ePublicidade } from "../imagem/acabamento.ts";
import type { Comeco } from "./api";
import { musicaDe } from "./ritmo.ts";

const LIGADO = { ligado: true, volume_db: 0 };
export const DESLIGADO = { ligado: false, volume_db: 0 };
export const TODOS: Momentos = { luz: LIGADO, gama: LIGADO, logotipo: LIGADO, fecho_da_musica: true };
const NENHUM: Momentos = { luz: DESLIGADO, gama: DESLIGADO, logotipo: DESLIGADO, fecho_da_musica: false };

export const QUAIS = [
  { id: "luz", nome: "A luz a acender", lista: "na luz a acender" },
  { id: "gama", nome: "A gama a entrar", lista: "na gama a entrar" },
  { id: "logotipo", nome: "O logótipo no fim", lista: "no logótipo" },
] as const;

/** Muda uns e deixa os outros. Num vídeo que ainda não os tem, os outros ficam desligados: só se ouve o que se ligou. */
export const comMomentos = (p: Projecto, m: Partial<Momentos>): Projecto => ({ ...p, som: { ...p.som, momentos: { ...(p.som.momentos ?? NENHUM), ...m } } });

/** Os sons próprios, na montagem: só num vídeo de publicidade que ainda não os tenha. O que o Davi ligou ou desligou fica. */
export const comMomentosNovos = (p: Projecto): Projecto => (ePublicidade(p) && !p.som.momentos ? comMomentos(p, TODOS) : p);

/** A música começa noutro sítio do ficheiro, escolhido pela montagem (o Davi escolhe em «Cortes com a música»). */
export function comComeco(p: Projecto, c: Pick<Comeco, "inicio_ms" | "entrada_ms" | "saida_ms" | "cai_em">): Projecto {
  const m = musicaDe(p);
  if (!m || (m.inicio_no_ficheiro_ms === c.inicio_ms && m.entrada_ms === c.entrada_ms && m.saida_ms === c.saida_ms)) return p;
  return {
    ...p,
    // Também quando voltou ao princípio por não caber: na mudança seguinte volta a tentar-se.
    ritmo: { ...p.ritmo, inicio_por: "montagem" },
    linha_do_tempo: {
      ...p.linha_do_tempo,
      faixas: p.linha_do_tempo.faixas.map((f) => (f.musica === m ? { ...f, musica: { ...m, inicio_no_ficheiro_ms: c.inicio_ms, entrada_ms: c.entrada_ms, saida_ms: c.saida_ms } } : f)),
    },
  };
}

const ENTRADA_SUAVE_MS = 1000;
const SAIDA_SUAVE_MS = 2000;
/** A entrada e a saída suaves desta música sem o que a montagem lhes fez para o começo dela. O que o Davi mudou à mão fica. A mesma conta que
 *  `do_principio`, em src-tauri/src/ritmo/entrada.rs. */
export function suavesDeOrigem(p: Projecto, m: Musica): Pick<Musica, "entrada_ms" | "saida_ms"> {
  const { inicio_por, entradas, remate } = p.ritmo;
  if (inicio_por !== "montagem") return { entrada_ms: m.entrada_ms, saida_ms: m.saida_ms };
  const pancada = Math.min(...(entradas ?? []).map((e) => e.ms - m.inicio_no_ficheiro_ms).filter((t) => t >= 100 && t < ENTRADA_SUAVE_MS));
  return {
    entrada_ms: m.entrada_ms === pancada - 50 ? ENTRADA_SUAVE_MS : m.entrada_ms,
    saida_ms: remate && m.saida_ms === Math.max(200, Math.min(1400, remate.cauda_ms - 400)) ? SAIDA_SUAVE_MS : m.saida_ms,
  };
}

/** Outra música no lugar desta: ficam os volumes e as suavidades que o Davi afinou, e não o que a montagem escolheu para a de antes. */
export function noLugarDe(p: Projecto, nova: Musica): Musica {
  const antes = musicaDe(p);
  if (!antes) return nova;
  return { ...antes, caminho: nova.caminho, nome: nova.nome, duracao_ms: nova.duracao_ms, inicio_no_ficheiro_ms: 0, ...suavesDeOrigem(p, antes) };
}

/** O que, além dos planos e da música, muda os sons próprios e onde ela acaba: o visor pede-os outra vez quando isto muda. */
export function chaveDosMomentos(p: Projecto): string {
  const { ligado, duracao_ms } = p.motion.fecho;
  if (!p.som.momentos || !ePublicidade(p)) return ligado ? String(duracao_ms) : "";
  return JSON.stringify([p.som.momentos, ligado, duracao_ms, p.ritmo.ficheiro, p.ritmo.batidas_ms, p.ritmo.fortes_ms, p.sons]);
}
