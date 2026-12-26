// O que convém saber depois de trocar um plano: o que está escrito por cima dele, a capa que saiu do que lá estava, e o que se tinha medido no
// bocado de antes. Só funções puras.
import { imagensSeguidas } from "../camaras/camaras.ts";
import { cresceu } from "../camadas/valores.ts";
import { clipsDeVideo, duracaoDoClip } from "../corte/edicao.ts";
import type { Projecto } from "../corte/projecto";
import { imagemDoClip } from "../imagem/doClip.ts";
import { cobre, seguirDe, temLuz } from "../imagem/valoresDaLuz.ts";
import { ondeFicamAsPecas } from "../motion/tempos.ts";
import { seOuveFalar } from "./voz.ts";

/** O bocado novo traz para o vídeo alguém a falar: vinha uma frase cortada a meio, no som e nas legendas. */
export function trazFala(antes: Projecto, depois: Projecto, clipId: string): boolean {
  const fala = (p: Projecto) => clipsDeVideo(p).some((c) => c.id === clipId && seOuveFalar(p, c));
  return fala(depois) && !fala(antes);
}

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
  // Um plano novo não traz nada disto; outro bocado do mesmo fica com o que se fez à mão, que volta a servir se se andar para trás.
  for (const { clips: [c], visto } of imagensSeguidas(depois).filter((x) => x.clips.some((y) => ids.has(y.id)))) {
    const i = imagemDoClip(depois, c.id);
    const s = seguirDe(i, visto);
    const preso = temLuz(i) || i?.movimento?.tipo === "acompanhar" || i?.camadas?.some((x) => x.ligada && x.segue);
    if (s && preso && !cobre(s, visto)) avisos.push("A luz ou as etiquetas que seguiam a imagem ficaram no caminho do bocado anterior: escolhe outra vez o que seguem.");
    if (i?.separacao && i.separacao.qualidade !== "ma" && cresceu(i.separacao, visto)) avisos.push("As camadas deste plano eram do bocado anterior: separa-as outra vez, no separador «Luz».");
  }
  const capa = antes.capa?.imagem ? antes.capa.tempo_ms : null;
  if (capa !== null && capa !== undefined && capa >= de && capa < ate) avisos.push("A capa do vídeo é uma imagem do plano que saiu. Vê se ainda serve.");
  return avisos;
}
