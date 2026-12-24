// Ritmo · Os sons próprios de um vídeo de publicidade: a luz a acender, a gama a entrar e o logótipo. Aqui só se liga, se desliga e se
// dá o volume; onde soam e como soam decide-se no Rust (src-tauri/src/ritmo/momentos.rs e entrada.rs), para o visor e para a exportação.
import type { Momentos, Projecto } from "../corte/projecto";
import { ePublicidade } from "../imagem/acabamento";
import type { Comeco } from "./api";
import { musicaDe } from "./ritmo";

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
export function comComeco(p: Projecto, c: Pick<Comeco, "inicio_ms" | "entrada_ms">): Projecto {
  const m = musicaDe(p);
  if (!m || (m.inicio_no_ficheiro_ms === c.inicio_ms && m.entrada_ms === c.entrada_ms)) return p;
  return {
    ...p,
    ritmo: { ...p.ritmo, inicio_por: "montagem" },
    linha_do_tempo: {
      ...p.linha_do_tempo,
      faixas: p.linha_do_tempo.faixas.map((f) => (f.musica === m ? { ...f, musica: { ...m, inicio_no_ficheiro_ms: c.inicio_ms, entrada_ms: c.entrada_ms } } : f)),
    },
  };
}

/** O que, além dos planos e da música, muda os sons próprios e o fecho dela: o visor pede-os outra vez quando isto muda. */
export function chaveDosMomentos(p: Projecto): string {
  if (!p.som.momentos || !ePublicidade(p)) return "";
  const { ligado, duracao_ms } = p.motion.fecho;
  return JSON.stringify([p.som.momentos, ligado, duracao_ms, p.ritmo.ficheiro, p.ritmo.batidas_ms, p.ritmo.fortes_ms, p.sons]);
}
