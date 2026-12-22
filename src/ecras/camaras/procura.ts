// Procurar que vídeos são da mesma aula, fora do ecrã: continua ao mudar de separador, e quem for ouvir ou montar espera por ela.
import { useSyncExternalStore } from "react";
import { listen } from "@tauri-apps/api/event";
import { alterarProjecto, type Projecto } from "../corte/projecto";
import { camarasProcurar } from "./api";
import { porConfirmar, porProcurar } from "./camaras";

interface Procura {
  /** De 0 a 1 enquanto procura; `null` = parada. */
  fraccao: number | null;
  erro: string | null;
  /** Os brutos com que se procurou: não se ouve tudo outra vez por se mudar de ecrã. */
  com: string;
}
const NADA: Procura = { fraccao: null, erro: null, com: "" };
const todas = new Map<string, Procura>();
const correm = new Map<string, Promise<void>>();
const ouvintes = new Set<() => void>();
const ler = (id: string) => todas.get(id) ?? NADA;
const mudar = (id: string, m: Partial<Procura>) => {
  todas.set(id, { ...ler(id), ...m });
  ouvintes.forEach((f) => f());
};
const chave = (p: Projecto) => porProcurar(p).map((b) => b.id).sort().join();

export const jaProcurou = (p: Projecto) => ["", ler(p.id).com].includes(chave(p));
export const useProcura = (id: string) =>
  useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => void ouvintes.delete(f);
    },
    () => ler(id),
  );

/** Deixa as propostas no projecto, por confirmar. Nunca falha: sem conseguir comparar, cada vídeo fica por si. */
export async function procurarAula(projecto: Projecto, caminho: string): Promise<void> {
  const { id } = projecto;
  await correm.get(id);
  if (jaProcurou(projecto)) return;
  const corre = (async () => {
    mudar(id, { fraccao: 0, erro: null, com: chave(projecto) });
    const largar = await listen<number>("camaras-progresso", (e) => mudar(id, { fraccao: e.payload }));
    try {
      const r = await camarasProcurar(projecto);
      await alterarProjecto(caminho, id, (p) => {
        const ha = new Set(p.brutos.map((b) => b.id));
        const servem = r.gravacoes.filter((g) => g.camaras.every((c) => c.ficheiros.every((f) => ha.has(f.bruto_id))));
        const outras = (p.gravacoes ?? []).filter((g) => g.confirmada || g.recusada);
        return servem.length === 0 && outras.length === (p.gravacoes ?? []).length ? p : { ...p, gravacoes: [...outras, ...servem] };
      });
      mudar(id, { erro: r.erros.length > 0 ? r.erros.join(" · ") : null });
    } catch (e) {
      mudar(id, { erro: String(e) });
    } finally {
      largar();
      mudar(id, { fraccao: null });
    }
  })();
  correm.set(id, corre);
  await corre;
  if (correm.get(id) === corre) correm.delete(id);
}

export const RESPONDE_PRIMEIRO = "Primeiro responde se os vídeos são da mesma aula: se forem, só se ouve um deles.";
/** Porque não se pode ouvir já; `null` = pode-se. Ouvir antes da resposta pagava a mesma aula mais do que uma vez. */
export function useEsperaPelaAula(p: Projecto): string | null {
  const { fraccao } = useProcura(p.id);
  if (porConfirmar(p).length > 0) return RESPONDE_PRIMEIRO;
  return fraccao !== null ? "A ver se os vídeos são da mesma aula…" : null;
}
