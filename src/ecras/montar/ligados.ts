// Os vídeos, a música e os sons que este computador não encontra (o disco mudou de letra, ou a peça veio doutro), e a procura deles, por peça.
// Sozinha, nos sítios óbvios, ao abrir a peça e ao voltar à janela; numa pasta, quando alguém diz qual. Quem procura é o Rust (corte/sitios.rs).
import { useEffect, useSyncExternalStore } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { brutosProcurar, testeGanchos, type Procura } from "../corte/api";
import type { Projecto } from "../corte/projecto";
import type { NaPasta } from "./faltas";

export interface Ligados {
  procura: Procura | null;
  /** O que deu a última pasta que se escolheu. */
  naPasta: NaPasta | null;
  /** A escolher a pasta ou a procurar nela. */
  aProcurar: boolean;
  erro: string | null;
  /** Sobe quando aparece alguma coisa que faltava: o visor volta a tentar. */
  vez: number;
}
const NADA: Ligados = { procura: null, naPasta: null, aProcurar: false, erro: null, vez: 0 };
const estados = new Map<string, Ligados>();
const ouvintes = new Set<() => void>();
const ver = (id: string) => estados.get(id) ?? NADA;
function mudar(id: string, m: Partial<Ligados>) {
  estados.set(id, { ...ver(id), ...m });
  ouvintes.forEach((f) => f());
}
const ouvir = (f: () => void) => {
  ouvintes.add(f);
  return () => void ouvintes.delete(f);
};
export const useLigados = (id: string) => useSyncExternalStore(ouvir, () => ver(id));

const semFonte = (x: Procura | null) => (x ? x.fontes.filter((f) => f.de === "nenhuma").length + x.sons_em_falta.length : 0);
const comResposta = (id: string, procura: Procura, mais: Partial<Ligados> = {}) =>
  mudar(id, { procura, erro: null, vez: ver(id).vez + (procura.ligados > 0 || semFonte(procura) < semFonte(ver(id).procura) ? 1 : 0), ...mais });

const sozinhas = new Map<string, Promise<Procura | null>>();
/** Vê o que falta e procura-o nos sítios óbvios. Uma de cada vez por peça: quem chega a meio espera por essa. Com uma procura numa pasta a correr
 * não se mete: voltar da janela de escolher a pasta também é voltar ao editor. */
export function procurarSozinho(p: Projecto, caminho: string): Promise<Procura | null> {
  const ja = sozinhas.get(p.id);
  if (ja) return ja;
  if (ver(p.id).aProcurar) return Promise.resolve(ver(p.id).procura);
  const antes = ver(p.id).procura;
  const esta = brutosProcurar(p, caminho, null)
    .then((r) => {
      const { aProcurar, procura } = ver(p.id);
      // O que se respondeu entretanto numa pasta é mais novo do que isto.
      if (procura !== antes) return procura;
      if (!aProcurar) comResposta(p.id, r, semFonte(r) === semFonte(procura) ? {} : { naPasta: null });
      return r;
    })
    .catch((e) => {
      console.warn("procurar os vídeos em falta:", e);
      return null;
    })
    .finally(() => sozinhas.delete(p.id));
  sozinhas.set(p.id, esta);
  return esta;
}

/** Procura o que falta numa pasta; sem `pasta`, pergunta qual. `null` = não se chegou a procurar. */
export async function procurarNumaPasta(p: Projecto, caminho: string, pasta?: string): Promise<Procura | null> {
  const { id } = p;
  if (ver(id).aProcurar) return null;
  mudar(id, { aProcurar: true, erro: null });
  try {
    const qual = pasta ?? (await testeGanchos()).pasta ?? (await open({ directory: true, title: "Em que pasta estão?" })); // o gancho é só dos testes
    if (typeof qual !== "string") {
      mudar(id, { aProcurar: false });
      return null;
    }
    const r = await brutosProcurar(p, caminho, qual);
    comResposta(id, r, { aProcurar: false, naPasta: { ligados: r.ligados, parou: r.parou } });
    return r;
  } catch (e) {
    mudar(id, { aProcurar: false, erro: String(e) });
    return null;
  }
}

/** Ao abrir a peça, ao voltar à janela (ligar ou desligar um disco faz-se fora do editor) e quando mudam os ficheiros dela. */
export function useProcurarSozinho(p: Projecto, caminho: string) {
  const ficheiros = [
    ...p.brutos.map((b) => `${b.original.caminho}|${b.comprimido?.caminho ?? ""}`),
    ...p.linha_do_tempo.faixas.map((f) => f.musica?.caminho ?? ""),
    ...(p.sons ?? []).map((s) => s.caminho),
    `${p.destino.largura}×${p.destino.altura}`,
  ].join("\n");
  useEffect(() => {
    const ver = () => void procurarSozinho(p, caminho);
    ver();
    window.addEventListener("focus", ver);
    return () => window.removeEventListener("focus", ver);
  }, [p.id, caminho, ficheiros]); // eslint-disable-line react-hooks/exhaustive-deps
}
