// O que o vídeo montado já leva, lido do projecto: vale o mesmo acabado de montar, no dia seguinte ou depois de se mexer à mão.
import { imagensSeguidas } from "../camaras/camaras.ts";
import { clipsDeVideo, duracaoDoClip } from "../corte/edicao.ts";
import type { Projecto } from "../corte/projecto";
import type { Juizo } from "../ia/visto";
import { calados, ditasNoVideo } from "../ia/voz.ts";
import { jaMontado, type Passo } from "./aSeguir.ts";
import { estaFirme, estaFixa, imagemDoClip, temMovimento } from "../imagem/doClip.ts";

const n = (quantos: number, um: string, varios: string) => (quantos === 0 ? null : `${quantos} ${quantos === 1 ? um : varios}`);

export function oQueLeva(p: Projecto): string[] {
  const clips = clipsDeVideo(p);
  // Um plano por cima que atravessa um corte da fala são dois clips, mas vê-se e conta-se um.
  const planos = imagensSeguidas(p);
  const imagens = planos.map((x) => imagemDoClip(p, x.clips[0].id));
  const musica = p.linha_do_tempo.faixas.find((f) => f.tipo === "audio" && f.musica)?.musica;
  const { abertura, fecho, marca, nome, pecas } = p.motion;
  const daPeca = (tipo: string) => (pecas ?? []).filter((x) => x.tipo === tipo).length;
  return [
    musica && `Música «${musica.nome.replace(/\.[^.]+$/, "")}»`,
    p.som.realcar ? (p.som.limpar === "nao" ? "Voz realçada" : "Voz limpa e realçada") : p.som.limpar !== "nao" && "Voz limpa",
    n(calados(p).length, "plano sem a conversa de quem filma", "planos sem a conversa de quem filma"),
    n(planos.filter((x) => x.visto.por_cima).length, "plano por cima de quem fala", "planos por cima de quem fala"),
    n(imagens.filter(estaFirme).length, "plano estabilizado", "planos estabilizados"),
    n(planos.filter((x) => x.clips[0].cor).length, "plano com a cor acertada", "planos com a cor acertada"),
    n((p.imagem.transicoes ?? []).filter((t) => clips.some((c) => c.id === t.clip_id)).length, "transição", "transições"),
    n(imagens.filter((i) => temMovimento(i) && !estaFixa(i)).length, "movimento de câmara", "movimentos de câmara"),
    abertura.ligado && "Título de abertura",
    n(daPeca("nome") + (nome.ligado ? 1 : 0), "nome de quem fala", "nomes de quem fala"),
    n(daPeca("capitulo"), "capítulo", "capítulos"),
    n(daPeca("passo"), "passo com nome", "passos com nome"),
    n(daPeca("frase"), "frase", "frases"),
    p.legendas.estilo.ligadas !== false && ditasNoVideo(p).length > 0 && "Legendas",
    marca?.ligado && "Logótipo pequeno do princípio ao fim",
    fecho.ligado && "Cartão da marca no fim",
  ].filter((x): x is string => Boolean(x));
}

/** Está montado, pela IA ou à mão, e não há nada por decidir. */
export const estaPronto = (p: Projecto, passo: Passo): boolean =>
  passo === "rever" || (passo === "ver" && (jaMontado(p) || p.corte.sugestoes.length > 0));

/** O título do vídeo montado e a frase por baixo. «Pronto» só se diz quando é verdade (`ia/visto.ts`). */
export function oQueDiz(p: Projecto, j: Juizo | null): { titulo: string; texto: string } {
  if (clipsDeVideo(p).length === 0) return { titulo: "O vídeo ficou sem planos", texto: "Abre «Editar» para pores planos, ou faz outra vez." };
  if (j?.estado === "mau") return { titulo: j.titulo, texto: `${tamanho(p)}. Vê cada momento e decide tu: mudar, ou deixar como está.` };
  const ver = (p.motion.pecas ?? []).some((x) => x.ligado) || p.motion.abertura.ligado ? "Vê-o até ao fim e lê o que está escrito" : "Vê-o até ao fim";
  return { titulo: j?.titulo ?? "O vídeo está pronto", texto: `${j?.porque ? `${j.porque}. ` : ""}${tamanho(p)}. ${ver} antes de o exportares.` };
}

/** «11 planos, 26 segundos», já com o cartão do fim. */
export function tamanho(p: Projecto): string {
  const clips = clipsDeVideo(p);
  const { fecho } = p.motion;
  const s = Math.round((clips.reduce((t, c) => t + duracaoDoClip(c), 0) + (fecho.ligado ? fecho.duracao_ms : 0)) / 1000);
  const dura = s < 90 ? `${s} segundos` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
  return `${clips.length === 1 ? "1 plano" : `${clips.length} planos`}, ${dura}`;
}
