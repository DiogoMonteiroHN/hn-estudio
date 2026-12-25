// A cor com que os brutos foram filmados, antes de se montar: um sem etiqueta em que a imagem não chega para saber se é log, e os que o editor
// não sabe converter. Só funções puras.
import { calados, naAula, serve } from "../camaras/camaras.ts";
import { clipsDeVideo } from "./edicao.ts";
import type { Bruto, FicheiroDaCamara, Projecto } from "./projecto";

const PRECISOS = 2;
const porSaber = (b: Bruto) => b.media.largura !== null && !b.media.cor.curva;

/**
 * Se dois ou mais dos outros também não tinham etiqueta e a imagem mostrou que não são log, e nenhum da peça é log, este é como eles: vieram do
 * mesmo sítio. Senão o vídeo ficava por acabar por causa de um ficheiro. Volta também o nome dos que se decidiram assim, para se dizer.
 */
export function comCorDosVizinhos(p: Projecto): { projecto: Projecto; quais: string[] } {
  const quais = p.brutos.filter(porSaber);
  const pelaImagem = p.brutos.filter((b) => b.media.cor.fonte === "imagem").length;
  const ha_log = p.brutos.some((b) => b.media.cor.curva && b.media.cor.curva !== "rec709");
  if (quais.length === 0 || pelaImagem < PRECISOS || ha_log) return { projecto: p, quais: [] };
  const brutos = p.brutos.map((b) => (porSaber(b) ? { ...b, media: { ...b.media, cor: { curva: "rec709", gamut: "rec709", fonte: "vizinhos" } } } : b));
  return { projecto: { ...p, brutos }, quais: quais.map((b) => b.nome) };
}

/** As curvas que o editor sabe tratar. A lista que manda é a de `verificar`, em src-tauri/src/corte/exportar.rs. */
const CONVERTE = new Set(["s-log3", "rec709", "s-cinetone"]);
const HDR: Record<string, string> = { hlg: "HDR (HLG)", pq: "HDR (PQ)" };

/**
 * Os brutos com imagem filmados numa cor que o editor não converte: com um deles no vídeo não se exportava, depois de pago. Contam também os que
 * não estão na linha do tempo, que a montagem pode ir buscar. Não conta, numa aula com várias câmaras, a que só entra se alguém a escolher: por
 * omissão vê-se a que dá o som ou, se for só um gravador, a primeira com imagem (`vista`, em camaras.ts).
 */
export function semConversao(p: Projecto): { nome: string; cor: string; da_o_som: boolean }[] {
  const converte = (b?: Bruto) => Boolean(b && b.media.largura !== null && (!b.media.cor.curva || CONVERTE.has(b.media.cor.curva)));
  const soImagem = calados(p);
  return p.brutos.flatMap((b) => {
    const curva = b.media.cor.curva;
    if (b.media.largura === null || !curva || CONVERTE.has(curva)) return [];
    const aula = (p.gravacoes ?? []).find((g) => g.confirmada && g.camaras.some((c) => c.ficheiros.some((f) => f.bruto_id === b.id)));
    const doSom = aula?.camaras.find((c) => c.id === aula.som)?.ficheiros ?? [];
    const dela = aula?.camaras.find((c) => c.ficheiros.some((f) => f.bruto_id === b.id))?.id;
    const escolhida = clipsDeVideo(p).some((c) => c.camara === dela || c.por_cima?.bruto_id === b.id);
    if (aula && soImagem.has(b.id) && doSom.length > 0 && !escolhida) {
      const de = (f: FicheiroDaCamara) => p.brutos.find((x) => x.id === f.bruto_id);
      if (doSom.every((f) => converte(de(f)))) return [];
      if (doSom.every((f) => de(f)?.media.largura === null)) {
        // Só um gravador: tem de haver, antes desta, uma câmara que se veja durante tudo o que esta gravou da aula.
        const ate = (f: FicheiroDaCamara) => naAula(f, de(f)?.media.duracao_ms ?? 0);
        const [de0, ate0] = [Math.min(...doSom.map((f) => f.inicio_ms)), Math.max(...doSom.map(ate))];
        const esta = aula.camaras.findIndex((c) => c.ficheiros.some((f) => f.bruto_id === b.id));
        const meu = aula.camaras[esta].ficheiros.find((f) => f.bruto_id === b.id)!;
        const [i, f] = [Math.max(de0, meu.inicio_ms), Math.min(ate0, ate(meu))];
        if (aula.camaras.slice(0, esta).some((c) => c.ficheiros.some((x) => serve(x) && converte(de(x)) && x.inicio_ms <= i && ate(x) >= f))) return [];
      }
    }
    return [{ nome: b.nome, cor: HDR[curva] ?? curva.toLocaleUpperCase("pt-PT"), da_o_som: doSom.some((f) => f.bruto_id === b.id) }];
  });
}
