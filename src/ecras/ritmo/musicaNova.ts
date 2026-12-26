// Ritmo · Outra música no vídeo, com o que se contou nela e o que se sabe da licença, de uma vez: pelo botão, por um ficheiro ou por
// palavras («Pedir mudanças»), num só passo do «Desfazer». Só contas; quem lê os ficheiros é `contar.ts`.
import { ePublicidade } from "../imagem/acabamento.ts";
import { comMudo, porMusica, semMusica, semOrigem } from "../corte/musicaDaPeca.ts";
import type { Musica, Projecto, Ritmo } from "../corte/projecto";
import type { Contagem, ItemDaBiblioteca, Receita } from "./api";
import { noLugarDe } from "./momentos.ts";
import { propostaPara } from "./objectivos.ts";
import { musicaDe } from "./ritmo.ts";

/** O volume com que uma música entra (modelo.rs): só se muda se ninguém lhe mexeu. */
export const VOLUME_DE_ORIGEM = -10;

export interface Lida {
  musica: Musica;
  /** Sem ela, a música entra à mesma e conta-se a seguir (Batidas.tsx), que é quem diz o que correu mal. */
  contagem: Contagem | null;
  item: ItemDaBiblioteca | null;
  receitas: Receita[];
}

/** O que se contou em `caminho`, no projecto; e se os cortes devem ir até às batidas. `soContar`: o vídeo já estava cortado com esta música. */
export function comContagem(p: Projecto, caminho: string, { contagem, item, receitas }: Pick<Lida, "item" | "receitas"> & { contagem: Contagem }, soContar: boolean): { p: Projecto; ligar: boolean } {
  const m = musicaDe(p);
  // Se se escolheu outra música, esta contagem já não serve.
  if (m?.caminho !== caminho) return { p, ligar: false };
  const { onda: _, versao: __, ...c } = contagem;
  const primeira = p.ritmo.ficheiro === null;
  // A receita escolhida (ou, sem nenhuma, a deste objectivo) pode dizer que não se corta nas batidas, e a que volume fica.
  const r = receitas.find((x) => x.id === (p.ritmo.receita_id ?? propostaPara(p)?.receita));
  const ligar = !soContar && (primeira ? r?.encaixar !== false : p.ritmo.encaixar);
  if (!soContar && primeira && r?.volume_db != null && m.volume_db === VOLUME_DE_ORIGEM) p = porMusica(p, { ...m, volume_db: r.volume_db });
  // O que se sabe da origem dela; sem nada guardado, vale o que a receita trouxe.
  const de = { origem: item?.origem ?? p.ritmo.origem, licenca: item?.licenca ?? p.ritmo.licenca };
  // Um vídeo que já estava cortado fica como está: sem o final contado, a música não muda de sítio sozinha à primeira edição.
  return { p: { ...p, ritmo: { ...p.ritmo, ...c, ...(soContar && { remate: null }), ...de, ficheiro: caminho } }, ligar };
}

/** Outra música no lugar da que lá está (ou a primeira). O volume e as suavidades que alguém afinou ficam. */
export function comMusicaNova(p: Projecto, l: Lida): Projecto {
  const posta = comMudo(porMusica(semOrigem(p), noLugarDe(p, l.musica)), false);
  if (!l.contagem) return posta;
  const { p: q, ligar } = comContagem(posta, l.musica.caminho, { ...l, contagem: l.contagem }, false);
  // O certificado escreve-se já aqui, como `comFontes` o escreveria a seguir: fora do passo, o «Desfazer» deixava de servir.
  const sabe = l.item && (l.item.origem || l.item.feito_com_ia) ? { certificado: l.item.certificado ?? null, feito_com_ia: l.item.feito_com_ia } : {};
  // Num anúncio com sons próprios, volta a entrar com a gama ou com o logótipo.
  const inicio_por = ePublicidade(q) && q.som.momentos ? "montagem" : q.ritmo.inicio_por;
  return { ...q, ritmo: { ...q.ritmo, ...sabe, encaixar: ligar, inicio_por } };
}

const SEM_BATIDAS: Partial<Ritmo> = { ficheiro: null, bpm: null, batidas_ms: [], fortes_ms: [], compassos: [], pausas_ms: [], entradas: [], remate: null, inicio_por: null };
/** Nada do que se contou serve sem música: os cortes voltam ao que eram. */
export const semBatidas = (p: Projecto): Projecto => ({ ...p, ritmo: { ...p.ritmo, ...SEM_BATIDAS } });
export const semMusicaNenhuma = (p: Projecto): Projecto => semBatidas(semOrigem(semMusica(p)));
