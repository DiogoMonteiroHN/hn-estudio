// O módulo Foto de ponta a ponta, sem Hub: abrir uma fotografia, pôr texto e luz, guardar sozinho, exportar nos quatro
// formatos, não gravar por cima do original, e abrir de novo. A fotografia é desenhada aqui.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { crc32, deflateSync } from "node:zlib";

/** Um PNG 1080×1350 com um degradê e um quadrado, escrito à mão: não precisa do ffmpeg. */
export function gerarFotografia(ficheiro) {
  const [l, a] = [1080, 1350];
  const cru = Buffer.alloc((l * 3 + 1) * a);
  for (let y = 0; y < a; y++) {
    for (let x = 0; x < l; x++) {
      const i = y * (l * 3 + 1) + 1 + x * 3;
      const dentro = x > 340 && x < 740 && y > 600 && y < 1000;
      cru.set(dentro ? [194, 24, 91] : [255 - (y >> 4), 225 - (x >> 4), 210], i);
    }
  }
  const bloco = (tipo, dados) => {
    const corpo = Buffer.concat([Buffer.from(tipo), dados]);
    const [n, c] = [Buffer.alloc(4), Buffer.alloc(4)];
    n.writeUInt32BE(dados.length);
    c.writeUInt32BE(crc32(corpo));
    return Buffer.concat([n, corpo, c]);
  };
  const cabeca = Buffer.alloc(13);
  cabeca.writeUInt32BE(l, 0);
  cabeca.writeUInt32BE(a, 4);
  cabeca.set([8, 2, 0, 0, 0], 8);
  writeFileSync(ficheiro, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloco("IHDR", cabeca), bloco("IDAT", deflateSync(cru)), bloco("IEND", Buffer.alloc(0))]));
  return ficheiro;
}

export async function testarFoto(browser, erros, { capturas, exportar, fotografia, passar, falhar }) {
  const nome = "foto: abrir, texto, luz, guardar, exportar e abrir de novo";
  const js = (f, ...a) => browser.execute(f, ...a);
  const carregar = async (texto, onde = "main") => {
    const r = await js((t, o) => {
      const b = [...document.querySelectorAll(`${o} button`)].find((x) => (x.getAttribute("aria-label") ?? x.textContent ?? "").trim().startsWith(t));
      if (!b || b.disabled) return false;
      b.click();
      return true;
    }, texto, onde);
    if (!r) throw new Error(`não há «${texto}» para carregar`);
  };
  const esperar = (f, msg, ms = 15_000) => browser.waitUntil(f, { timeout: ms, interval: 150, timeoutMsg: msg });
  const ha = (s) => js((x) => Boolean(document.querySelector(x)), s);
  const guardado = () => esperar(() => ha(".foto-guardado.guardado"), "não se guardou sozinho");
  /** Quantas cores diferentes há na tela: uma tela por desenhar tem uma. */
  const cores = () => js(() => {
    const c = document.querySelector("canvas.foto-imagem");
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    return new Set(Array.from({ length: 400 }, (_, i) => { const p = Math.floor((i * d.length) / 1600) * 4; return `${d[p]},${d[p + 1]},${d[p + 2]}`; })).size;
  });
  const tirar = (n) => browser.saveScreenshot(path.join(capturas, n));
  try {
    await js(() => { window.__hnTeste.tema("claro"); window.__hnTeste.ir("foto"); });
    await esperar(() => ha(".foto-medidas"), "a página da Foto não abriu");
    await carregar("Abrir um ficheiro");
    await esperar(() => ha("canvas.foto-imagem"), "a fotografia não abriu", 40_000);
    await esperar(async () => (await cores()) > 20, "a fotografia não se desenhou");

    // Texto: a ferramenta pelo atalho, um clique na imagem, e escreve-se no painel.
    await js(() => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "t", bubbles: true })));
    const tela = await browser.$("canvas.foto-imagem");
    await browser.action("pointer").move({ origin: tela, x: -60, y: -120 }).down().pause(60).up().perform();
    await esperar(() => ha("textarea.foto-texto"), "o texto não nasceu com o clique");
    await browser.$("textarea.foto-texto").setValue("Cores novas");
    await esperar(() => js(() => [...document.querySelectorAll(".foto-camada-nome")].some((x) => x.textContent === "Cores novas")), "o texto não chegou à camada");

    await carregar("Acrescentar");
    await carregar("Luz", ".foto-menu");
    await esperar(() => js(() => document.querySelectorAll(".foto-camada").length === 3), "a camada de luz não apareceu");
    await guardado();
    await tirar("claro-80-foto.png");
    await js(() => window.__hnTeste.tema("escuro"));
    await browser.pause(400);
    await tirar("escuro-80-foto.png");

    await carregar("Exportar");
    for (const f of ["JPG", "PNG", "WebP", "PSD"]) {
      await carregar(f, "dialog");
      await carregar("Escolher onde gravar", "dialog");
      await esperar(() => ha(".foto-feito"), `o ${f} não se exportou`, 30_000);
    }
    const base = path.basename(fotografia, ".png");
    const png = readFileSync(path.join(exportar, `${base}.png`));
    if (png.readUInt32BE(16) !== 1080 || png.readUInt32BE(20) !== 1350) throw new Error(`o PNG saiu ${png.readUInt32BE(16)}×${png.readUInt32BE(20)}`);
    if (readFileSync(path.join(exportar, `${base}.psd`)).toString("latin1", 0, 4) !== "8BPS") throw new Error("o PSD não é um PSD");
    for (const f of ["jpg", "webp"]) if (!existsSync(path.join(exportar, `${base}.${f}`))) throw new Error(`falta o ${f}`);
    await carregar("Fechar", "dialog");

    // Sair, voltar pela lista, e está tudo como ficou.
    await js(() => window.__hnTeste.ir("foto"));
    await esperar(() => ha(".foto-recentes button"), "o trabalho não aparece na lista");
    await js(() => document.querySelector(".foto-recentes button").click());
    await esperar(() => js(() => document.querySelectorAll(".foto-camada").length === 3), "ao abrir de novo faltam camadas");
    const novos = await erros();
    if (novos.length) throw new Error(`erros na consola: ${novos.join(" | ")}`);
    passar(nome);
  } catch (err) {
    falhar(nome, `${err.message} — ${await js(() => document.querySelector("main")?.innerText.slice(0, 400) ?? "").catch(() => "")}`);
    await tirar("FALHOU-foto.png").catch(() => undefined);
  } finally {
    await js(() => window.__hnTeste.ir("hoje", null)).catch(() => undefined);
  }
}
