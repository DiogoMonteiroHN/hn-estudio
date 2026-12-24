// Imagem · A cor avançada e os efeitos de um clip no projecto. Só funções puras.
import type { Acabamento, ImagemDoClip, Projecto } from "../corte/projecto";
import { temCamadas } from "../camadas/valores.ts";
import { temLuz } from "./valoresDaLuz.ts";

export const vazia = (clip_id: string): ImagemDoClip => ({
  clip_id,
  rodas: null,
  curvas: [[], [], [], []],
  uma_cor: null,
  nitidez: 0,
  cantos: 0,
  grao: 0,
  camadas: [],
  seguir: null,
  luz: [],
  movimento: null,
  velocidade: null,
});

/** Está a tirar o tremor? (`Estabilizacao::faz_alguma_coisa`) */
export const estaFirme = (i: ImagemDoClip | null): boolean => Boolean(i?.estabilizar?.ligada && i.estabilizar.forca >= 1 && i.estabilizar.pontos.length > 4);

/** A câmara quieta, com a unha posta no sítio dos outros planos: conta como movimento para desenhar, mas não se mexe. */
export const estaFixa = (i: ImagemDoClip | null): boolean => i?.movimento?.tipo === "fixar";
export const temMovimento = (i: ImagemDoClip | null): boolean => Boolean(i?.movimento && i.movimento.quanto > 1);

export const imagemDoClip = (p: Projecto, clipId: string): ImagemDoClip | null => p.imagem.clips.find((x) => x.clip_id === clipId) ?? null;

/** O que se vê neste plano: o dele com o acabamento do vídeo todo (o mesmo que `com_acabamento` em `projecto/imagem.rs`). */
export const comAcabamento = (i: ImagemDoClip | null, clipId: string, a: Acabamento | null | undefined): ImagemDoClip | null =>
  a ? { ...(i ?? vazia(clipId)), grao: Math.max(i?.grao ?? 0, a.grao), halo: a.halo, profundidade: a.profundidade, cena: a.cena } : i;

/** Alguma coisa muda? (o mesmo que `muda_alguma_coisa` em `projecto/imagem.rs`) */
export const mudaAlgumaCoisa = (i: ImagemDoClip | null): boolean =>
  Boolean(
    i &&
      ([i.rodas?.sombras, i.rodas?.meios, i.rodas?.luzes].some((z) => z?.some((x) => x !== 0)) ||
        i.curvas.some((c) => c.some(([x, y]) => x !== y)) ||
        (i.uma_cor && (i.uma_cor.tom || i.uma_cor.forca || i.uma_cor.luz)) ||
        i.nitidez > 0 ||
        i.cantos > 0 ||
        i.grao > 0 ||
        (i.halo ?? 0) > 0 ||
        (i.profundidade ?? 0) > 0 ||
        (i.cena ?? 0) > 0 ||
        i.camadas.some((c) => c.ligada) ||
        temLuz(i) ||
        temMovimento(i) ||
        estaFirme(i) ||
        temCamadas(i)),
  );

/** O projecto com a imagem deste clip mudada. O que fica igual a nada sai do projecto. */
export function comImagem(p: Projecto, clipId: string, f: (i: ImagemDoClip) => ImagemDoClip): Projecto {
  const nova = f(imagemDoClip(p, clipId) ?? vazia(clipId));
  const outras = p.imagem.clips.filter((x) => x.clip_id !== clipId);
  return { ...p, imagem: { ...p.imagem, clips: mudaAlgumaCoisa(nova) || nova.camadas.length > 0 || nova.luz.length > 0 || nova.movimento || nova.velocidade || nova.separacao || nova.seguir || nova.estabilizar || nova.produto || nova.parada || nova.recorte ? [...outras, nova] : outras } };
}

/** Este plano com a cor avançada e o acabamento de outro. O resto é de cada um: os efeitos, a luz, a câmara, a parte que se vê e o que se mediu. */
export const comACorDe = (i: ImagemDoClip, { rodas, curvas, uma_cor, nitidez, cantos, grao }: ImagemDoClip): ImagemDoClip => ({ ...i, rodas, curvas, uma_cor, nitidez, cantos, grao });

/** O visual deste plano (rodas, curvas e acabamento) em todos os `ids`. A «só uma cor» também é de cada um. */
export function visualEmTodos(p: Projecto, clipId: string, ids: string[]): Projecto {
  const deste = imagemDoClip(p, clipId) ?? vazia(clipId);
  return ids.reduce((q, id) => comImagem(q, id, (i) => ({ ...comACorDe(i, deste), uma_cor: i.uma_cor })), p);
}
