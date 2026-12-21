// Testes ponta a ponta do HN Estúdio (Windows): abre o .exe pelo tauri-driver, percorre os ecrãs
// em tema claro e escuro, confirma o título de cada um e que não há erros na consola, e guarda
// uma captura PNG de cada ecrã em e2e/capturas/. Sai com código 1 se algum teste falhar.
//
// Variáveis: HN_APP (caminho do hn-estudio.exe), MSEDGEDRIVER (msedgedriver.exe da versão do
// WebView2), TAURI_DRIVER (opcional, por omissão «tauri-driver» do PATH), FFMPEG (opcional, para o
// vídeo de teste da Capa). Nada da empresa: o vídeo é gerado (testsrc + sine).

import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { remote } from "webdriverio";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const CAPTURAS = path.join(aqui, "capturas");
const APP = process.env.HN_APP ?? path.join(aqui, "..", "src-tauri", "target", "release", "hn-estudio.exe");
const PORTA = 4444;

/** Ecrãs a percorrer: como se chega lá e o título (h1) que tem de aparecer. */
const ECRAS = [
  { id: "inicio", barra: "Início", titulo: "A tua fila de hoje", tambem: "Entrar com a conta do Hub" },
  { id: "planos", barra: "Planos", titulo: "Lista de planos" },
  { id: "corte", barra: "Corte", titulo: "Começar uma peça" },
  { id: "cor", barra: "Cor", titulo: "Cor", tambem: "em breve" },
  { id: "motion", barra: "Motion", titulo: "Motion", tambem: "em breve" },
  { id: "audio", barra: "Áudio", titulo: "Áudio", tambem: "em breve" },
  { id: "entregar", barra: "Entregar", titulo: "Entregar", tambem: "Fazer a capa" },
  { id: "capa", titulo: "Capa", tambem: "Escolher o fotograma" },
  { id: "destino", titulo: "Para onde vai este vídeo" },
];

const resultados = [];
const falhar = (nome, motivo) => resultados.push({ nome, ok: false, motivo });
const passar = (nome, nota) => resultados.push({ nome, ok: true, motivo: nota ?? "" });

function esperarPorta(porta, ms) {
  const fim = Date.now() + ms;
  return new Promise((ok, erro) => {
    const tentar = () => {
      const s = net.connect(porta, "127.0.0.1");
      s.once("connect", () => (s.end(), ok()));
      s.once("error", () => (Date.now() > fim ? erro(new Error(`porta ${porta} não abriu`)) : setTimeout(tentar, 250)));
    };
    tentar();
  });
}

/** Vídeo de teste 1080×1920, 6 s, barras de cor + tom (VP9 em WebM: o ffmpeg LGPL não tem H.264). */
function gerarVideo() {
  const ffmpeg = process.env.FFMPEG;
  if (!ffmpeg || !existsSync(ffmpeg)) return null;
  const saida = path.join(CAPTURAS, "..", "video-teste.webm");
  const r = spawnSync(
    ffmpeg,
    ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=1080x1920:rate=30:duration=6",
      "-f", "lavfi", "-i", "sine=frequency=440:duration=6",
      "-c:v", "libvpx-vp9", "-b:v", "1M", "-deadline", "realtime", "-c:a", "libopus", "-shortest", saida],
    { encoding: "utf8" },
  );
  if (r.status !== 0) {
    console.warn("vídeo de teste não gerado:", r.stderr || r.error);
    return null;
  }
  return saida;
}

/**
 * Sem sessão: a app arranca sozinha? Abre-a com a porta de depuração do WebView2 pedida pela variável
 * de ambiente (o mesmo que o msedgedriver faz) e vê se morre e se a porta abre.
 */
async function diagnosticar() {
  if (process.platform !== "win32") return;
  const linhas = [];
  const app = spawn(APP, [], {
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9333" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let saida = "";
  app.stdout.on("data", (d) => (saida += d));
  app.stderr.on("data", (d) => (saida += d));
  let fimCodigo = null;
  app.on("exit", (c) => (fimCodigo = c));
  let portaAbriu = false;
  try {
    await esperarPorta(9333, 20_000);
    portaAbriu = true;
  } catch {
    /* não abriu */
  }
  linhas.push(`app viva depois de 20 s: ${fimCodigo === null ? "sim" : `não (saiu com ${fimCodigo})`}`);
  linhas.push(`porta de depuração do WebView2 abriu: ${portaAbriu ? "sim" : "não"}`);
  if (saida.trim()) linhas.push(`saída da app: ${saida.trim().slice(0, 2000)}`);
  app.kill();
  for (const l of linhas) console.log(`[diagnóstico] ${l}`);
  passar("diagnóstico", linhas.join(" · "));
}

async function main() {
  mkdirSync(CAPTURAS, { recursive: true });
  if (!existsSync(APP)) throw new Error(`não encontrei a app em ${APP}`);

  const argsDriver = ["--port", String(PORTA)];
  if (process.env.MSEDGEDRIVER) argsDriver.push("--native-driver", process.env.MSEDGEDRIVER);
  const driver = spawn(process.env.TAURI_DRIVER ?? "tauri-driver", argsDriver, { stdio: ["ignore", "inherit", "inherit"] });
  let browser;
  try {
    await esperarPorta(PORTA, 30_000);
    browser = await remote({
      hostname: "127.0.0.1",
      port: PORTA,
      logLevel: "warn",
      connectionRetryTimeout: 120_000,
      // Só WebDriver clássico: o WebView2 e o WebKitWebDriver não aceitam a sessão BiDi que o WDIO 9 pede.
      capabilities: { "wdio:enforceWebDriverClassic": true, "tauri:options": { application: APP } },
    });
    try {
      await browser.setWindowSize(1440, 900);
    } catch {
      /* o tamanho da janela vem do tauri.conf.json */
    }

    await browser.waitUntil(() => browser.execute(() => Boolean(window.__hnTeste)), {
      timeout: 30_000,
      timeoutMsg: "a app não arrancou (sem window.__hnTeste)",
    });
    passar("arranque");

    const erros = async () => browser.execute(() => (window.__hnErros ?? []).splice(0));
    const antes = await erros();
    if (antes.length) falhar("arranque sem erros", antes.join(" | "));

    for (const tema of ["claro", "escuro"]) {
      await browser.execute((t) => window.__hnTeste.tema(t), tema);
      const aplicado = await browser.execute(() => document.documentElement.dataset.tema);
      if (aplicado !== tema) falhar(`tema ${tema}`, `ficou «${aplicado}»`);

      let n = 0;
      for (const e of ECRAS) {
        n += 1;
        const nome = `${tema} · ${e.id}`;
        try {
          if (e.barra) {
            // Clique a sério no botão da barra lateral.
            const clicou = await browser.execute((rotulo) => {
              // Pelo title do botão («Cor» ou «Cor — em breve»), para «Cor» não apanhar «Corte».
              const b = [...document.querySelectorAll("nav.barra button")].find((x) => {
                const t = x.getAttribute("title") ?? "";
                return t === rotulo || t.startsWith(`${rotulo} —`);
              });
              b?.click();
              return Boolean(b);
            }, e.barra);
            if (!clicou) throw new Error(`não há botão «${e.barra}» na barra lateral`);
          } else {
            await browser.execute((id) => window.__hnTeste.ir(id), e.id);
          }
          await browser.waitUntil(
            async () => (await browser.execute(() => document.querySelector("main h1")?.textContent ?? "")).includes(e.titulo),
            { timeout: 10_000, timeoutMsg: `o título «${e.titulo}» não apareceu` },
          );
          await browser.pause(700); // letras e imagens assentam antes da fotografia
          if (e.tambem) {
            const texto = await browser.execute(() => document.querySelector("main")?.innerText ?? "");
            if (!texto.includes(e.tambem)) throw new Error(`falta «${e.tambem}» no ecrã`);
          }
          await browser.saveScreenshot(path.join(CAPTURAS, `${tema}-${String(n).padStart(2, "0")}-${e.id}.png`));
          const novos = await erros();
          if (novos.length) throw new Error(`erros na consola: ${novos.join(" | ")}`);
          passar(nome);
        } catch (err) {
          falhar(nome, err.message);
          try {
            await browser.saveScreenshot(path.join(CAPTURAS, `FALHOU-${tema}-${e.id}.png`));
          } catch {
            /* sem captura */
          }
        }
      }
    }

    // Capa com um vídeo de verdade (gerado): o fotograma tem de chegar ao canvas.
    const video = gerarVideo();
    if (!video) {
      passar("capa com vídeo", "saltado: sem ffmpeg para gerar o vídeo de teste");
    } else {
      try {
        await browser.execute(() => window.__hnTeste.tema("claro"));
        await browser.execute(() => window.__hnTeste.ir("capa"));
        // O campo de ficheiro está escondido atrás do botão «Escolher o vídeo»; o WebDriver só escreve
        // em campos visíveis.
        await browser.execute(() => {
          const i = document.querySelector('input[type="file"][accept="video/*"]');
          i.hidden = false;
        });
        const input = await browser.$('input[type="file"][accept="video/*"]');
        await input.setValue(video);
        await browser.execute(() => {
          document.querySelector('input[type="file"][accept="video/*"]').hidden = true;
        });
        await browser.waitUntil(
          () => browser.execute(() => document.querySelectorAll(".capa-miniatura:not(.vazia)").length >= 12),
          { timeout: 30_000, timeoutMsg: "as 12 miniaturas não apareceram" },
        );
        await browser.$('input[aria-label="Título da capa"]').setValue("Teste *automático* da capa");
        await browser.pause(800);
        const pixel = await browser.execute(() => {
          const c = document.querySelector("canvas.capa-canvas");
          const d = c.getContext("2d").getImageData(540, 1500, 1, 1).data;
          return [d[0], d[1], d[2]];
        });
        // Fundo vazio da capa é #26262C; com o fotograma tem de ser outra cor.
        if (pixel[0] === 0x26 && pixel[1] === 0x26 && pixel[2] === 0x2c) throw new Error("o fotograma não chegou ao canvas");
        await browser.execute(() => {
          (document.activeElement)?.blur?.();
        }).catch(() => undefined);
        await browser.execute(() => document.querySelector("main.area")?.scrollTo(0, 0));
        await browser.saveScreenshot(path.join(CAPTURAS, "claro-90-capa-com-video.png"));
        const novos = await erros();
        if (novos.length) throw new Error(`erros na consola: ${novos.join(" | ")}`);
        passar("capa com vídeo");
      } catch (err) {
        falhar("capa com vídeo", err.message);
      }
    }
  } catch (err) {
    falhar("sessão", err.message);
    if (!browser) await diagnosticar();
  } finally {
    try {
      await browser?.deleteSession();
    } catch {
      /* já fechada */
    }
    driver.kill();
  }

  const linhas = resultados.map((r) => `${r.ok ? "✓" : "✗"} ${r.nome}${r.motivo ? ` — ${r.motivo}` : ""}`);
  const falhados = resultados.filter((r) => !r.ok).length;
  const resumo = `# Testes ponta a ponta\n\n${resultados.length - falhados} passaram, ${falhados} falharam.\n\n${linhas.join("\n")}\n`;
  writeFileSync(path.join(CAPTURAS, "resumo.md"), resumo);
  console.log(resumo);
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, resumo, { flag: "a" });
  process.exit(falhados ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
