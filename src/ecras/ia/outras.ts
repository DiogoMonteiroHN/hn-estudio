// O que se pede por palavras e não é dos planos (`ia/outras.rs`), posto no vídeo com o que os botões já usam. Só contas: quem pergunta, lê a
// música e grava é `PedirMudancas.tsx`.
import { comEstiloDasLegendas, type ElementoMotion, type Projecto, type TrechoDoBruto } from "../corte/projecto.ts";
import { comMudo, faixaDaMusica, mudarMusica } from "../corte/musicaDaPeca.ts";
import { mudarPeca, tirarPeca } from "../motion/pecas.ts";
import { comMusicaNova, semMusicaNenhuma, type Lida } from "../ritmo/musicaNova.ts";
import type { Alternativa } from "./api";
import { paraLerOCartao, paraLerOTitulo } from "./doObjectivo.ts";

export type Pronta =
  | { que: "musica"; caminho: string | null }
  | { que: "volume_da_musica"; volume_db: number }
  /** `onde`: `abertura`, `nome`, `fecho`, `fecho_2`, `cartao` (o do fim, inteiro: só vem vazio) ou o `id` de uma peça. Vazio: tirar. */
  | { que: "texto"; onde: string; texto: string }
  | { que: "legendas"; ligadas: boolean }
  | { que: "tamanho_das_legendas"; tamanho_px: number }
  | { que: "trocar_plano"; clip_id: string; entra: { trecho: TrechoDoBruto; melhor_ms: number; viu: string } | null }
  | { que: "capa" };

const comElemento = (p: Projecto, onde: "abertura" | "nome" | "fecho", com: Partial<ElementoMotion>): Projecto => ({ ...p, motion: { ...p.motion, [onde]: { ...p.motion[onde], ...com, desenho: null } } });

function comTexto(p: Projecto, onde: string, texto: string): Projecto {
  const { abertura, fecho } = p.motion;
  if (onde === "abertura") {
    if (!texto) return comElemento(p, onde, { ligado: false });
    const duracao_ms = paraLerOTitulo(texto);
    return comElemento(p, onde, { texto, ...(abertura.ligado ? { duracao_ms: Math.max(abertura.duracao_ms, duracao_ms) } : { ligado: true, inicio_ms: 0, duracao_ms }) });
  }
  if (onde === "nome") return comElemento(p, onde, texto ? { texto } : { ligado: false });
  if (onde === "cartao") return comElemento(p, "fecho", { ligado: false });
  if (onde === "fecho" || onde === "fecho_2") {
    // Um cartão que estava desligado pode ter guardado o que dizia: não volta com ele.
    const linhas = { texto: fecho.ligado ? fecho.texto : "", texto_2: fecho.ligado ? fecho.texto_2 : "", [onde === "fecho" ? "texto" : "texto_2"]: texto };
    if (!linhas.texto && !linhas.texto_2) return comElemento(p, "fecho", { ligado: false });
    const duracao_ms = paraLerOCartao(linhas.texto, linhas.texto_2);
    return comElemento(p, "fecho", { ...linhas, ligado: true, duracao_ms: fecho.ligado ? Math.max(fecho.duracao_ms, duracao_ms) : duracao_ms });
  }
  return texto ? mudarPeca(p, onde, { texto, por: "davi", desenho: null }) : tirarPeca(p, onde);
}

/** Como está em `p` o que esta mudança muda, e só isso: o desenho de um texto e o princípio da música mudam sozinhos. */
function oQueToca(p: Projecto, x: Pronta): unknown {
  const m = p.motion;
  const faixa = faixaDaMusica(p);
  const { ligadas, tamanho_px } = p.legendas.estilo;
  switch (x.que) {
    case "musica":
      return faixa?.musica?.caminho;
    case "volume_da_musica":
      return [faixa?.musica?.volume_db, faixa?.mudo];
    case "texto": {
      const e = x.onde === "abertura" || x.onde === "nome" ? m[x.onde] : ["fecho", "fecho_2", "cartao"].includes(x.onde) ? m.fecho : m.pecas?.find((y) => y.id === x.onde);
      return [e?.ligado, x.onde !== "fecho_2" && e?.texto, x.onde !== "fecho" && e?.texto_2];
    }
    case "legendas":
      return ligadas ?? true;
    case "tamanho_das_legendas":
      return tamanho_px;
    default:
      return null;
  }
}
const CHAMA: Record<string, string> = { musica: "a música", volume_da_musica: "o volume da música", legendas: "as legendas", tamanho_das_legendas: "o tamanho das legendas", abertura: "o título", nome: "o nome", fecho: "o cartão do fim", fecho_2: "o cartão do fim", cartao: "o cartão do fim" };

/** Tira do que se pediu, com o vídeo como estava em `base`, o que entretanto se mudou à mão. `mexidas`: o nome delas. */
export function semAsMexidas(p: Projecto, base: Projecto, outras: Pronta[]): { ficam: Pronta[]; mexidas: string[] } {
  const mexida = (x: Pronta) => JSON.stringify(oQueToca(p, x)) !== JSON.stringify(oQueToca(base, x));
  return { ficam: outras.filter((x) => !mexida(x)), mexidas: [...new Set(outras.filter(mexida).map((x) => CHAMA[x.que === "texto" ? x.onde : x.que] ?? "uma frase"))] };
}

/** `lida`: a música escolhida, já lida. */
export function comOutras(p: Projecto, outras: Pronta[], lida: Lida | null): Projecto {
  // A música primeiro: o volume que se pediu é para a que fica.
  const porOrdem = [...outras.filter((x) => x.que === "musica"), ...outras.filter((x) => x.que !== "musica")];
  return porOrdem.reduce((q, x) => {
    switch (x.que) {
      case "musica":
        return x.caminho === null ? semMusicaNenhuma(q) : lida ? comMusicaNova(q, lida) : q;
      case "volume_da_musica":
        return comMudo(mudarMusica(q, { volume_db: x.volume_db }), false);
      case "texto":
        return comTexto(q, x.onde, x.texto);
      case "legendas":
        return comEstiloDasLegendas(q, { ligadas: x.ligadas });
      case "tamanho_das_legendas":
        return comEstiloDasLegendas(q, { tamanho_px: x.tamanho_px });
      default:
        return q;
    }
  }, p);
}

/**
 * O trecho do plano que se pediu, com a duração do lugar: o que o editor já propunha, se o propunha; senão, à volta da melhor imagem dele.
 * `null` = é curto de mais.
 */
export function trechoPara(propostos: Pick<Alternativa, "trecho" | "descricao">[], quer: { trecho: TrechoDoBruto; melhor_ms: number; viu: string }, [menos, mais]: [number, number]): { trecho: TrechoDoBruto; viu: string } | null {
  const { bruto_id, inicio_ms, fim_ms } = quer.trecho;
  const x = propostos.find((y) => y.trecho.bruto_id === bruto_id && y.trecho.inicio_ms < fim_ms && y.trecho.fim_ms > inicio_ms);
  if (x) return { trecho: x.trecho, viu: x.descricao };
  const dura = Math.min(mais, fim_ms - inicio_ms);
  if (dura < menos) return null;
  const de = Math.min(Math.max(quer.melhor_ms - Math.round(dura / 2), inicio_ms), fim_ms - dura);
  return { trecho: { bruto_id, inicio_ms: de, fim_ms: de + dura }, viu: quer.viu };
}
