// F1 · Mudanças ao corte que podem acabar tarde e o histórico de desfazer, por projecto. Vive fora do ecrã: a análise e
// as decisões continuam quando se sai do Corte.
import { useCallback, useSyncExternalStore } from "react";
import { corteAcertar, corteMontar } from "./api";
import { andarNoHistorico, clipsDeVideo, comClips, fatiaDe, HISTORICO_VAZIO, registar, type Fatia, type Historico } from "./edicao";
import { alterarProjecto, type Projecto } from "./projecto";

const historicos = new Map<string, Historico>();
const ouvintes = new Set<() => void>();
function porHistorico(id: string, h: Historico) {
  historicos.set(id, h);
  ouvintes.forEach((f) => f());
}

// Uma mudança de cada vez por projecto: cada decisão parte da linha do tempo que a anterior deixou.
const filas = new Map<string, Promise<unknown>>();
function naFila<T>(id: string, f: () => Promise<T>): Promise<T> {
  const p = (filas.get(id) ?? Promise.resolve()).then(f);
  filas.set(id, p.catch(() => undefined));
  return p;
}

const OUTRA_PECA = "O ficheiro do projecto já é de outra peça; esta mudança não ficou gravada.";
const aceites = (p: Projecto) => new Set(p.corte.sugestoes.filter((s) => s.estado === "aceite").map((s) => s.id));

export interface Edicao {
  /** Muda o projecto já; entra no desfazer com este nome. */
  editar: (nome: string, f: (p: Projecto) => Projecto) => Promise<void>;
  /**
   * Muda o corte (decisões, análise) e acerta a linha do tempo. Se já foi editada à mão, só mexe no que mudou.
   * Com `nome` entra no desfazer. Devolve o que não se conseguiu fazer.
   */
  mudarCorte: (nome: string | null, f: (p: Projecto) => Projecto) => Promise<string[]>;
  /** Deita fora a edição dos clips e monta outra vez a partir das sugestões aceites (dá para desfazer). */
  voltarAoAutomatico: () => Promise<void>;
  /** Devolve o nome do que se desfez/refez, ou `null` se não deu. */
  andar: (sentido: "desfazer" | "refazer") => Promise<string | null>;
  historico: Historico;
}

/** Vai pelo ficheiro do projecto: se este ecrã já não o tiver aberto, a mudança grava-se à mesma no projecto certo. */
export function useEdicao(caminho: string, id: string): Edicao {
  const historico = useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => ouvintes.delete(f);
    },
    () => historicos.get(id) ?? HISTORICO_VAZIO,
  );

  /** Aplica `f`; devolve o projecto antes e depois. */
  const aplicar = useCallback(
    async (f: (p: Projecto) => Projecto) => {
      let antes: Projecto | null = null;
      const depois = await alterarProjecto(caminho, id, (p) => {
        antes = p;
        return f(p);
      });
      if (!depois || !antes) throw new Error(OUTRA_PECA);
      return { antes: antes as Projecto, depois };
    },
    [caminho, id],
  );
  const lembrar = useCallback(
    (nome: string, antes: Fatia, depois: Fatia) => porHistorico(id, registar(historicos.get(id) ?? HISTORICO_VAZIO, { nome, antes, depois })),
    [id],
  );

  const editar = useCallback<Edicao["editar"]>(
    (nome, f) =>
      naFila(id, async () => {
        const r = await aplicar(f);
        lembrar(nome, fatiaDe(r.antes), fatiaDe(r.depois));
      }),
    [id, aplicar, lembrar],
  );

  const mudarCorte = useCallback<Edicao["mudarCorte"]>(
    (nome, f) =>
      naFila(id, async () => {
        const r = await aplicar(f);
        const [a, d] = [aceites(r.antes), aceites(r.depois)];
        const mudadas = r.depois.corte.sugestoes.filter((s) => a.has(s.id) !== d.has(s.id)).map((s) => s.id);
        const novos = r.depois.corte.transcricoes
          .filter((t) => !r.antes.corte.transcricoes.some((x) => x.bruto_id === t.bruto_id))
          .map((t) => t.bruto_id);
        // Se os clips mudarem enquanto se faz a conta (ex.: tirou-se um bruto), refaz-se com os de agora.
        let actual = r.depois;
        for (;;) {
          const base = JSON.stringify(clipsDeVideo(actual));
          const { clips, avisos } = await corteAcertar(actual, mudadas, novos);
          let serviu = false;
          const x = await aplicar((p) => {
            serviu = JSON.stringify(clipsDeVideo(p)) === base;
            return serviu ? comClips(p, clips, p.linha_do_tempo.editada_a_mao) : p;
          });
          if (serviu) {
            if (nome) lembrar(nome, fatiaDe(r.antes), fatiaDe(x.depois));
            return avisos;
          }
          actual = x.depois;
        }
      }),
    [id, aplicar, lembrar],
  );

  const voltarAoAutomatico = useCallback(
    () =>
      naFila(id, async () => {
        const agora = (await aplicar((p) => p)).depois;
        const montada = await corteMontar(agora);
        const clips = montada.faixas.find((f) => f.tipo === "video")?.clips ?? [];
        const r = await aplicar((p) => comClips(p, clips, false));
        lembrar("Voltar ao corte automático", fatiaDe(r.antes), fatiaDe(r.depois));
      }),
    [id, aplicar, lembrar],
  );

  const andar = useCallback<Edicao["andar"]>(
    (sentido) =>
      naFila(id, async () => {
        const h = historicos.get(id) ?? HISTORICO_VAZIO;
        let feito: ReturnType<typeof andarNoHistorico> = null;
        await aplicar((p) => {
          feito = andarNoHistorico(p, h, sentido);
          return feito?.p ?? p;
        });
        const r = feito as ReturnType<typeof andarNoHistorico>;
        // O projecto mudou por outro lado (tirou-se um bruto, chegou uma análise): os passos antigos já não servem.
        porHistorico(id, r ? r.h : HISTORICO_VAZIO);
        return r?.nome ?? null;
      }),
    [id, aplicar],
  );

  return { editar, mudarCorte, voltarAoAutomatico, andar, historico };
}
