// O que convém saber depois de trocar um plano: o que está escrito por cima dele, e a capa que saiu do que lá estava. Só funções puras.
import { clipsDeVideo, duracaoDoClip } from "../corte/edicao.ts";
import type { Projecto } from "../corte/projecto";
import { ondeFicamAsPecas } from "../motion/tempos.ts";

/** `ids`: os lados do plano novo, em `depois`. */
export function avisosDaTroca(antes: Projecto, depois: Projecto, ids: Set<string>): string[] {
  const clips = clipsDeVideo(depois);
  const dele = clips.filter((c) => ids.has(c.id));
  if (dele.length === 0) return [];
  const [de, ate] = [dele[0].posicao_ms, dele[dele.length - 1].posicao_ms + duracaoDoClip(dele[dele.length - 1])];
  const total = clips.reduce((t, c) => t + duracaoDoClip(c), 0);
  // O nome é de quem fala, e um capítulo é da parte toda: não descrevem este plano.
  const escritas = ondeFicamAsPecas(depois, total).filter((x) => (x.peca.tipo === "frase" || x.peca.tipo === "passo") && x.inicio_ms < ate && x.fim_ms > de);
  const avisos = escritas.map((x) => `Neste plano está escrito «${x.peca.texto.replaceAll("*", "")}». Confirma que ainda é o que se vê.`);
  const capa = antes.capa?.imagem ? antes.capa.tempo_ms : null;
  if (capa !== null && capa !== undefined && capa >= de && capa < ate) avisos.push("A capa do vídeo é uma imagem do plano que saiu. Vê se ainda serve.");
  return avisos;
}
