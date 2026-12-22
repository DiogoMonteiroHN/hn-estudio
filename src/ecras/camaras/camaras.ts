// Várias câmaras da mesma aula: que imagem se vê em cada plano. As mesmas contas que em `src-tauri/src/camaras/mod.rs`:
// mudar aqui obriga a mudar lá. Sem DOM nem Tauri, para se poder testar.
import type { Bruto, Camara, Clip, FicheiroDaCamara, Gravacao, Projecto } from "../corte/projecto";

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

/** O plano a apontar para o ficheiro de que se lê a IMAGEM, com a mesma duração. O som lê-se sempre do plano original. */
export function imagemDoPlano<T extends Trecho & Pick<Clip, "camara" | "velocidade">>(p: Projecto, c: T): T {
  const i = vista(p, c)?.imagem;
  if (!i || i.bruto_id === c.bruto_id) return c;
  return { ...c, ...i, velocidade: (c.velocidade * (i.saida_ms - i.entrada_ms)) / Math.max(1, c.saida_ms - c.entrada_ms) };
}
