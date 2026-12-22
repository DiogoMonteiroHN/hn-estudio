// F1 · Mudanças ao corte que podem acabar tarde e o histórico de desfazer, por projecto. Vive fora do ecrã: a análise e
// as decisões continuam quando se sai do Corte.
import { useCallback, useSyncExternalStore } from "react";
import { corteAcertar, corteMontar } from "./api";
import { andarNoHistorico, clipsDeVideo, comClips, fatiaDe, HISTORICO_VAZIO, registar, type Fatia, type Historico } from "./edicao";
import { alterarProjecto, type Clip, type Projecto } from "./projecto";
import { ritmoAcabar, ritmoEncaixar, type Encaixe } from "../ritmo/api"; // ritmo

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
/** Se isto mudar enquanto se faz a conta, a conta refaz-se. */
const baseDe = (p: Projecto) => JSON.stringify([p.linha_do_tempo, p.ritmo, p.imagem]);
const aceites = (p: Projecto) => new Set(p.corte.sugestoes.filter((s) => s.estado === "aceite").map((s) => s.id));

const comEncaixe = (p: Projecto, e: Pick<Encaixe, "clips" | "acertos">): Projecto => ({
  ...comClips(p, e.clips, p.linha_do_tempo.editada_a_mao),
  ritmo: { ...p.ritmo, acertos: e.acertos },
});

/** Os clips e o que vai com eles, quando se monta do zero: a cor e os efeitos da receita, e os cortes nas batidas. */
type Montado = Pick<Projecto, "imagem"> & Pick<Encaixe, "clips" | "acertos">;
async function acabar(p: Projecto, clips: Clip[]): Promise<Montado> {
  const { cor, imagem } = p.ritmo.visual;
  if (!p.ritmo.encaixar && !cor && !imagem) return { clips, acertos: [], imagem: p.imagem };
  const feito = await ritmoAcabar(comClips(p, clips, false));
  return { clips: clipsDeVideo(feito), acertos: feito.ritmo.acertos, imagem: feito.imagem };
}
const comMontado = (p: Projecto, m: Montado, editada: boolean): Projecto => ({
  ...comClips(p, m.clips, editada),
  ritmo: { ...p.ritmo, acertos: m.acertos },
  imagem: m.imagem,
});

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
  /**
   * Muda o ritmo (música, quem manda, batidas) e volta a encaixar os cortes nas batidas. Sem `aPedido`, uma linha do
   * tempo editada à mão fica como está. Com `nome` entra no desfazer.
   */
  encaixar: (nome: string | null, aPedido: boolean, f: (p: Projecto) => Projecto) => Promise<Encaixe>;
  /** Muda o projecto com uma conta feita no Rust; se ele mudar entretanto, a conta refaz-se. Entra no desfazer. */
  transformar: (nome: string, f: (p: Projecto) => Promise<Projecto>) => Promise<void>;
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
          const base = baseDe(actual);
          const { clips, avisos } = await corteAcertar(actual, mudadas, novos);
          const editada = actual.linha_do_tempo.editada_a_mao;
          const feito = editada ? { clips, acertos: actual.ritmo.acertos, imagem: actual.imagem } : await acabar(actual, clips);
          let serviu = false;
          const x = await aplicar((p) => {
            serviu = baseDe(p) === base;
            return serviu ? comMontado(p, feito, editada) : p;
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
        const feito = await acabar(agora, clips);
        const r = await aplicar((p) => comMontado(p, feito, false));
        lembrar("Voltar ao corte automático", fatiaDe(r.antes), fatiaDe(r.depois));
      }),
    [id, aplicar, lembrar],
  );

  const encaixar = useCallback<Edicao["encaixar"]>(
    (nome, aPedido, f) =>
      naFila(id, async () => {
        const r = await aplicar(f);
        let actual = r.depois;
        for (;;) {
          const base = baseDe(actual);
          const e = await ritmoEncaixar(actual, aPedido);
          let serviu = false;
          const x = await aplicar((p) => {
            serviu = baseDe(p) === base;
            return serviu ? comEncaixe(p, e) : p;
          });
          if (serviu) {
            if (nome) lembrar(nome, fatiaDe(r.antes), fatiaDe(x.depois));
            return e;
          }
          actual = x.depois;
        }
      }),
    [id, aplicar, lembrar],
  );

  const transformar = useCallback<Edicao["transformar"]>(
    (nome, f) =>
      naFila(id, async () => {
        // A revisão e a hora são de quem grava: não contam como mudança.
        const semGravacao = (p: Projecto) => JSON.stringify({ ...p, revisao: 0, gravado_em: "" });
        let actual = (await aplicar((p) => p)).depois;
        for (;;) {
          const base = semGravacao(actual);
          const novo = await f(actual);
          let serviu = false;
          const x = await aplicar((p) => {
            serviu = semGravacao(p) === base;
            return serviu ? { ...novo, revisao: p.revisao, gravado_em: p.gravado_em } : p;
          });
          if (serviu) return lembrar(nome, fatiaDe(x.antes), fatiaDe(x.depois));
          actual = x.depois;
        }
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

  return { editar, mudarCorte, voltarAoAutomatico, encaixar, transformar, andar, historico };
}
