// Várias câmaras da mesma aula: que imagem se vê em cada plano. As mesmas contas que em `src-tauri/src/camaras/mod.rs`:
// mudar aqui obriga a mudar lá. Sem DOM nem Tauri, para se poder testar.
import { clipsDeVideo, duracaoDoClip } from "../corte/edicao.ts";
import type { AjusteDeCor, Bruto, Camara, Clip, FicheiroDaCamara, Gravacao, Projecto } from "../corte/projecto";

const FOLGA_MS = 20;

export const temImagem = (b: Bruto) => b.media.largura != null || b.media.codec_video != null || b.media.audio == null;
export const serve = (f: FicheiroDaCamara) => f.acerto !== "" && Number.isFinite(f.inicio_ms) && Number.isFinite(f.relogio) && Math.abs(f.relogio - 1) < 0.01;
export const naAula = (f: FicheiroDaCamara, ms: number) => f.inicio_ms + ms * f.relogio;
export const noFicheiro = (f: FicheiroDaCamara, aulaMs: number) => (aulaMs - f.inicio_ms) / f.relogio;

/** A gravação (confirmada), a câmara e o ficheiro de um bruto. */
export function gravacaoDe(p: Projecto, brutoId: string): { gravacao: Gravacao; camara: Camara; ficheiro: FicheiroDaCamara } | null {
  for (const gravacao of p.gravacoes ?? []) {
    if (!gravacao.confirmada) continue;
    for (const camara of gravacao.camaras) {
      const ficheiro = camara.ficheiros.find((f) => f.bruto_id === brutoId && serve(f));
      if (ficheiro) return { gravacao, camara, ficheiro };
    }
  }
  return null;
}

/** Propostas à espera de resposta: ouvir os brutos antes de responder pagava a mesma aula mais do que uma vez. */
export const porConfirmar = (p: Projecto): Gravacao[] => (p.gravacoes ?? []).filter((g) => !g.confirmada && !g.recusada);

/** Os brutos que podem ser de uma aula com várias câmaras: compridos e ainda sem resposta. */
export const LONGO_PARA_AULA_MS = 60_000;
export function porProcurar(p: Projecto): Bruto[] {
  const com = new Set((p.gravacoes ?? []).flatMap((g) => g.camaras.flatMap((c) => c.ficheiros.map((f) => f.bruto_id))));
  const v = p.brutos.filter((b) => b.media.duracao_ms >= LONGO_PARA_AULA_MS);
  return v.length > 1 && v.some((b) => !com.has(b.id)) ? v : [];
}

/** Só com um microfone por agora: as outras juntam-se uma a uma. O mais comprido com som, de preferência um gravador. */
export function aMao(p: Projecto, id: () => string): Gravacao | null {
  const presos = new Set((p.gravacoes ?? []).filter((g) => g.confirmada).flatMap((g) => g.camaras.flatMap((c) => c.ficheiros.map((f) => f.bruto_id))));
  const b = p.brutos.filter((x) => x.media.audio && !presos.has(x.id)).sort((x, y) => Number(temImagem(x)) - Number(temImagem(y)) || y.media.duracao_ms - x.media.duracao_ms)[0];
  if (!b) return null;
  const som = id();
  return { id: id(), confirmada: false, som, camaras: [{ id: som, nome: temImagem(b) ? "Câmara 1" : "Gravador", cor: null, ficheiros: [{ bruto_id: b.id, inicio_ms: 0, relogio: 1, acerto: "mao", aviso: null }] }] };
}

/** Este ficheiro começa aos `inicio_ms` da aula, acertado à mão. O som não mexe. */
export function porInicio(g: Gravacao, brutoId: string, f: (inicioMs: number) => number): Gravacao {
  return { ...g, camaras: g.camaras.map((c) => ({ ...c, ficheiros: c.ficheiros.map((x) => (x.bruto_id === brutoId ? { ...x, inicio_ms: f(x.inicio_ms), acerto: "mao", aviso: null } : x)) })) };
}

/** «1:02:03,5», «−0:05» ou «12» (segundos) em ms, e ao contrário. `null` = não se percebe. */
export function lerInstante(texto: string): number | null {
  const m = /^([-−+]?)(?:(?:(\d+):)?(\d+):)?(\d+(?:[.,]\d+)?)$/.exec(texto.trim());
  if (!m) return null;
  const s = Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4].replace(",", "."));
  return Math.round(s * 1000) * (m[1] && m[1] !== "+" ? -1 : 1) || 0;
}
export function dizerInstante(ms: number): string {
  const d = Math.round(Math.abs(ms) / 10);
  const [h, min, s] = [Math.floor(d / 360_000), Math.floor(d / 6000) % 60, (d % 6000) / 100];
  return `${ms < 0 && d > 0 ? "−" : ""}${h ? `${h}:${String(min).padStart(2, "0")}` : min}:${s.toFixed(2).padStart(5, "0").replace(".", ",")}`;
}

/** Os brutos que só dão imagem: não se transcrevem nem se cortam por si. */
export function calados(p: Projecto): Set<string> {
  return new Set(
    (p.gravacoes ?? [])
      .filter((g) => g.confirmada && g.camaras.some((c) => c.id === g.som && c.ficheiros.some(serve)))
      .flatMap((g) => g.camaras.filter((c) => c.id !== g.som).flatMap((c) => c.ficheiros.map((f) => f.bruto_id))),
  );
}

export interface Vista {
  /** `Camara.id`: é o que se põe em `clip.camara`. */
  camara: string;
  nome: string;
  /** `null` = não estava a gravar em todo o plano: não se pode escolher. */
  imagem: { bruto_id: string; entrada_ms: number; saida_ms: number } | null;
}
type Trecho = Pick<Clip, "bruto_id" | "entrada_ms" | "saida_ms">;

/** Todas as câmaras deste plano, pela ordem das teclas 1, 2, 3. Vazio = o plano não é de várias câmaras. */
export function vistas(p: Projecto, c: Trecho): Vista[] {
  const de = gravacaoDe(p, c.bruto_id);
  if (!de) return [];
  const [ini, fim] = [naAula(de.ficheiro, c.entrada_ms), naAula(de.ficheiro, c.saida_ms)];
  const bruto = (id: string) => p.brutos.find((b) => b.id === id && temImagem(b));
  return de.gravacao.camaras
    .filter((x) => x.ficheiros.some((f) => bruto(f.bruto_id)))
    .map((x) => {
      for (const f of x.ficheiros.filter(serve)) {
        const dura = bruto(f.bruto_id)?.media.duracao_ms;
        if (dura === undefined) continue;
        const [e, s] = [noFicheiro(f, ini), noFicheiro(f, fim)];
        if (e < -FOLGA_MS || s > dura + FOLGA_MS) continue;
        const entrada_ms = Math.min(dura - 1, Math.max(0, Math.round(e)));
        return { camara: x.id, nome: x.nome, imagem: { bruto_id: f.bruto_id, entrada_ms, saida_ms: Math.min(Math.max(dura, entrada_ms + 1), Math.max(entrada_ms + 1, Math.round(s))) } };
      }
      return { camara: x.id, nome: x.nome, imagem: null };
    });
}

/** A câmara que se vê mesmo: a escolhida; se não gravava, a do som; se essa não tem imagem, a primeira que tenha. */
export function vista(p: Projecto, c: Trecho & Pick<Clip, "camara">): Vista | null {
  const de = gravacaoDe(p, c.bruto_id);
  if (!de) return null;
  const v = vistas(p, c).filter((x) => x.imagem);
  return v.find((x) => x.camara === c.camara) ?? v.find((x) => x.camara === de.camara.id) ?? v[0] ?? null;
}

/** A cor de um plano: a posta à mão ou, sem ela, a da câmara que se vê. */
export function corDoPlano(p: Projecto, c: Clip): AjusteDeCor | null {
  if (c.cor) return c.cor;
  if (deCima(p, c)) return gravacaoDe(p, c.por_cima!.bruto_id)?.camara.cor ?? null;
  const id = vista(p, c)?.camara;
  return (p.gravacoes ?? []).flatMap((g) => g.camaras).find((x) => x.id === id)?.cor ?? null;
}

/** A cor deste plano passa a ser a da câmara que se vê nele; os outros planos dela largam a sua. */
export function corParaACamara(p: Projecto, clipId: string): Projecto {
  const clips = p.linha_do_tempo.faixas.flatMap((f) => (f.tipo === "video" ? f.clips : []));
  const este = clips.find((c) => c.id === clipId && !c.por_cima);
  const id = este && vista(p, este)?.camara;
  if (!este?.cor || !id) return p;
  const cor = este.cor;
  return {
    ...p,
    gravacoes: p.gravacoes?.map((g) => ({ ...g, camaras: g.camaras.map((c) => (c.id === id ? { ...c, cor } : c)) })),
    linha_do_tempo: { ...p.linha_do_tempo, faixas: p.linha_do_tempo.faixas.map((f) => (f.tipo === "video" ? { ...f, clips: f.clips.map((c) => (!c.por_cima && vista(p, c)?.camara === id ? { ...c, cor: null } : c)) } : f)) },
  };
}

/** Sem este bruto: a câmara dele, se ficar vazia, sai; e sem o microfone já não há aula. */
export function gravacoesSem(p: Projecto, brutoId: string): Gravacao[] | undefined {
  return p.gravacoes
    ?.map((g) => ({ ...g, camaras: g.camaras.map((c) => ({ ...c, ficheiros: c.ficheiros.filter((f) => f.bruto_id !== brutoId) })).filter((c) => c.ficheiros.length > 0) }))
    .filter((g) => g.camaras.some((c) => c.id === g.som) && (g.confirmada || g.camaras.length > 1));
}

const deCima = (p: Projecto, c: Pick<Clip, "por_cima">) => (c.por_cima && p.brutos.some((b) => b.id === c.por_cima!.bruto_id) ? c.por_cima : null);

/** O plano a apontar para o ficheiro de que se lê a IMAGEM, com a mesma duração. O som lê-se sempre do plano original. */
export function imagemDoPlano<T extends Trecho & Pick<Clip, "camara" | "velocidade" | "por_cima">>(p: Projecto, c: T): T {
  const x = deCima(p, c);
  if (x) return { ...c, bruto_id: x.bruto_id, entrada_ms: x.inicio_ms, saida_ms: x.inicio_ms + duracaoDoClip(c), velocidade: 1 };
  const i = vista(p, c)?.imagem;
  if (!i || i.bruto_id === c.bruto_id) return c;
  return { ...c, ...i, velocidade: (c.velocidade * (i.saida_ms - i.entrada_ms)) / Math.max(1, c.saida_ms - c.entrada_ms) };
}

/** O que se mostra neste plano, sem olhar às câmaras: o que está por cima de quem fala ou, sem nada por cima, ele próprio. */
export const oQueSeVe = (p: Projecto, c: Clip): Clip => (deCima(p, c) ? imagemDoPlano(p, c) : c);

/**
 * Os planos como se vêem, com os lados de um plano por cima que atravessa cortes da fala juntos: para quem vê é um plano só, e o que se
 * mede ou escolhe para um tem de ser igual nos outros, senão a imagem salta no corte.
 */
export function imagensSeguidas(p: Projecto): { clips: Clip[]; visto: Clip }[] {
  const v: { clips: Clip[]; visto: Clip }[] = [];
  for (const c of clipsDeVideo(p)) {
    const [visto, antes] = [imagemDoPlano(p, c), v[v.length - 1]];
    if (c.por_cima && antes?.visto.por_cima && antes.visto.bruto_id === visto.bruto_id && antes.visto.saida_ms === visto.entrada_ms) {
      antes.clips.push(c);
      antes.visto = { ...antes.visto, saida_ms: visto.saida_ms };
    } else v.push({ clips: [c], visto });
  }
  return v;
}

/** O projecto como se VÊ: cada plano a apontar para o ficheiro da câmara dele, ou do que está por cima, e com a cor certa. */
export function comoSeVe(p: Projecto): Projecto {
  if (!(p.gravacoes ?? []).some((g) => g.confirmada) && !p.linha_do_tempo.faixas.some((f) => f.clips.some((c) => c.por_cima))) return p;
  const faixas = p.linha_do_tempo.faixas.map((f) => (f.tipo === "video" ? { ...f, clips: f.clips.map((c) => ({ ...imagemDoPlano(p, c), cor: corDoPlano(p, c) })) } : f));
  return { ...p, linha_do_tempo: { ...p.linha_do_tempo, faixas } };
}
