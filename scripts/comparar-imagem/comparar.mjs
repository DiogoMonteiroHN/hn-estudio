// Imagem · Compara o visor com a exportação, ponto a ponto: a mesma carta de cores passa pelo programa do visor
// (src/ecras/imagem/motor.ts, num Chromium) e pelo caminho da exportação (ffmpeg + imagem/motor.rs).
//   node scripts/comparar-imagem/comparar.mjs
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
const MEDIA = 0.6;
const PIOR = 6;

const pasta = mkdtempSync(path.join(tmpdir(), "hn-comparar-"));
try {
  execFileSync("cargo", ["test", "--lib", "escrever_a_referencia_do_visor", "--", "--ignored"], {
    cwd: path.join(raiz, "src-tauri"), env: { ...process.env, HN_REFERENCIA: pasta }, stdio: ["ignore", "ignore", "inherit"],
  });
  const { outputFiles } = await build({ entryPoints: [path.join(raiz, "src/ecras/imagem/motor.ts")], bundle: true, write: false, format: "iife", globalName: "motor" });
  const navegador = await chromium.launch();
  const pagina = await navegador.newPage();
  await pagina.addScriptTag({ content: outputFiles[0].text });
  const b64 = (f) => readFileSync(path.join(pasta, f)).toString("base64");
  let falhou = false;
  for (const caso of ["ajuste", "rodas-e-curvas", "uma-cor", "nitidez", "cantos", "grao", "tudo"]) {
    const visor = await pagina.evaluate(([carta, tabelas, l, a]) => {
      const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
      const rgb = bytes(carta);
      const img = new ImageData(l, a);
      for (let i = 0; i < l * a; i++) img.data.set([rgb[3 * i], rgb[3 * i + 1], rgb[3 * i + 2], 255], 4 * i);
      const tela = Object.assign(document.createElement("canvas"), { width: l, height: a });
      const m = motor.MotorDoVisor.criar(tela);
      if (!m) throw new Error("sem WebGL2");
      m.porTabelas(motor.lerTabelas(bytes(tabelas).buffer));
      m.desenhar(img, [l, a], [l, a], 3);
      const c = Object.assign(document.createElement("canvas"), { width: l, height: a }).getContext("2d");
      c.drawImage(tela, 0, 0);
      const d = Array.from(c.getImageData(0, 0, l, a).data).filter((_, i) => i % 4 !== 3);
      m.largar();
      return d;
    }, [b64("carta.rgb"), b64(`${caso}.tabelas`), L, A]);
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
    const bem = media <= MEDIA && pior <= PIOR;
    falhou ||= !bem;
    const p = Math.floor(onde / 3);
    console.log(`${bem ? "igual " : "DIFERE"} ${caso.padEnd(15)} média ${media.toFixed(3)} · pior ${pior} em (${p % L}, ${Math.floor(p / L)})`);
  }
  await navegador.close();
  process.exitCode = falhou ? 1 : 0;
} finally {
  rmSync(pasta, { recursive: true, force: true });
}
