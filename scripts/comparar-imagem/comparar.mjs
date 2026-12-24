// Imagem · Compara o visor com a exportação, ponto a ponto: a mesma carta de cores passa pelo programa do visor
// (src/ecras/imagem/motor.ts, num Chromium) e pelo caminho da exportação (ffmpeg + imagem/motor.rs).
//   node scripts/comparar-imagem/comparar.mjs
//   HN_VER=<pasta> … guarda também as imagens dos dois lados
// Precisa de ffmpeg no PATH e do Playwright (instalado à parte: não é dependência do editor).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { chromium } = createRequire(import.meta.url)("playwright");
const [L, A] = [270, 480];
/** Média e pior ponto, em níveis de 0 a 255. O pior dá folga porque a nitidez aumenta os arredondamentos de 1 nível da cor. */
const FOLHAS = ["estrela", "nome|#E60F7D|Açaí 12", "titulo|#FFFFFF|NOVO"];
/** Os casos com um bruto deitado, de que só se vê uma parte (`casos_deitados`, em corte/exportar.rs), e o centro do recorte de cada um. */
const DEITADA = 854;
const DEITADOS = { recorte: [0.25, 0.5], "recorte-na-borda": [1, 0.5], "recorte-firme": [0.25, 0.5], "recorte-com-tudo": [0.25, 0.5] };
const MEDIA = 0.6;
const PIOR = 6;

const pasta = mkdtempSync(path.join(tmpdir(), "hn-comparar-"));
try {
  execFileSync("cargo", ["test", "--lib", "escrever_a_referencia_do_visor", "--", "--ignored"], {
    cwd: path.join(raiz, "src-tauri"), env: { ...process.env, HN_REFERENCIA: pasta }, stdio: ["ignore", "ignore", "inherit"],
  });
  const { outputFiles } = await build({
    stdin: { contents: 'export * from "./motor"; export * from "./lerEfeitos"; export * from "../camadas/mascaras";', resolveDir: path.join(raiz, "src/ecras/imagem") },
    bundle: true, write: false, format: "iife", globalName: "motor",
  });
  const navegador = await chromium.launch();
  const pagina = await navegador.newPage();
  await pagina.addScriptTag({ content: outputFiles[0].text });
  const b64 = (f) => readFileSync(path.join(pasta, f)).toString("base64");
  let falhou = false;
  for (const caso of ["ajuste", "rodas-e-curvas", "uma-cor", "nitidez", "cantos", "grao", "halo", "profundidade", "pelicula-com-tudo", "zoom", "efeitos", "luz", "luz-com-tudo", "cena", "cena-com-tudo", "golpe", "tudo", "camadas-desfocar", "camadas-luzes", "camadas-com-tudo", "camadas-texto", "camadas-so-mascara", "camadas-foco", "camadas-foco-atras", ...Object.keys(DEITADOS)]) {
    const visor = await pagina.evaluate(async ([carta, tabelas, l, a, quadros, folhas, mascara, largura, centro]) => {
      const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
      const rgb = bytes(carta);
      const img = new ImageData(largura, a);
      for (let i = 0; i < largura * a; i++) img.data.set([rgb[3 * i], rgb[3 * i + 1], rgb[3 * i + 2], 255], 4 * i);
      const tela = Object.assign(document.createElement("canvas"), { width: l, height: a });
      const m = motor.MotorDoVisor.criar(tela);
      if (!m) throw new Error("sem WebGL2");
      m.porTabelas(motor.lerTabelas(bytes(tabelas).buffer));
      for (const [chave, f] of folhas) m.porFolha(chave, motor.lerFolha(bytes(f).buffer));
      m.desenhar(img, [largura, a], [l, a], 3, 0, motor.lerQuadros(bytes(quadros).buffer).quadros[3] ?? null, null, (await motor.lerFotogramas(bytes(mascara).buffer))[0], centro);
      const c = Object.assign(document.createElement("canvas"), { width: l, height: a }).getContext("2d");
      c.drawImage(tela, 0, 0);
      const d = Array.from(c.getImageData(0, 0, l, a).data).filter((_, i) => i % 4 !== 3);
      m.largar();
      return d;
    }, [b64(caso in DEITADOS ? "deitada.rgb" : "carta.rgb"), b64(`${caso}.tabelas`), L, A, b64(`${caso}.quadros`), FOLHAS.map((c, k) => [c, b64(`folha-${k}`)]), b64("mascara"), caso in DEITADOS ? DEITADA : L, DEITADOS[caso] ?? null]);
    const exporta = readFileSync(path.join(pasta, `${caso}.rgb`));
    let soma = 0;
    let pior = 0;
    let onde = 0;
    visor.forEach((v, i) => {
      const d = Math.abs(v - exporta[i]);
      soma += d;
      if (d > pior) [pior, onde] = [d, i];
    });
    const media = soma / visor.length;
    // A luz das camadas e a faixa da luz de publicidade (até 1,3 vezes) aumentam também as diferenças que o zoom e a nitidez já traziam:
    // o zoom sozinho chega a 5. A luz de publicidade sozinha («cena») tem de dar o mesmo dos dois lados.
    const bem = media <= MEDIA && pior <= (caso === "camadas-com-tudo" || caso === "cena-com-tudo" ? 8 : PIOR);
    falhou ||= !bem;
    const p = Math.floor(onde / 3);
    if (process.env.HN_VER) {
      for (const [de, pontos] of [["visor", visor], ["video", exporta]]) {
        execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-video_size", `${L}x${A}`, "-i", "-", path.join(process.env.HN_VER, `${caso}-${de}.png`)], { input: Buffer.from(pontos) });
      }
    }
    console.log(`${bem ? "igual " : "DIFERE"} ${caso.padEnd(15)} média ${media.toFixed(3)} · pior ${pior} em (${p % L}, ${Math.floor(p / L)})`);
  }
  // As transições. O desfocado faz-se a metade do tamanho na exportação e inteiro no visor: a folga é maior, mas pequena.
  for (const nome of ["movimento", "movimento-baixo", "aproximacao", "foco", "luz", "recortes"]) {
    const deitados = nome === "recortes";
    for (const n of [13, 18, 20, 26]) {
      const visor = await pagina.evaluate(([um, outro, tabelas, janela, l, a, n, largura, centros]) => {
        const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
        const imagem = (s) => {
          const rgb = bytes(s);
          const img = new ImageData(largura, a);
          for (let i = 0; i < largura * a; i++) img.data.set([rgb[3 * i], rgb[3 * i + 1], rgb[3 * i + 2], 255], 4 * i);
          return img;
        };
        const tela = Object.assign(document.createElement("canvas"), { width: l, height: a });
        const m = motor.MotorDoVisor.criar(tela);
        const t = motor.lerTabelas(bytes(tabelas).buffer);
        const plano = (s, k) => ({ fonte: imagem(s), medidas: [largura, a], tabelas: t, quadro: null, centro: centros[k] });
        m.desenharPassagem(plano(um, 0), plano(outro, 1), JSON.parse(atob(janela)), [l, a], n);
        const c = Object.assign(document.createElement("canvas"), { width: l, height: a }).getContext("2d");
        c.drawImage(tela, 0, 0);
        const d = Array.from(c.getImageData(0, 0, l, a).data).filter((_, i) => i % 4 !== 3);
        m.largar();
        return d;
      }, [b64(deitados ? "deitada.rgb" : "carta.rgb"), b64(deitados ? "deitada.rgb" : "outra.rgb"), b64("neutro.tabelas"), b64(`${nome}.janela`), L, A, n, deitados ? DEITADA : L, deitados ? [DEITADOS.recorte, DEITADOS["recorte-na-borda"]] : [null, null]]);
      const exporta = readFileSync(path.join(pasta, `${nome}-${n}.rgb`));
      const d = visor.map((v, i) => Math.abs(v - exporta[i]));
      const media = d.reduce((x, y) => x + y, 0) / d.length;
      const maus = d.filter((x) => x > 24).length / d.length;
      const bem = media <= 1.5 && maus < 0.002;
      falhou ||= !bem;
      if (process.env.HN_VER) {
        for (const [de, pontos] of [["visor", visor], ["video", exporta]]) {
          execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-video_size", `${L}x${A}`, "-i", "-", path.join(process.env.HN_VER, `t-${nome}-${n}-${de}.png`)], { input: Buffer.from(pontos) });
        }
      }
      console.log(`${bem ? "igual " : "DIFERE"} ${`${nome} ${n}`.padEnd(18)} média ${media.toFixed(3)} · longe ${(maus * 100).toFixed(2)} % · pior ${d.reduce((x, y) => Math.max(x, y), 0)}`);
    }
  }
  await navegador.close();
  process.exitCode = falhou ? 1 : 0;
} finally {
  rmSync(pasta, { recursive: true, force: true });
}
