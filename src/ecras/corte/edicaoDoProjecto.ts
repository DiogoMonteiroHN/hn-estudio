// F1 · Mudanças ao corte que podem acabar tarde e o histórico de desfazer, por projecto. Vive fora do ecrã: a análise e
// as decisões continuam quando se sai do Corte.
import { useMemo, useSyncExternalStore } from "react";
import { corteAcertar, corteMontar } from "./api";
import { andarNoHistorico, clipsDeVideo, comClips, duracaoDoClip, fatiaDe, HISTORICO_VAZIO, registar, type Fatia, type Historico } from "./edicao";
import { alterarProjecto, type Clip, type Projecto } from "./projecto";
import { comOsDeCima } from "../ia/decisoes";
import { camaraAteAoFim, comORecorteInteiro } from "../ia/publicidade";
import { ePublicidade } from "../imagem/acabamento";
import { fechoMs } from "../motion/tempos";
import { ritmoAcabar, ritmoEncaixar, ritmoEntrada, type Encaixe } from "../ritmo/api"; // ritmo
import { comComeco } from "../ritmo/momentos";
import { contadas, musicaDe } from "../ritmo/ritmo";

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
const baseDe = (p: Projecto) => JSON.stringify([p.linha_do_tempo, p.ritmo, p.imagem, p.sons]);
const aceites = (p: Projecto) => new Set(p.corte.sugestoes.filter((s) => s.estado === "aceite").map((s) => s.id));

export function comEncaixe(p: Projecto, e: Pick<Encaixe, "clips" | "acertos">): Projecto {
  const editada = p.linha_do_tempo.editada_a_mao;
  const q = { ...comClips(p, e.clips, editada), ritmo: { ...p.ritmo, acertos: e.acertos } };
  return editada ? q : camaraAteAoFim(q);
}

/** A música a começar no sítio que a conta deu, e os cortes acertados a ela. */
export const comEntrada = (p: Projecto, { comeco, encaixe }: Awaited<ReturnType<typeof ritmoEntrada>>): Projecto => {
  const q = comeco ? comComeco(p, comeco) : p;
  return encaixe ? comEncaixe(q, encaixe) : q;
};

/** Vídeos em que se desfez «A música acaba com o vídeo»: até se fechar o editor, ela não volta para lá sozinha. */
const quietas = new Set<string>();

/** Foi a montagem que pôs a música a entrar com a gama ou com o logótipo, ou a acabar com o vídeo. Mudou o sítio deles: ela volta a acertar-se. */
async function comAMusicaNoSitio(p: Projecto): Promise<Projecto> {
  const m = musicaDe(p);
  if (!m || !contadas(p)) return p;
  const anuncio = ePublicidade(p);
  // Do princípio e sem ninguém o ter escolhido: à primeira o final não cabia no vídeo, e agora pode caber.
  const porCaber = !p.ritmo.inicio_por && m.inicio_no_ficheiro_ms === 0 && !anuncio && !quietas.has(`${p.id} ${m.caminho}`);
  if (p.ritmo.inicio_por !== "montagem" && !porCaber) return p;
  // Um anúncio sem sons próprios deixa a música onde está, se ela ainda chegar ao fim.
  const total = clipsDeVideo(p).reduce((t, c) => t + duracaoDoClip(c), 0) + fechoMs(p);
  if (anuncio && !p.som.momentos && m.duracao_ms - m.inicio_no_ficheiro_ms >= total) return p;
  // Se a conta falhar, fica onde estava: o corte que se mudou é que não se perde.
  const r = await ritmoEntrada(p, false).catch(() => null);
  return r ? comEntrada(p, r) : p;
}
/** Quando entra o último plano e quando acaba, e o cartão a seguir: é aí que a música bate. E que música é. */
const ondeBate = (p: Projecto) => JSON.stringify([musicaDe(p)?.caminho, clipsDeVideo(p).slice(-1).map((c) => [c.posicao_ms, duracaoDoClip(c)]), ePublicidade(p), fechoMs(p)]);
const seMudou = async (antes: Projecto, p: Projecto): Promise<Projecto> => {
  const agora = musicaDe(p)?.caminho;
  if (musicaDe(antes)?.caminho !== agora) quietas.delete(`${p.id} ${agora}`); // escolheu-se outra vez
  return ondeBate(antes) === ondeBate(p) ? p : comAMusicaNoSitio(p);
};

/** A linha do tempo com estes clips e o que vai com eles, quando se monta do zero: a cor e os efeitos da receita, e os cortes nas batidas. */
type Montado = Pick<Projecto, "linha_do_tempo" | "ritmo" | "imagem" | "sons">;
async function montado(antes: Projecto, p: Projecto, clips: Clip[]): Promise<Montado> {
  const editada = p.linha_do_tempo.editada_a_mao;
  const q = comClips(editada ? p : comORecorteInteiro(p), clips, editada);
  if (editada) return seMudou(antes, q);
  const { cor, imagem } = q.ritmo.visual;
  const feito = q.ritmo.encaixar || cor || imagem ? await ritmoAcabar(q) : { ...q, ritmo: { ...q.ritmo, acertos: [] } };
  return comAMusicaNoSitio(camaraAteAoFim(feito));
}
const comMontado = (p: Projecto, { linha_do_tempo, ritmo, imagem, sons }: Montado): Projecto => ({ ...p, linha_do_tempo, ritmo, imagem, sons });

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

/** As mudanças num projecto, vão pelo ficheiro dele: se nenhum ecrã o tiver aberto, gravam-se à mesma no projecto certo. */
export function edicaoDe(caminho: string, id: string): Omit<Edicao, "historico"> {
  /** Aplica `f`; devolve o projecto antes e depois. */
  const aplicar = async (f: (p: Projecto) => Projecto) => {
    let antes: Projecto | null = null;
    const depois = await alterarProjecto(caminho, id, (p) => {
      antes = p;
      return f(p);
    });
    if (!depois || !antes) throw new Error(OUTRA_PECA);
    return { antes: antes as Projecto, depois };
  };
  /** Põe a conta feita sobre `actual`. Se os clips mudarem enquanto se faz (ex.: tirou-se um bruto), refaz-se com os de agora. */
  const assentar = async (actual: Projecto, conta: (p: Projecto) => Promise<Montado>): Promise<Projecto> => {
    for (;;) {
      const base = baseDe(actual);
      const feito = await conta(actual);
      let serviu = false;
      const x = await aplicar((p) => {
        serviu = baseDe(p) === base;
        return serviu ? comMontado(p, feito) : p;
      });
      if (serviu) return x.depois;
      actual = x.depois;
    }
  };
  const lembrar = (nome: string, antes: Fatia, depois: Fatia) => porHistorico(id, registar(historicos.get(id) ?? HISTORICO_VAZIO, { nome, antes, depois }));

  const editar: Edicao["editar"] = (nome, f) =>
    naFila(id, async () => {
      const r = await aplicar(f);
      const depois = ondeBate(r.antes) === ondeBate(r.depois) ? r.depois : await assentar(r.depois, (p) => seMudou(r.antes, p));
      lembrar(nome, fatiaDe(r.antes), fatiaDe(depois));
    });

  const mudarCorte: Edicao["mudarCorte"] = (nome, f) =>
    naFila(id, async () => {
      const r = await aplicar((p) => comOsDeCima(p, f(p)));
      const [a, d] = [aceites(r.antes), aceites(r.depois)];
      const mudadas = r.depois.corte.sugestoes.filter((s) => a.has(s.id) !== d.has(s.id)).map((s) => s.id);
      const novos = r.depois.corte.transcricoes
        .filter((t) => !r.antes.corte.transcricoes.some((x) => x.bruto_id === t.bruto_id))
        .map((t) => t.bruto_id);
      let avisos: string[] = [];
      const depois = await assentar(r.depois, async (p) => {
        const x = await corteAcertar(p, mudadas, novos);
        avisos = x.avisos;
        return montado(r.antes, p, x.clips);
      });
      if (nome) lembrar(nome, fatiaDe(r.antes), fatiaDe(depois));
      return avisos;
    });

  const voltarAoAutomatico = () =>
    naFila(id, async () => {
      const antes = (await aplicar((p) => p)).depois;
      const depois = await assentar(antes, async (p) => {
        const clips = (await corteMontar(p)).faixas.find((f) => f.tipo === "video")?.clips ?? [];
        return montado(antes, { ...p, linha_do_tempo: { ...p.linha_do_tempo, editada_a_mao: false } }, clips);
      });
      lembrar("Voltar ao corte automático", fatiaDe(antes), fatiaDe(depois));
    });

  const encaixar: Edicao["encaixar"] = (nome, aPedido, f) =>
    naFila(id, async () => {
      const r = await aplicar(f);
      let e!: Encaixe;
      const depois = await assentar(r.depois, async (p) => {
        e = await ritmoEncaixar(p, aPedido);
        return seMudou(r.antes, comEncaixe(p, e));
      });
      if (nome) lembrar(nome, fatiaDe(r.antes), fatiaDe(depois));
      return e;
    });

  const transformar: Edicao["transformar"] = (nome, f) =>
    naFila(id, async () => {
      // A revisão e a hora são de quem grava: não contam como mudança.
      const semGravacao = (p: Projecto) => JSON.stringify({ ...p, revisao: 0, gravado_em: "" });
      let actual = (await aplicar((p) => p)).depois;
      for (;;) {
        const base = semGravacao(actual);
        const feito = await f(actual);
        const novo = await seMudou(actual, feito.linha_do_tempo.editada_a_mao ? feito : camaraAteAoFim(feito));
        let serviu = false;
        const x = await aplicar((p) => {
          serviu = semGravacao(p) === base;
          return serviu ? { ...novo, revisao: p.revisao, gravado_em: p.gravado_em } : p;
        });
        if (serviu) return lembrar(nome, fatiaDe(x.antes), fatiaDe(x.depois));
        actual = x.depois;
      }
    });

  const andar: Edicao["andar"] = (sentido) =>
    naFila(id, async () => {
      const h = historicos.get(id) ?? HISTORICO_VAZIO;
      let feito: ReturnType<typeof andarNoHistorico> = null;
      const { antes, depois } = await aplicar((p) => {
        feito = andarNoHistorico(p, h, sentido);
        return feito?.p ?? p;
      });
      // Desfez-se o sítio da música, e não um corte que a tivesse levado atrás.
      if (antes.ritmo?.inicio_por === "montagem" && !depois.ritmo.inicio_por && ondeBate(antes) === ondeBate(depois)) quietas.add(`${id} ${musicaDe(depois)?.caminho}`);
      const r = feito as ReturnType<typeof andarNoHistorico>;
      // O projecto mudou por outro lado (tirou-se um bruto, chegou uma análise): os passos antigos já não servem.
      porHistorico(id, r ? r.h : HISTORICO_VAZIO);
      return r?.nome ?? null;
    });

  return { editar, mudarCorte, voltarAoAutomatico, encaixar, transformar, andar };
}

export function useEdicao(caminho: string, id: string): Edicao {
  const historico = useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => ouvintes.delete(f);
    },
    () => historicos.get(id) ?? HISTORICO_VAZIO,
  );
  const accoes = useMemo(() => edicaoDe(caminho, id), [caminho, id]);
  return { ...accoes, historico };
}
