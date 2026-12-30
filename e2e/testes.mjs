// Testes ponta a ponta do HN Estúdio (Windows): abre o .exe pelo tauri-driver, percorre os ecrãs
// em tema claro e escuro, confirma o título de cada um e que não há erros na consola, e guarda
// uma captura PNG de cada ecrã em e2e/capturas/. Sai com código 1 se algum teste falhar.
//
// Variáveis: HN_APP (caminho do hn-estudio.exe), MSEDGEDRIVER (msedgedriver.exe da versão do
// WebView2), TAURI_DRIVER (opcional, por omissão «tauri-driver» do PATH), FFMPEG (opcional, para o
// vídeo de teste da Capa). Nada da empresa: os vídeos e a voz são gerados aqui.

import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync, renameSync, rmSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { remote } from "webdriverio";
import { envatoAFingir, testarEnvato } from "./envato.mjs";
import { gerarFotografia, testarFoto } from "./foto.mjs";
import { testarJunto } from "./junto.mjs";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const CAPTURAS = path.join(aqui, "capturas");
const APP = process.env.HN_APP ?? path.join(aqui, "..", "src-tauri", "target", "release", "hn-estudio.exe");
const PORTA = 4444;

/**
 * Ecrãs a percorrer ainda sem projecto: como se chega lá (`cliques`: os botões da moldura, por ordem, a partir do ecrã
 * anterior; sem eles, vai-se directo), o título (h1) e outro texto que tem de aparecer. Os separadores
 * do Montar percorrem-se depois, com um projecto aberto (`percorrerSeparadores`).
 */
const ECRAS = [
  { id: "inicio", titulo: "HN Estúdio", tambem: "Em breve" },
  { id: "hoje", cliques: ["O meu trabalho"], titulo: "O meu trabalho", tambem: "Entrar com a conta do Hub" },
  { id: "filmar", cliques: ["Voltar ao Estúdio", "Filmar"], titulo: "Filmar", tambem: "Telemóvel do Davi" },
  { id: "definicoes", cliques: ["Voltar ao Estúdio", "Definições"], titulo: "Definições", tambem: "Ligação ao Hub" },
  { id: "biblioteca", cliques: ["Voltar ao Estúdio", "Biblioteca"], titulo: "Biblioteca", tambem: "Entrar com a conta do Hub" },
  { id: "marcas", cliques: ["Voltar ao Estúdio", "Marcas"], titulo: "Marcas", tambem: "Entrar com a conta do Hub" },
  { id: "pecas", cliques: ["Voltar ao Estúdio", "Vídeo"], titulo: "Peças", tambem: "Entrar com a conta do Hub" },
  { id: "montar", cliques: ["Montar"], titulo: "Começar uma peça", tambem: "Fazer só uma capa" },
  { id: "entregar", cliques: ["Entregar"], titulo: "Entregar", tambem: "Fazer a capa" },
  { id: "montar/capa", titulo: "Capa", tambem: "Escolher o fotograma" },
  { id: "destino", titulo: "Para onde vai este vídeo" },
  { id: "foto", titulo: "Foto", tambem: "Começar de novo" },
  { id: "modelos", cliques: ["Voltar ao Estúdio", "Modelos"], titulo: "Modelos", tambem: "Sem sessão no Hub" },
];

/** Os separadores do Montar e um texto que cada um tem de mostrar em Simples, com um projecto já analisado. */
const SEPARADORES = [
  { id: "plano", nome: "Plano", tambem: "Importar brutos" },
  { id: "luz", nome: "Luz", tambem: "Simples" },
  { id: "cor", nome: "Cor", tambem: "Ajustes deste plano" },
  { id: "som", nome: "Som", tambem: "Limpar o ruído" },
  { id: "efeitos", nome: "Efeitos", tambem: "Efeitos deste plano" },
  { id: "texto", nome: "Texto", tambem: "Legendas" },
  { id: "capa", nome: "Capa", tambem: "Escolher o fotograma" },
];

/** A Envato e o Hub a fingir (envato.mjs), se houver ffmpeg para fazer as amostras. */
let envato = null;

const resultados = [];
const falhar = (nome, motivo) => resultados.push({ nome, ok: false, motivo });
const passar = (nome, nota) => resultados.push({ nome, ok: true, motivo: nota ?? "" });

/** Todos os testes que há, lidos do próprio código: um que não chegue a correr não pode desaparecer da conta. */
function previstos() {
  const nomes = ["arranque", "tema claro ao arrancar, escuro só por escolha", "capa com vídeo", "capa da peça no projecto"];
  for (const tema of ["claro", "escuro"]) {
    nomes.push(...ECRAS.map((e) => `${tema} · ${e.id}`));
    for (const s of SEPARADORES) for (const modo of ["Profissional", "Simples"]) nomes.push(`${tema} · montar · ${s.nome} · ${modo}`);
  }
  for (const f of ["testes.mjs", "envato.mjs", "foto.mjs", "junto.mjs"]) {
    const codigo = readFileSync(path.join(aqui, f), "utf8");
    nomes.push(...[...codigo.matchAll(/\bpasso\("([^"]+)"/g)].map((m) => `corte · ${m[1]}`), ...[...codigo.matchAll(/const nome\s=\s"([^"]+)"/g)].map((m) => m[1]));
  }
  return [...new Set(nomes)];
}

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

/**
 * Voz gerada na hora pelo Windows (System.Speech), uma frase por ficheiro: nunca uma gravação real (o repositório é
 * público). Usa uma voz portuguesa se houver; senão a que houver, porque aqui interessa ser fala, não a língua.
 */
function gerarFrases() {
  const guiao = `
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Speech
    $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
    $vozes = @($s.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo })
    if ($vozes.Count -eq 0) { throw 'o Windows não tem nenhuma voz instalada' }
    $voz = @($vozes | Where-Object { $_.Culture.Name -like 'pt*' }) + $vozes | Select-Object -First 1
    $s.SelectVoice($voz.Name)
    $frases = if ($voz.Culture.Name -like 'pt*') { 'bom dia a todas as meninas', 'hoje temos uma cor nova', 'até para a semana que vem',
                'primeiro limamos a unha', 'depois passamos a base', 'no fim leva a luz' }
              else { 'good morning to all of you', 'today we have a new color', 'see you again next week',
                'first we file the nail', 'then we add the base', 'last comes the lamp' }
    for ($i = 0; $i -lt $frases.Count; $i++) { $s.SetOutputToWaveFile("$env:HN_PASTA_VOZ\\frase-$i.wav"); $s.Speak($frases[$i]) }
    $s.Dispose()
    Write-Output "$($voz.Name) ($($voz.Culture.Name)); instaladas: $(($vozes | ForEach-Object { $_.Name }) -join ', ')"`;
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(guiao, "utf16le").toString("base64")],
    { encoding: "utf8", env: { ...process.env, HN_PASTA_VOZ: aqui } });
  if (r.status !== 0) throw new Error(`não consegui gerar a voz do bruto de teste: ${r.stderr || r.error}`);
  console.log(`[voz] ${r.stdout.trim()}`);
  return [0, 1, 2, 3, 4, 5].map((i) => path.join(aqui, `frase-${i}.wav`));
}

/** Bruto de 9 s, 1080×1920, com o som dado (entradas e filtro do ffmpeg que acaba em [a]). */
function gerarBruto(nome, entradas, filtro) {
  const saida = path.join(aqui, nome);
  const r = spawnSync(
    process.env.FFMPEG,
    ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=1080x1920:rate=25:duration=9", ...entradas,
      "-filter_complex", filtro, "-map", "0:v", "-map", "[a]",
      "-c:v", "libvpx-vp9", "-b:v", "1M", "-deadline", "realtime", "-c:a", "libopus", "-shortest", saida],
    { encoding: "utf8" },
  );
  if (r.status !== 0) throw new Error(`bruto de teste não gerado: ${r.stderr || r.error}`);
  return saida;
}

/**
 * Bruto com fala: três frases, uma a cada 3 s, e silêncio até à seguinte (pelo menos 1 s), para haver pausas a sugerir.
 * A voz fica abaixo de 2 kHz para se distinguir da música de teste, que só tem agudos.
 */
function gerarBrutoComFala(nome, frases) {
  const semPontas = "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse";
  const cada = frases.map((_, i) =>
    `[${i + 1}:a]aresample=48000,aformat=channel_layouts=mono,${semPontas},atrim=0:2,aresample=4000,aresample=48000,apad=whole_dur=3[f${i}]`);
  return gerarBruto(nome, frases.flatMap((f) => ["-i", f]), `${cada.join(";")};[f0][f1][f2]concat=n=3:v=0:a=1[a]`);
}

/** Bruto sem fala: só um tom com pausas. O whisper escreve «[bip]», que não é fala. */
const gerarBrutoSemFala = () =>
  gerarBruto("bruto-tom.webm", ["-f", "lavfi", "-i", "aevalsrc='if(lt(mod(t,3),1.5),0.4*sin(2*PI*440*t),0)':s=48000:d=9"], "[1:a]anull[a]");

/** Música de teste: 12 s de ruído só de agudos (>4 kHz), para se distinguir da voz do bruto. */
function gerarMusica() {
  const ffmpeg = process.env.FFMPEG;
  if (!ffmpeg || !existsSync(ffmpeg)) return null;
  const saida = path.join(aqui, "musica-teste.wav");
  const r = spawnSync(
    ffmpeg,
    ["-y", "-loglevel", "error", "-f", "lavfi", "-i",
      "anoisesrc=c=pink:a=1:d=12:r=48000:seed=7,highpass=f=4000,highpass=f=4000,volume=3", "-ac", "2", saida],
    { encoding: "utf8" },
  );
  if (r.status !== 0) {
    console.warn("música de teste não gerada:", r.stderr || r.error);
    return null;
  }
  return saida;
}

/** Música com batida (ritmo): 30 s, um toque grave a cada 0,5 s a partir de 0,25 s, mais forte de 4 em 4. 120 por minuto. */
function gerarMusicaComBatida() {
  const ffmpeg = process.env.FFMPEG;
  if (!ffmpeg || !existsSync(ffmpeg)) return null;
  const saida = path.join(aqui, "musica-com-batida.wav");
  const r = spawnSync(ffmpeg, ["-y", "-loglevel", "error", "-f", "lavfi", "-i",
    "aevalsrc='(0.35+0.45*lt(mod(t-0.25,2),0.5))*gte(t,0.25)*sin(2*PI*70*mod(t-0.25,0.5))*exp(-12*mod(t-0.25,0.5))':s=48000:d=30", "-ac", "2", saida],
    { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`música com batida não gerada: ${r.stderr || r.error}`);
  return saida;
}

/** Som de um MP4 exportado: duração, volume integrado (LUFS) e nível só dos agudos (a música de teste). */
function medirSom(ficheiro) {
  const correr = (filtro) => {
    const r = spawnSync(process.env.FFMPEG, ["-hide_banner", "-nostats", "-i", ficheiro, "-vn", "-af", filtro, "-f", "null", "-"], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`não consegui medir o som: ${r.stderr}`);
    return r.stderr;
  };
  const geral = correr("ebur128");
  const [, h, m, s] = geral.match(/Duration: (\d+):(\d+):([\d.]+)/) ?? [];
  return {
    ms: (Number(h) * 3600 + Number(m) * 60 + Number(s)) * 1000,
    lufs: Number(geral.slice(geral.lastIndexOf("I:")).match(/I:\s*(-?[\d.]+)/)?.[1]),
    agudos: Number(correr("highpass=f=4000,highpass=f=4000,volumedetect").match(/mean_volume:\s*(-?[\d.]+)/)?.[1]),
  };
}

/** Saturação média das imagens (0 = cinzento). O testsrc2 anda pelas dezenas. */
function saturacaoMedia(ficheiro, antes) {
  const r = spawnSync(process.env.FFMPEG, ["-hide_banner", "-nostats", "-i", ficheiro, "-an", "-vf", `${antes},signalstats,metadata=print:key=lavfi.signalstats.SATAVG:file=-`, "-f", "null", "-"], { encoding: "utf8" });
  const v = [...r.stdout.matchAll(/SATAVG=([\d.]+)/g)].map((x) => Number(x[1]));
  if (v.length === 0) throw new Error(`não consegui medir a cor: ${r.stderr}`);
  return v.reduce((a, b) => a + b, 0) / v.length;
}

/** Blocos em que se compara o visor com o vídeo (largura, altura). */
const GRELHA = [9, 16];

/** Diferença por bloco entre o que o visor mostrava e a mesma imagem do vídeo, só nas dez linhas de cima (sem legendas). */
function compararComOVideo(ficheiro, { t, cores }) {
  const [l, a] = GRELHA;
  const n = Math.floor((t * (medidas(ficheiro)?.fps ?? 25)) / 1000 + 0.01);
  const r = spawnSync(process.env.FFMPEG, ["-v", "error", "-i", ficheiro, "-an", "-vf",
    `select=eq(n\\,${n}),scale=${l}:${a}:flags=area:in_color_matrix=bt709:in_range=tv,format=rgb24`, "-frames:v", "1", "-f", "rawvideo", "-"]);
  if (r.stdout.length !== l * a * 3) throw new Error(`não consegui ler a imagem ${n} do vídeo: ${r.stderr}`);
  const d = [...r.stdout.subarray(0, l * 10 * 3)].map((v, i) => Math.abs(v - cores[i]));
  return { media: d.reduce((x, y) => x + y, 0) / d.length, pior: Math.max(...d) };
}

/** Segundos do vídeo e do som de um MP4, pelo ffprobe do instalador. */
function duracoesDoVideo(ficheiro) {
  const ffprobe = (process.env.FFMPEG ?? "").replace(/ffmpeg-([^\\/]*)$/, "ffprobe-$1");
  if (!existsSync(ffprobe)) return null;
  const r = spawnSync(ffprobe, ["-v", "error", "-show_entries", "stream=duration", "-of", "csv=p=0", ficheiro], { encoding: "utf8" });
  return (r.stdout ?? "").trim().split(/\s+/).map(Number);
}

/** Corre na página: uma conta e um desenho sempre iguais, para se saber quanto vale a máquina nesta corrida. */
function medirAMaquina() {
  const melhor = (f) => Math.min(...[0, 1, 2].map(() => { const t = performance.now(); f(); return performance.now() - t; }));
  let x = 1;
  const conta = melhor(() => { for (let i = 0; i < 2e7; i++) x = (Math.imul(x, 1103515245) + 12345) | 0; });
  const gl = Object.assign(document.createElement("canvas"), { width: 540, height: 960 }).getContext("webgl2");
  if (!gl) return { conta: Math.round(conta), desenho: null, placa: "sem WebGL2" };
  const p = gl.createProgram();
  const por = (tipo, s) => { const o = gl.createShader(tipo); gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(p, o); };
  por(gl.VERTEX_SHADER, "#version 300 es\nvoid main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0, 1); }");
  por(gl.FRAGMENT_SHADER, "#version 300 es\nprecision highp float; out vec4 c; void main() { float s = 0.; for (int i = 0; i < 32; i++) s += sin(gl_FragCoord.x * .01 + float(i)); c = vec4(s); }");
  gl.linkProgram(p);
  gl.useProgram(p);
  const ponto = new Uint8Array(4);
  const desenho = melhor(() => { for (let i = 0; i < 5; i++) gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, ponto); });
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const placa = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "placa por dizer").slice(0, 70);
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return { conta: Math.round(conta), desenho: Math.round(desenho), placa };
}

/** As cores que o visor mostra, em blocos (média ponto a ponto). */
async function coresNoVisor(browser) {
  // Média ponto a ponto: encolher a imagem com o `drawImage` deu 7,5 de diferença onde há 0,6 (medido a 22/12/2026).
  return browser.execute((l, a) => {
    const tela = document.querySelector(".visor-imagem canvas");
    const [w, h] = [tela.width, tela.height];
    const c = Object.assign(document.createElement("canvas"), { width: w, height: h }).getContext("2d");
    c.drawImage(tela, 0, 0);
    const d = c.getImageData(0, 0, w, h).data;
    const [soma, quantos] = [new Array(l * a * 3).fill(0), new Array(l * a).fill(0)];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const b = Math.floor((y * a) / h) * l + Math.floor((x * l) / w);
        quantos[b]++;
        for (let k = 0; k < 3; k++) soma[b * 3 + k] += d[(y * w + x) * 4 + k];
      }
    }
    return soma.map((v, n) => v / quantos[Math.floor(n / 3)]);
  }, ...GRELHA);
}

/** Largura e altura do vídeo pelo ffprobe que vem com o ffmpeg do instalador. */
function medidas(ficheiro) {
  const ffprobe = (process.env.FFMPEG ?? "").replace(/ffmpeg-([^\\/]*)$/, "ffprobe-$1");
  if (!existsSync(ffprobe)) return null;
  const r = spawnSync(ffprobe, ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate",
    "-of", "csv=p=0", ficheiro], { encoding: "utf8" });
  const [l, a, cadencia] = (r.stdout ?? "").trim().split(",");
  const [n, d] = (cadencia ?? "").split("/").map(Number);
  return Number(l) && Number(a) ? { l: Number(l), a: Number(a), fps: n / (d || 1) } : null;
}

const clicarBotao = (browser, texto) =>
  browser.execute((t) => {
    const b = [...document.querySelectorAll("main button")].find((x) => (x.textContent ?? "").trim().startsWith(t));
    if (!b) return "não existe";
    if (b.disabled) return "desactivado";
    b.click(); // o React pode desactivar o botão logo no clique: o estado lê-se antes
    return "ok";
  }, texto);

const textoDoEcra = (browser) => browser.execute(() => document.querySelector("main")?.innerText ?? "");

async function esperarTexto(browser, texto, timeout, msg) {
  await browser.waitUntil(async () => (await textoDoEcra(browser)).includes(texto), { timeout, interval: 1000, timeoutMsg: msg });
}

async function testarCorte(browser, erros, pastaExportar, comMusica) {
  const passo = async (nome, fn) => {
    try {
      await fn();
      const novos = await erros();
      if (novos.length) throw new Error(`erros na consola: ${novos.join(" | ")}`);
      passar(`corte · ${nome}`);
      return true;
    } catch (err) {
      falhar(`corte · ${nome}`, err.message);
      try {
        await browser.saveScreenshot(path.join(CAPTURAS, `FALHOU-corte-${nome.replace(/\W+/g, "-")}.png`));
      } catch {
        /* sem captura */
      }
      return false;
    }
  };
  const foto = (n) => browser.saveScreenshot(path.join(CAPTURAS, `claro-${n}.png`));

  await browser.execute(() => {
    window.__hnTeste.tema("claro");
    localStorage.setItem("hn-estudio.corte.motor", "whisper"); // sem chaves: whisper neste computador
  });
  await browser.execute(() => window.__hnTeste.ir("hoje"));
  await browser.pause(300);

  if (!(await passo("novo projecto", async () => {
    await browser.execute(() => window.__hnTeste.ir("montar/plano"));
    const campo = await browser.$("main input");
    await campo.waitForExist({ timeout: 10_000 });
    await campo.setValue("Teste automatico");
    if ((await clicarBotao(browser, "Novo projecto")) !== "ok") throw new Error("botão «Novo projecto» indisponível");
    await esperarTexto(browser, "Importar brutos", 15_000, "o projecto não abriu");
  }))) return;

  if (!(await passo("importar", async () => {
    if ((await clicarBotao(browser, "Importar brutos")) !== "ok") throw new Error("botão «Importar brutos» indisponível");
    await esperarTexto(browser, "1 importado", 60_000, "o bruto não foi importado");
    // O vídeo gerado não diz a curva de cor: escolhe-se Rec.709, como o Davi faria.
    const lista = await browser.$('select[aria-label^="Curva de cor"]');
    await lista.selectByAttribute("value", "rec709");
    await browser.pause(500);
    await foto("91-corte-importado");
  }))) return;

  // Visor (F4): a cópia leve faz-se, abre no WebView2 e o vídeo anda mesmo.
  await passo("visor: tocar um bruto", async () => {
    await browser.waitUntil(async () => ["pronta", "erro"].includes((await visor(browser))?.copia), {
      timeout: 120_000, interval: 500, timeoutMsg: "a cópia leve não ficou pronta em 2 min",
    });
    const pronto = await visor(browser);
    if (pronto.copia === "erro") throw new Error(`a cópia leve falhou: ${pronto.texto}`);
    if (pronto.pedacos !== 1 || Math.abs(pronto.total - 9000) > 60) throw new Error(`esperava 1 bruto de 9000 ms: ${JSON.stringify(pronto)}`);
    await (await browser.$(".visor-tocar")).click(); // clique a sério: sem gesto o WebView2 não deixa tocar com som
    await browser.waitUntil(async () => (await visor(browser)).t > 1200, {
      timeout: 15_000, interval: 200, timeoutMsg: "o visor não avançou",
    });
    await foto("911-visor-a-tocar");
    await (await browser.$(".visor-tocar")).click();
    await browser.pause(300);
    const parado = await visor(browser);
    if (parado.aTocar || parado.t < 1200) throw new Error(`não parou bem: ${JSON.stringify(parado)}`);
    if (Math.abs(parado.video * 1000 - parado.t) > 60) throw new Error(`o vídeo está em ${parado.video} s e o relógio em ${parado.t} ms`);
    if (parado.largura !== 720) throw new Error(`a cópia tem ${parado.largura} px de largura, esperava 720`);
  });

  if (!(await passo("analisar (whisper)", async () => {
    const t = await textoDoEcra(browser);
    if (t.includes("Descarregar o modelo de voz")) {
      await clicarBotao(browser, "Descarregar o modelo de voz");
      await browser.waitUntil(
        async () => {
          const agora = await textoDoEcra(browser);
          return !agora.includes("Descarregar o modelo de voz") && !agora.includes("A descarregar");
        },
        { timeout: 300_000, interval: 2000, timeoutMsg: "o modelo de voz não descarregou em 5 min" },
      );
      const erroDescarga = await browser.execute(() => document.querySelector(".corte-erro")?.textContent ?? "");
      if (erroDescarga) throw new Error(`a descarga do modelo deu erro: ${erroDescarga}`);
    }
    if ((await clicarBotao(browser, "Analisar")) !== "ok") throw new Error("botão «Analisar» indisponível");
    // Espera que a análise acabe (o botão deixa de dizer «A analisar»), bem ou mal.
    await browser.waitUntil(async () => !(await textoDoEcra(browser)).includes("A analisar"), {
      timeout: 300_000, interval: 2000, timeoutMsg: "a análise não acabou em 5 min",
    });
    // Análise feita: a linha do tempo aparece por baixo do visor.
    if (!(await browser.execute(() => Boolean(document.querySelector("main .corte-pista"))))) {
      const erroDaApp = await browser.execute(() =>
        [...document.querySelectorAll("main .corte-erro, main .corte-aviso")].map((e) => e.textContent).join(" · "),
      );
      throw new Error(`a análise acabou sem linha do tempo: ${erroDaApp || "sem mensagem"}`);
    }
    await browser.pause(800);
    await foto("92-corte-analisado");
  }))) return;

  await percorrerSeparadores(browser, erros);
  await passo("linha do tempo: as miniaturas aparecem", async () => {
    // Ler um píxel do canvas não dá (o vídeo vem de outra origem): vê-se na captura; aqui, que o canvas foi desenhado.
    await browser.waitUntil(() => browser.execute(() => {
      const c = [...document.querySelectorAll(".corte-pedaco canvas")];
      return c.length > 0 && c.every((x) => x.dataset.imagens && Number(x.dataset.imagens) > 0);
    }), { timeout: 30_000, interval: 300, timeoutMsg: "as miniaturas não apareceram" });
    await foto("920-miniaturas");
  });

  // «Ver» numa sugestão: o trecho do bruto, com ~1 s de cada lado, antes de decidir.
  await passo("visor: ver uma sugestão antes de decidir", async () => {
    const antes = await visor(browser);
    const [ver] = (await browser.$$("main .corte-sugestao button")) ?? [];
    if (!ver || (await ver.getText()) !== "Ver") throw new Error("a primeira sugestão não tem o botão «Ver»");
    await ver.click();
    await browser.waitUntil(async () => (await visor(browser)).t > 300, {
      timeout: 15_000, interval: 100, timeoutMsg: "o trecho não começou a tocar",
    });
    await foto("921-visor-sugestao");
    const trecho = await visor(browser);
    if (trecho.pedacos !== 1 || trecho.total < 1000 || trecho.total >= antes.total) throw new Error(`trecho estranho: ${JSON.stringify(trecho)}`);
    if (!(await browser.execute(() => Boolean(document.querySelector(".visor-sai"))))) throw new Error("não marca o que sai");
    await browser.waitUntil(async () => !(await visor(browser)).aTocar, { timeout: 20_000, interval: 200, timeoutMsg: "o trecho não acabou" });
    if ((await clicarBotao(browser, "Voltar à linha do tempo")) !== "ok") throw new Error("não há como voltar à linha do tempo");
    await browser.waitUntil(async () => (await visor(browser)).total === antes.total, {
      timeout: 5000, interval: 200, timeoutMsg: "não voltou à linha do tempo",
    });
  });

  // Regra de edição: primeiro o corte. Exportar com sugestões por decidir tem de ser recusado com um aviso;
  // depois decidem-se (a primeira recusada, as outras aceites) e só então se exporta.
  if (!(await passo("exportar com sugestões por decidir é recusado", async () => {
    const pendentes = await browser.execute(() =>
      [...document.querySelectorAll("main button")].filter((b) => (b.textContent ?? "").trim() === "Agora não").length,
    );
    if (pendentes === 0) throw new Error("a análise não deixou sugestões por decidir: o teste do aviso não se pode fazer");
    await irParaEntregar(browser);
    await browser.waitUntil(async () => Boolean(await browser.execute(() => document.querySelector(".corte-erro"))), {
      timeout: 15_000, interval: 500, timeoutMsg: "o Entregar não avisou das sugestões por decidir",
    });
    const aviso = await browser.execute(() => document.querySelector(".corte-erro")?.textContent ?? "");
    if (!aviso.includes("por decidir")) throw new Error(`aviso inesperado: ${aviso}`);
    const botao = await clicarBotao(browser, "Exportar");
    if (botao !== "desactivado") throw new Error(`o botão «Exportar» devia estar desactivado: ${botao}`);
    await foto("924-entregar-impedido");
    await voltarAoCorte(browser);
    if (existsSync(path.join(pastaExportar, "Teste automatico.mp4"))) throw new Error("exportou apesar das sugestões por decidir");
    // Decidir: recusar a primeira, aceitar as restantes (uma de cada vez: o ecrã volta a desenhar-se).
    let primeira = true;
    for (let i = 0; i < 200; i++) {
      const r = await browser.execute((recusar) => {
        const botoes = [...document.querySelectorAll("main button")];
        const alvo = botoes.find((b) => (b.textContent ?? "").trim() === (recusar ? "Agora não" : "Aceitar"));
        if (!alvo) return "acabou";
        alvo.click();
        return "ok";
      }, primeira);
      if (r === "acabou") break;
      primeira = false;
      await browser.pause(300);
    }
    await esperarTexto(browser, "0 por decidir", 15_000, "ficaram sugestões por decidir");
    // O bruto tem fala: tem de haver legendas dela.
    await separador(browser, "Texto");
    await browser.waitUntil(async () => (await quantasLegendas(browser)) > 0, {
      timeout: 15_000, interval: 300, timeoutMsg: "o bruto com fala ficou sem legendas",
    });
    await foto("925-corte-decidido");
    await separador(browser, "Plano");
  }))) return;

  // Com cortes aceites, o visor toca a linha do tempo e nunca mostra o que foi cortado.
  await passo("visor: tocar a linha do tempo salta os cortes", async () => {
    await browser.waitUntil(async () => (await visor(browser)).pedacos > 1, {
      timeout: 15_000, interval: 300, timeoutMsg: "a linha do tempo do visor ficou sem cortes",
    });
    await (await browser.$(".visor-regua")).click();
    await browser.keys("Home");
    await browser.pause(500);
    const { fim, log } = await tocarAteAoFim(browser);
    const saltos = [];
    for (let i = 1; i < log.length; i++) {
      const [p0, v0, h0] = log[i - 1];
      const [p1, v1, h1] = log[i];
      if (p1 !== p0) saltos.push({ de: Math.round(v0), para: Math.round(v1), em: Math.round(h1 - h0) });
    }
    console.log(`[visor] ${log.length} imagens, passagens: ${JSON.stringify(saltos)}`);
    if (saltos.length !== fim.pedacos - 1) throw new Error(`${saltos.length} passagens para ${fim.pedacos} pedaços`);
    // Tem de haver pelo menos um salto a sério (o vídeo anda muito mais do que o relógio da parede).
    if (!saltos.some((x) => x.para - x.de > x.em + 150)) throw new Error(`não saltou nenhum corte: ${JSON.stringify(saltos)}`);
    await foto("926-visor-linha-do-tempo");
  });

  // Edição à mão (F1): dividir no cursor, trocar a ordem, desfazer, apagar e corrigir uma legenda. O que se exporta a
  // seguir já leva isto.
  await passo("editar a linha do tempo e uma legenda à mão", async () => {
    const pedacos = () => browser.execute(() => [...document.querySelectorAll(".corte-pedaco")].map((x) => x.getAttribute("aria-label").split(": ")[1]));
    const carregar = async (t) => {
      const r = await clicarBotao(browser, t);
      if (r !== "ok") throw new Error(`botão «${t}» ${r}`);
      await browser.pause(400);
    };
    const quantos = async (n, quando) => {
      await browser.waitUntil(async () => (await pedacos()).length === n, { timeout: 5000, interval: 100, timeoutMsg: `${quando}: esperava ${n} pedaços` });
    };
    const antes = await pedacos();
    const { total } = await visor(browser);
    await browser.execute(() => {
      const p = document.querySelector(".corte-pista");
      const r = p.getBoundingClientRect();
      p.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: r.left + r.width * 0.15, clientY: r.top + 5 }));
    });
    await browser.waitUntil(async () => Math.abs((await visor(browser)).t - total * 0.15) < 60, {
      timeout: 5000, interval: 100, timeoutMsg: "carregar na linha do tempo não levou o visor lá",
    });
    await carregar("Dividir no cursor");
    await quantos(antes.length + 1, "dividir");
    if (Math.abs((await visor(browser)).total - total) > 1) throw new Error("dividir mudou a duração");
    await browser.keys(["Control", "z"]);
    await quantos(antes.length, "desfazer");
    await carregar("Refazer");
    await quantos(antes.length + 1, "refazer");
    const divididos = await pedacos();
    await browser.execute(() => document.querySelector(".corte-pedaco").focus());
    await carregar("Passar para depois");
    const trocados = await pedacos();
    if (trocados[0] !== divididos[1] || trocados[1] !== divididos[0]) throw new Error(`a ordem não mudou: ${JSON.stringify([divididos, trocados])}`);
    await browser.execute(() => document.querySelector(".corte-pedaco").focus());
    await carregar("Apagar pedaço");
    await quantos(antes.length, "apagar");
    await browser.waitUntil(async () => (await visor(browser)).total < total - 100, { timeout: 5000, interval: 200, timeoutMsg: "o visor não acompanhou o que se apagou" });
    await carregar("Desfazer");
    await quantos(antes.length + 1, "desfazer o apagar");

    await separador(browser, "Texto");
    await (await browser.$(".corte-textos")).waitForExist({ timeout: 10_000 });
    await browser.execute(() => (document.querySelector(".corte-textos").open = true));
    const campo = await browser.$(".corte-textos li input");
    // Como uma pessoa: o `setValue` limpa o campo e sai dele antes de escrever, o que apagava a legenda.
    await campo.click();
    await browser.keys(["Control", "a"]);
    await browser.keys("Corrigido à mão");
    await browser.keys("Enter");
    await browser.waitUntil(async () => (await textoDoEcra(browser)).includes("por ti"), { timeout: 5000, interval: 200, timeoutMsg: "a correcção da legenda não ficou" });
    await browser.waitUntil(async () => (await (await browser.$(".corte-textos li input")).getValue()).startsWith("Corrigido"), {
      timeout: 5000, interval: 200, timeoutMsg: "as legendas não levaram a correcção",
    });
    await foto("927-editado-a-mao");
  });

  // Cor (F1): tira-se a cor a todos os planos; vê-se no visor e tem de sair assim no vídeo exportado.
  const semCor = await passo("cor: ajustar um plano, ver e aplicar a todos", async () => {
    await separador(browser, "Cor");
    await esperarTexto(browser, "Ajustes deste plano", 15_000, "o separador Cor não mostrou os ajustes");
    await browser.waitUntil(async () => (await visor(browser))?.copia === "pronta", { timeout: 60_000, interval: 300, timeoutMsg: "o visor não ficou pronto na Cor" });
    await browser.execute(() => {
      const c = document.querySelector("#cor-saturacao");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(c, "0");
      c.dispatchEvent(new Event("input", { bubbles: true }));
      c.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    });
    await browser.waitUntil(() => browser.execute(() => getComputedStyle(document.querySelector(".visor-quadro video.activo")).filter.includes("hn-cor-do-clip")), {
      timeout: 5000, interval: 100, timeoutMsg: "o visor não mostra o ajuste",
    });
    if ((await clicarBotao(browser, "Aplicar a todos os planos")) !== "ok") throw new Error("botão «Aplicar a todos os planos» indisponível");
    await browser.waitUntil(
      () => browser.execute(() => {
        const p = [...document.querySelectorAll(".corte-pedaco")];
        return p.length > 1 && p.every((x) => x.dataset.cor === "ajustada");
      }),
      { timeout: 5000, interval: 100, timeoutMsg: "não ficou em todos os planos" },
    );
    if ((await clicarBotao(browser, "Antes | depois")) !== "ok") throw new Error("botão «Antes | depois» indisponível");
    await browser.pause(300);
    await foto("928-cor");
    // Igualar os planos: o vídeo de teste não tem mãos. Interessa que se meça de verdade e que diga o que viu, sem erro.
    if ((await clicarBotao(browser, "Comparar com os outros planos")) !== "ok") throw new Error("botão «Comparar com os outros planos» indisponível");
    const comparado = () => browser.execute(() => {
      const c = document.querySelector('section[aria-label="O vídeo todo"]');
      return c?.querySelector(".im-acertos, .corte-aviso")?.textContent ?? null;
    });
    await browser.waitUntil(async () => Boolean(await comparado()), { timeout: 90_000, interval: 300, timeoutMsg: "não acabou de comparar a cor dos planos" });
    const diz = await comparado();
    console.log(`[cor] comparar os planos: ${diz}`);
    if (!/pele|iguais|diferença|Igualar/.test(diz)) throw new Error(`comparar os planos falhou: ${diz}`);
  });

  // Imagem: com acabamento profissional o visor passa a ser desenhado pela placa gráfica e o vídeo pelo motor. Guarda-se
  // o que o visor mostra num instante, para comparar com o mesmo instante do vídeo exportado.
  let noVisor = null;
  await passo("cor profissional: rodas, gráficos, cantos escuros, efeitos e luz no visor", async () => {
    if ((await clicarBotao(browser, "Profissional")) !== "ok") throw new Error("botão «Profissional» indisponível");
    await esperarTexto(browser, "Rodas de cor", 5000, "a Cor não mostrou as ferramentas profissionais");
    await browser.execute(() => [...document.querySelectorAll(".im-seccao summary")].find((x) => x.textContent === "Acabamento deste plano").click());
    await (await browser.$("#im-cantos")).waitForExist({ timeout: 5000 });
    await browser.execute(() => {
      const c = document.querySelector("#im-cantos");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(c, "100");
      c.dispatchEvent(new Event("input", { bubbles: true }));
      c.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    });
    await browser.waitUntil(() => browser.execute(() => document.querySelector(".visor-imagem")?.dataset.pronta === "sim"), {
      timeout: 10_000, interval: 200, timeoutMsg: "o visor não desenhou a imagem profissional (WebGL2?)",
    });
    if ((await clicarBotao(browser, "Aplicar a todos")) !== "ok") throw new Error("botão «Aplicar a todos» indisponível");
    // Dois efeitos no primeiro plano: têm de estar no vídeo no mesmo sítio e no mesmo instante.
    await separador(browser, "Efeitos");
    await browser.execute(() => document.querySelector(".visor-regua").focus());
    await browser.keys("Home");
    const ligado = (n) => browser.execute((t) => [...document.querySelectorAll('.im-efeitos button[aria-pressed="true"]')].some((b) => b.textContent.startsWith(t)), n);
    // O brilho só se põe num reflexo verdadeiro: ou fica ligado, ou diz que neste plano não há nenhum. Nunca fica sem resposta.
    if ((await clicarBotao(browser, "Brilho")) !== "ok") throw new Error("efeito «Brilho» indisponível");
    let brilho = "";
    await browser.waitUntil(async () => (brilho = (await ligado("Brilho")) ? "posto" : (await browser.execute(() => /não há nenhum reflexo|Não consegui ver este plano[^]{0,120}/.exec(document.body.innerText)?.[0] ?? ""))) !== "", {
      timeout: 30_000, interval: 200, timeoutMsg: "o brilho nem se pôs nem disse porquê",
    });
    console.log(`[efeitos] brilho: ${brilho}`);
    if (brilho.startsWith("Não consegui")) throw new Error(brilho);
    if ((await clicarBotao(browser, "Zoom na batida")) !== "ok") throw new Error("efeito «Zoom na batida» indisponível");
    await browser.waitUntil(() => ligado("Zoom na batida"), { timeout: 5000, interval: 100, timeoutMsg: "o efeito «Zoom na batida» não ficou ligado" });
    // A luz que segue a unha: carrega-se no meio do vídeo, segue-se e acende-se. Também tem de sair igual.
    await separador(browser, "Luz");
    await esperarTexto(browser, "Luz deste plano", 5000, "o separador Luz não abriu");
    const comLuz = () => browser.execute(() => document.querySelector('main button[role="switch"]')?.getAttribute("aria-checked"));
    if ((await clicarBotao(browser, "Luz n")) !== "ok") throw new Error("não deixou ligar a luz");
    await (await browser.$(".im-apontar")).waitForExist({ timeout: 5000 });
    await (await browser.$(".im-apontar")).click();
    await browser.waitUntil(async () => (await comLuz()) === "true", { timeout: 60_000, interval: 300, timeoutMsg: "a luz não ficou ligada depois de escolher a unha" });
    await browser.waitUntil(() => browser.execute(() => document.querySelector(".im-oval")?.hidden === false), {
      timeout: 10_000, interval: 200, timeoutMsg: "o visor não desenhou a luz",
    });
    await foto("9284-luz");
    // A câmara começa perto e recua: também tem de sair igual, por baixo dos efeitos e da luz.
    await separador(browser, "Plano");
    const camara = (nome) => browser.execute((n) => {
      const b = [...document.querySelectorAll('section[aria-label="Movimento de câmara"] .im-visuais button')].find((x) => x.querySelector("b").textContent === n);
      return b ? { livre: !b.disabled, posto: b.getAttribute("aria-pressed") === "true" } : null;
    }, nome);
    await browser.waitUntil(async () => (await camara("Recuar"))?.livre, { timeout: 15_000, interval: 200, timeoutMsg: "não deixou mexer a câmara neste plano" });
    await browser.execute(() => [...document.querySelectorAll('section[aria-label="Movimento de câmara"] .im-visuais button')].find((x) => x.querySelector("b").textContent === "Recuar").click());
    await browser.waitUntil(async () => (await camara("Recuar"))?.posto, { timeout: 5000, interval: 100, timeoutMsg: "a câmara não ficou a recuar" });
    await foto("92845-camara");
    // Estabilizar mede o plano e guarda; o vídeo exportado tem de continuar igual ao visor.
    const firme = () => browser.execute(() => {
      const c = document.querySelector('section[aria-label="Estabilizar"]');
      const b = [...(c?.querySelectorAll(".im-visuais button") ?? [])].find((x) => x.querySelector("b").textContent === "Suave");
      return b && { posto: b.getAttribute("aria-pressed") === "true", livre: !b.disabled, texto: c.textContent };
    });
    if (!(await firme())?.livre) throw new Error("não deixou estabilizar este plano");
    await browser.execute(() => [...document.querySelectorAll('section[aria-label="Estabilizar"] .im-visuais button')].find((x) => x.querySelector("b").textContent === "Suave").click());
    await browser.waitUntil(async () => (await firme())?.posto, { timeout: 90_000, interval: 300, timeoutMsg: "o plano não ficou estabilizado" })
      .catch(async (e) => { throw new Error(`${e.message}: ${(await firme())?.texto}`); });
    await foto("92846-estabilizar");
    // Camadas: os modelos descarregam-se, a análise corre no processo à parte e diz como ficou. O vídeo de teste não tem ninguém:
    // o editor tem de o dizer e deixar a luz oval como estava.
    await separador(browser, "Luz");
    if ((await clicarBotao(browser, "Separar a pessoa do fundo")) !== "ok") throw new Error("botão «Separar a pessoa do fundo» indisponível");
    const inicioDasCamadas = Date.now();
    const daColuna = () => browser.execute(() => ({ aviso: document.querySelector(".cam-fim")?.dataset.qualidade, erro: document.querySelector(".cam-erro")?.textContent }));
    await browser.waitUntil(async () => { const x = await daColuna(); return x.aviso || x.erro; }, { timeout: 300_000, interval: 1000, timeoutMsg: "a separação das camadas não acabou em 5 minutos" });
    const camadas = await daColuna();
    console.log(`[camadas] ${JSON.stringify(camadas)} em ${Math.round((Date.now() - inicioDasCamadas) / 1000)} s`);
    await foto("9284-camadas");
    if (camadas.erro) throw new Error(`a separação das camadas falhou: ${camadas.erro}`);
    if (camadas.aviso !== "ma") throw new Error(`num vídeo sem ninguém a separação saiu «${camadas.aviso}»`);
    await browser.execute(() => document.querySelector(".visor-regua").focus());
    await browser.keys("Home");
    for (let i = 0; i < 18; i++) await browser.keys("ArrowRight");
    await browser.pause(1500);
    const cores = await coresNoVisor(browser);
    noVisor = { t: (await visor(browser)).t, cores };
    await foto("9285-cor-profissional");
  });

  // Um número para comparar entre corridas: as imagens por segundo do visor e, ao lado, quanto valia a máquina nesse momento.
  // Só diz; não falha. O que o plano tem vai na linha: só se comparam corridas com o mesmo.
  await passo("desempenho do visor, para comparar entre corridas", async () => {
    await browser.execute(() => document.querySelector(".visor-regua").focus());
    await browser.keys("Home");
    await browser.pause(800);
    const maquina = await browser.execute(medirAMaquina);
    await browser.execute(() => {
      const vezes = (window.__desempenho = []);
      const de = WebGL2RenderingContext.prototype.texImage2D;
      let desenhos = 0;
      WebGL2RenderingContext.prototype.texImage2D = function (...x) {
        if (x[x.length - 1] instanceof HTMLVideoElement || x[x.length - 1] instanceof HTMLCanvasElement) desenhos++;
        return de.apply(this, x);
      };
      window.__desempenhoFim = () => void (WebGL2RenderingContext.prototype.texImage2D = de);
      const ver = () => {
        const v = document.querySelector("video.activo");
        if (window.__desempenho !== vezes) return;
        vezes.push({ agora: performance.now(), toca: Boolean(v && !v.paused), desenhos, t: document.querySelector(".visor-palco")?.dataset.t, largura: document.querySelector(".visor-imagem canvas")?.width ?? 0 });
        requestAnimationFrame(ver);
      };
      ver();
    });
    if ((await clicarBotao(browser, "Tocar")) !== "ok") throw new Error("botão «Tocar» indisponível");
    await browser.pause(4000);
    const m = await browser.execute(() => {
      const v = window.__desempenho.filter((x) => x.toca);
      window.__desempenho = null;
      window.__desempenhoFim();
      return { v, tem: [...document.querySelectorAll(".visor-imagem")].map((x) => ({ ...x.dataset })) };
    });
    await clicarBotao(browser, "Parar");
    if (m.v.length < 2) return console.log("[desempenho] o vídeo não tocou: sem número");
    const s = (m.v.at(-1).agora - m.v[0].agora) / 1000;
    const instantes = new Set(m.v.map((x) => x.t)).size;
    console.log(`[desempenho] visor: ${(instantes / s).toFixed(1)} imagens e ${((m.v.at(-1).desenhos - m.v[0].desenhos) / s).toFixed(1)} desenhos por segundo, tela a ${m.v.at(-1).largura} de largura (cor, cantos, 2 efeitos, luz e câmara) · máquina: conta ${maquina.conta} ms, desenho ${maquina.desenho} ms, ${maquina.placa}`);
  });

  await passo("peças: um nome de passo e uma frase desenham-se, vêem-se no visor e desfazem-se", async () => {
    await separador(browser, "Texto");
    const cartao = 'section[aria-label="Capítulos, passos e frases"]';
    await (await browser.$(cartao)).waitForExist({ timeout: 10_000 });
    const carregar = (texto) => browser.execute((c, t) => { const b = [...document.querySelectorAll(`${c} button`)].find((x) => x.textContent === t); if (!b || b.disabled) return false; b.click(); return true; }, cartao, texto);
    for (const [botao, nome] of [["Passo aqui", "92855-passo"], ["Frase aqui", "92856-frase"]]) {
      await browser.execute(() => document.querySelector(".visor-regua").focus());
      await browser.keys("Home");
      if (!(await carregar(botao))) throw new Error(`botão «${botao}» indisponível`);
      await browser.waitUntil(() => browser.execute(() => Boolean(document.querySelector("img.visor-motion")?.naturalWidth)), { timeout: 20_000, interval: 300, timeoutMsg: "a peça não se desenhou no visor" });
      if (!(await carregar("Ver"))) throw new Error("botão «Ver» indisponível");
      await browser.waitUntil(() => browser.execute(() => document.querySelector("img.visor-motion")?.dataset.visivel === "true"), { timeout: 5000, interval: 200, timeoutMsg: "«Ver» não a mostrou" });
      await foto(nome);
      await browser.execute(() => [...document.querySelectorAll("button")].find((b) => b.textContent === "Desfazer").click());
      await browser.waitUntil(() => browser.execute(() => !document.querySelector("img.visor-motion")), { timeout: 5000, interval: 200, timeoutMsg: "«Desfazer» não a tirou" });
    }
  });

  // O acabamento do vídeo todo entra por cima de tudo o que o plano já tem: guarda-se outra vez o que o visor mostra.
  await passo("acabamento do vídeo todo: halo e profundidade no visor", async () => {
    await separador(browser, "Cor");
    await browser.execute(() => [...document.querySelectorAll(".im-seccao summary")].find((x) => x.textContent === "Acabamento do vídeo todo").click());
    for (const id of ["im-video-halo", "im-video-profundidade"]) {
      await (await browser.$(`#${id}`)).waitForExist({ timeout: 5000 });
      await browser.execute((q) => {
        const c = document.querySelector(`#${q}`);
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(c, "80");
        c.dispatchEvent(new Event("input", { bubbles: true }));
        c.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
      }, id);
      await browser.pause(800);
      const ficou = await browser.execute((q) => document.querySelector(`#${q}`)?.value, id);
      if (ficou !== "80") throw new Error(`o acabamento «${id}» ficou a ${ficou}`);
    }
    await browser.execute(() => document.querySelector(".visor-regua").focus());
    await browser.keys("Home");
    for (let i = 0; i < 18; i++) await browser.keys("ArrowRight");
    await browser.pause(1500);
    if (noVisor) noVisor = { t: (await visor(browser)).t, cores: await coresNoVisor(browser) };
    await foto("92857-acabamento");
  });

  // Uma transição para o terceiro plano: o visor junta os dois, e o vídeo tem de sair igual a meio dela.
  let naPassagem = null;
  await passo("transições: pôr uma passagem entre dois planos e vê-la no visor", async () => {
    await separador(browser, "Efeitos");
    // O segundo pedaço começa no princípio do bruto (dividiu-se e trocou-se a ordem lá atrás): não há de onde passar, e diz-se.
    await (await browser.$$(".corte-pedaco"))[1].click();
    await esperarTexto(browser, "Aqui fica corte seco", 10_000, "não disse que ali não cabe uma passagem");
    await (await browser.$$(".corte-pedaco"))[2].click();
    await esperarTexto(browser, "Passagem para este plano", 5000, "o separador Efeitos não mostrou as passagens");
    await browser.waitUntil(() => browser.execute(() => [...document.querySelectorAll('section[aria-label="Passagem para este plano"] button')].some((b) => b.textContent.startsWith("Foco") && !b.disabled)), {
      timeout: 10_000, interval: 200, timeoutMsg: "não deixou escolher uma passagem para o terceiro plano",
    });
    if ((await clicarBotao(browser, "Foco")) !== "ok") throw new Error("passagem «Foco» indisponível");
    await browser.waitUntil(() => browser.execute(() => document.querySelector(".visor-imagem")?.dataset.passagem === "foco"), {
      timeout: 20_000, interval: 200, timeoutMsg: "o visor não mostrou a passagem",
    });
    await browser.pause(1500);
    naPassagem = { t: (await visor(browser)).t, cores: await coresNoVisor(browser) };
    await foto("9286-passagem");
  });
  await separador(browser, "Plano");

  await passo("exportar 1080×1920", async () => {
    const mp4 = path.join(pastaExportar, "Teste automatico.mp4");
    await exportarNoEntregar(browser, mp4);
    await foto("93-corte-exportado");
    const m = medidas(mp4);
    if (!m) throw new Error("não consegui ler as medidas do MP4 (sem ffprobe?)");
    if (m.l !== 1080 || m.a !== 1920) throw new Error(`o MP4 saiu ${m.l}×${m.a}`);
    if (m.fps !== 25) throw new Error(`o bruto é a 25 e o Reels aceita-o, mas o MP4 saiu a ${m.fps}`);
    if (semCor) {
      // Só o topo do quadro, longe da legenda (que tem cor). O vídeo de teste é todo às cores.
      const s = saturacaoMedia(mp4, "crop=1080:600:0:0");
      console.log(`[cor] saturação média do vídeo exportado: ${s}`);
      if (!(s < 4)) throw new Error(`o ajuste de cor não saiu no vídeo: saturação média ${s}`);
    }
  });

  if (noVisor) {
    await passo("o vídeo exportado é igual ao que o visor mostrava", async () => {
      const { media, pior } = compararComOVideo(path.join(pastaExportar, "Teste automatico.mp4"), noVisor);
      console.log(`[imagem] visor e vídeo aos ${Math.round(noVisor.t)} ms: diferença média ${media.toFixed(1)}, pior bloco ${pior.toFixed(1)} (em 255)`);
      if (media > 3 || pior > 12) throw new Error(`o visor e o vídeo não batem certo: média ${media.toFixed(1)}, pior ${pior.toFixed(1)}`);
    });
  }
  if (naPassagem) {
    await passo("a passagem entre planos sai no vídeo como se via no visor", async () => {
      const { media, pior } = compararComOVideo(path.join(pastaExportar, "Teste automatico.mp4"), naPassagem);
      console.log(`[imagem] passagem aos ${Math.round(naPassagem.t)} ms: diferença média ${media.toFixed(1)}, pior bloco ${pior.toFixed(1)} (em 255)`);
      if (media > 3 || pior > 12) throw new Error(`a passagem não bate certo: média ${media.toFixed(1)}, pior ${pior.toFixed(1)}`);
    });
  }

  // O vídeo final vê-se no Entregar, a capa abre-o sozinha, e sem o Hub não se sobe nem se entrega nada.
  await passo("entregar: ver o vídeo final e abrir a capa com ele", async () => {
    const ver = () => browser.execute(() => {
      const v = document.querySelector("video.entregar-video");
      return v && { pronto: v.readyState, largura: v.videoWidth, segundos: v.duration, erro: v.error?.message };
    });
    await browser.waitUntil(async () => (await ver())?.pronto >= 1, { timeout: 20_000, interval: 300, timeoutMsg: "o vídeo final não abriu" });
    const v = await ver();
    if (v.largura !== 1080 || !(v.segundos > 1)) throw new Error(`o vídeo final abriu mal: ${JSON.stringify(v)}`);
    for (const b of ["Subir", "Aprovo, entregar"]) {
      const estado = await browser.execute((t) => {
        const x = [...document.querySelectorAll("main button")].find((y) => y.textContent.trim() === t);
        return x ? x.disabled : null;
      }, b);
      if (estado !== true) throw new Error(`sem sessão no Hub, «${b}» devia estar desactivado (${estado})`);
    }
    if ((await clicarBotao(browser, "Fazer a capa")) !== "ok") throw new Error("botão «Fazer a capa» indisponível");
    await browser.waitUntil(() => browser.execute(() => document.querySelectorAll(".capa-miniatura:not(.vazia)").length >= 12), {
      timeout: 60_000, interval: 500, timeoutMsg: "a Capa não abriu sozinha o vídeo exportado",
    });
    await foto("931-capa-do-exportado");
    await separador(browser, "Plano");
  });

  if (!comMusica) return;
  const semMusica = existsSync(path.join(pastaExportar, "Teste automatico.mp4"))
    ? medirSom(path.join(pastaExportar, "Teste automatico.mp4"))
    : null;

  // Música (F2): escolhe-se, toca no visor a acompanhar o relógio, e sai no vídeo exportado.
  const musicaNoVisor = await passo("música: tocar no visor", async () => {
    await separador(browser, "Som");
    if ((await clicarBotao(browser, "Escolher música")) !== "ok") throw new Error("botão «Escolher música» indisponível");
    await esperarTexto(browser, "Volume da música aproximado", 60_000, "a música não ficou pronta para o visor");
    const m = await musicaContraOVideo(browser);
    await foto("94-musica-no-visor");
    console.log(`[música] ${JSON.stringify(m)}`);
    if (m.paradas > 0) throw new Error(`o vídeo tocava e a música não, em ${m.paradas} de ${m.imagens} imagens`);
    if (m.paragens > 3) throw new Error(`a música parou e recomeçou ${m.paragens} vezes com o vídeo a tocar`);
    // A seguir a um corte, uma imagem pode apanhar a música ainda a acertar-se.
    if (m.meio > 100 || m.longe > m.imagens / 10) throw new Error(`a música não acompanha o vídeo: a meio ${m.meio} ms, e longe em ${m.longe} de ${m.imagens} imagens`);
    if (!(m.volume > 0)) throw new Error("a música estava sem volume");
    await browser.pause(400);
    if (!(await browser.execute(() => document.querySelector("audio.visor-musica").paused))) throw new Error("a música continuou depois de o visor parar");
  });

  // Só este precisa da música no visor; os outros testes correm à mesma.
  if (musicaNoVisor) await passo("exportar com música", async () => {
    const mp4 = path.join(pastaExportar, "Teste automatico.mp4");
    rmSync(mp4, { force: true }); // o da exportação sem música: tem de aparecer um novo
    const { total } = await visor(browser);
    await exportarNoEntregar(browser, mp4);
    await foto("95-exportado-com-musica");
    const m = medidas(mp4);
    if (!m || m.l !== 1080 || m.a !== 1920) throw new Error(`o MP4 saiu ${JSON.stringify(m)}`);
    const som = medirSom(mp4);
    console.log(`[música] sem: ${JSON.stringify(semMusica)} · com: ${JSON.stringify(som)} · linha do tempo: ${total} ms`);
    if (!(Math.abs(som.ms - total) < 150)) throw new Error(`o vídeo tem ${som.ms} ms e a linha do tempo ${total}`);
    if (!(Math.abs(som.lufs + 14) <= 1)) throw new Error(`o volume final é ${som.lufs} LUFS, esperava −14 ±1`);
    if (!(som.agudos > -45) || (semMusica && !(som.agudos > semMusica.agudos + 15))) {
      throw new Error(`a música não se ouve no vídeo: agudos a ${som.agudos} dB (sem música: ${semMusica?.agudos})`);
    }
  });
  // Ecrã Áudio (F2): liga-se o tratamento, ouve-se no visor antes e depois, e o vídeo sai certo em tempo e volume.
  await passo("áudio: limpar e realçar", async () => {
    const mp4 = path.join(pastaExportar, "Teste automatico.mp4");
    const antes = medirSom(mp4);
    const somDoVisor = () => browser.execute(() => document.querySelector(".visor-palco")?.dataset.som ?? "");
    const esperarSom = (som, ms) =>
      browser.waitUntil(async () => (await somDoVisor()) === som, { timeout: ms, interval: 200, timeoutMsg: `o visor não passou ao som «${som}»` });
    const carregar = async (texto) => {
      const r = await clicarBotao(browser, texto);
      if (r !== "ok") throw new Error(`botão «${texto}»: ${r}`);
    };
    await browser.execute(() => window.__hnTeste.ir("montar/som"));
    await esperarTexto(browser, "Limpar o ruído", 20_000, "o separador Som não abriu");
    if ((await somDoVisor()) !== "origem") throw new Error("o tratamento devia vir desligado");
    const inicio = Date.now();
    await carregar("Muito");
    await carregar("Realçar a voz");
    await esperarTexto(browser, "Som tratado aproximado", 90_000, "o som tratado não ficou pronto para o visor");
    await esperarSom("tratado", 5000);
    const demorou = Date.now() - inicio;
    await browser.execute(() => document.querySelector(".visor-tocar").click());
    const t = () => browser.execute(() => Number(document.querySelector(".visor-palco").dataset.t));
    await browser.waitUntil(async () => (await t()) > 800, { timeout: 15_000, interval: 100, timeoutMsg: "o visor não tocou o som tratado" });
    await carregar("Som antes");
    await esperarSom("origem", 5000);
    await carregar("Depois");
    await esperarSom("tratado", 5000);
    await foto("95b-audio");
    const { total } = await visor(browser);
    await separador(browser, "Plano");
    rmSync(mp4, { force: true });
    await exportarNoEntregar(browser, mp4);
    const depois = medirSom(mp4);
    console.log(`[áudio] tratar: ${demorou} ms · antes: ${JSON.stringify(antes)} · depois: ${JSON.stringify(depois)}`);
    if (!(Math.abs(depois.ms - total) < 150)) throw new Error(`o vídeo tem ${depois.ms} ms e a linha do tempo ${total}`);
    if (!(Math.abs(depois.lufs + 14) <= 1)) throw new Error(`o volume final é ${depois.lufs} LUFS, esperava −14 ±1`);
    // Volta a ficar desligado, como estava.
    await browser.execute(() => window.__hnTeste.ir("montar/som"));
    await esperarTexto(browser, "Limpar o ruído", 20_000, "o separador Som não voltou a abrir");
    await carregar("Não");
    await carregar("Realçar a voz");
    await esperarSom("origem", 5000);
  });
  // Cópias comprimidas (F2): fazem-se, e com os originais fora do sítio o editor vive delas; quando voltam, usa-os.
  await passo("sem o original: usa a cópia comprimida", async () => {
    await browser.execute(() => window.__hnTeste.ir("hoje"));
    await browser.pause(1500); // o Montar grava ao sair
    await browser.execute(() => {
      const invocar = window.__TAURI_INTERNALS__.invoke;
      window.__hnArquivo = null;
      (async () => {
        const caminho = localStorage.getItem("hn-estudio.corte.ultimo-projecto");
        const p = await invocar("projecto_abrir", { caminho });
        const inicio = performance.now();
        const r = await invocar("arquivo_fazer", { projecto: p });
        const ms = Math.round(performance.now() - inicio);
        for (const c of r.copias) p.brutos.find((b) => b.id === c.bruto_id).comprimido = c.comprimido;
        await invocar("projecto_gravar", { caminho, projecto: p });
        window.__hnArquivo = { ms, erros: r.erros, copias: r.copias.map((c) => c.comprimido), originais: p.brutos.map((b) => b.original.caminho) };
      })().catch((e) => (window.__hnArquivo = { falhou: String(e) }));
    });
    await browser.waitUntil(() => browser.execute(() => Boolean(window.__hnArquivo)), {
      timeout: 240_000, interval: 1000, timeoutMsg: "as cópias comprimidas não acabaram em 4 min",
    });
    const r = await browser.execute(() => window.__hnArquivo);
    console.log(`[arquivo] ${JSON.stringify(r)}`);
    if (r.falhou || r.erros.length) throw new Error(`as cópias falharam: ${r.falhou ?? JSON.stringify(r.erros)}`);
    if (r.copias.length === 0 || r.copias.some((c) => c.bits !== 10)) throw new Error("esperava cópias em 10 bits");

    const mp4 = path.join(pastaExportar, "Teste automatico.mp4");
    for (const o of r.originais) renameSync(o, `${o}.fora`);
    try {
      await browser.execute(() => window.__hnTeste.ir("montar/plano"));
      await esperarTexto(browser, "a usar a cópia comprimida", 20_000, "o Montar não disse que estava a usar a cópia");
      await foto("96-da-copia-comprimida");
      const { total } = await visor(browser);
      rmSync(mp4, { force: true });
      await exportarNoEntregar(browser, mp4);
      const m = medidas(mp4);
      if (!m || m.l !== 1080 || m.a !== 1920) throw new Error(`da cópia, o MP4 saiu ${JSON.stringify(m)}`);
      const som = medirSom(mp4);
      if (!(Math.abs(som.ms - total) < 150)) throw new Error(`da cópia, o vídeo tem ${som.ms} ms e a linha do tempo ${total}`);
      await voltarAoCorte(browser);
    } finally {
      for (const o of r.originais) renameSync(`${o}.fora`, o);
    }
    await browser.execute(() => window.dispatchEvent(new Event("focus")));
    await browser.waitUntil(async () => !(await textoDoEcra(browser)).includes("a usar a cópia comprimida"), {
      timeout: 10_000, interval: 300, timeoutMsg: "com o original de volta, o Montar continuou na cópia",
    });

    // Os originais noutra pasta: o editor não os acha sozinho, e com «Procurar numa pasta» volta a usá-los.
    const outra = path.join(process.env.HN_TESTE_PASTA, "aula", "clips");
    mkdirSync(outra, { recursive: true });
    for (const o of r.originais) renameSync(o, path.join(outra, path.basename(o)));
    try {
      await browser.execute(() => window.dispatchEvent(new Event("focus")));
      await esperarTexto(browser, "a usar a cópia comprimida", 20_000, "o Montar não deu pela falta dos originais");
      await foto("961-procurar-numa-pasta");
      const b = await clicarBotao(browser, "Procurar numa pasta");
      if (b !== "ok") throw new Error(`«Procurar numa pasta»: ${b}`);
      await esperarTexto(browser, "Encontrei", 30_000, "não encontrou os originais na pasta");
      if ((await textoDoEcra(browser)).includes("a usar a cópia comprimida")) throw new Error("encontrou os originais e continuou na cópia");
      await visor(browser);
      await foto("962-encontrou-os-originais");
    } finally {
      for (const o of r.originais) renameSync(path.join(outra, path.basename(o)), o);
    }
    await browser.execute(() => window.dispatchEvent(new Event("focus")));
    await browser.pause(1000);
  });
  // Cada grupo começa no projecto deste teste, com planos. Se o anterior deixou outro aberto, diz-se uma vez e volta-se a ele:
  // senão os grupos seguintes corriam todos no projecto errado e uma falha parecia oito.
  let anterior = "o corte";
  const grupo = async (nome, correr) => {
    const aberto = () => browser.execute(() => ({ titulo: document.querySelector(".corte-titulo")?.value ?? "nenhum", planos: document.querySelectorAll(".corte-pedaco").length }));
    const certo = (x) => x.titulo === "Teste automatico" && x.planos > 0;
    let x = null;
    await browser.waitUntil(async () => certo((x = await aberto())), { timeout: 8_000, interval: 300 }).catch(() => undefined); // pode ainda estar a abrir
    if (!certo(x)) {
      const estava = `«${x.titulo}», com ${x.planos} planos`;
      await browser.execute(() => window.__hnTeste.ir("montar/plano", null));
      await browser.waitUntil(async () => certo((x = await aberto())), { timeout: 15_000, interval: 300 }).catch(() => undefined);
      falhar(`corte · antes de «${nome}»`, `«${anterior}» deixou aberto o projecto ${estava}, em vez de «Teste automatico». ${certo(x) ? "Voltei a ele e segui." : "Não consegui voltar: este grupo não correu."}`);
      if (!certo(x)) return;
    }
    anterior = nome;
    await correr();
  };
  await grupo("muitos cortes", () => testarMuitosCortes(browser, passo, pastaExportar));
  await grupo("olhos", () => testarOlhos(browser, passo, foto));
  await grupo("procurar e aprender", () => testarProcurarEAprender(browser, passo, foto));
  await grupo("montar em lote", () => testarLote(browser, passo, foto));
  await grupo("um só caminho", () => testarUmSoCaminho(browser, passo, foto));
  // Ritmo: escolhe-se a música e a receita, os cortes vão às batidas, e a música toca certa com o vídeo.
  await grupo("ritmo", () => testarRitmo(browser, passo, foto, pastaExportar));
  if (envato) await grupo("envato", () => testarEnvato(browser, passo, foto, envato));
}

/** Olhos: dividir e medir um bruto corre no computador; vê-lo com a IA pede uma chave, que aqui não há. */
async function testarOlhos(browser, passo, foto) {
  await passo("olhos: divide o bruto em planos e diz quanto custa vê-lo, sem chave e sem gastar", async () => {
    const r = await browser.executeAsync((feito) => {
      const invocar = window.__TAURI_INTERNALS__.invoke;
      const caminho = localStorage.getItem("hn-estudio.corte.ultimo-projecto");
      (async () => {
        const projecto = await invocar("projecto_abrir", { caminho });
        const brutoId = projecto.brutos[0].id;
        const e = await invocar("ia_preparar", { projecto, brutoId });
        const outra = await invocar("ia_estado", { projecto });
        const semChave = await invocar("ia_ver", { projecto, brutoId, rever: false }).then(() => "viu", (x) => String(x));
        return { e, guardado: outra.find((x) => x.bruto_id === brutoId)?.preparado, semChave };
      })().then(feito, (x) => feito({ falhou: String(x) }));
    });
    if (r.falhou) throw new Error(r.falhou);
    console.log(`[olhos] ${JSON.stringify(r)}`);
    if (!r.e.preparado || !(r.e.por_ver > 0) || !(r.e.custo > 0)) throw new Error(`não preparou: ${JSON.stringify(r.e)}`);
    if (!r.guardado) throw new Error("o que se mediu não ficou guardado");
    if (!r.semChave.includes("Entra no Hub")) throw new Error(`sem chave disse: ${r.semChave}`);
    await esperarTexto(browser, "O que a IA viu", 5_000, "falta o cartão «O que a IA viu»");
    await esperarTexto(browser, "Entra no Hub, em «O meu trabalho», para usar a IA", 10_000, "não diz que falta entrar no Hub");
    await foto("96-o-que-a-ia-viu");
  });

  await passo("olhos: sem chave monta com as regras do corte, explica cada escolha e não deixa nada por decidir", async () => {
    const r = await browser.executeAsync((feito) => {
      const invocar = window.__TAURI_INTERNALS__.invoke;
      const caminho = localStorage.getItem("hn-estudio.corte.ultimo-projecto");
      (async () => {
        // Só se pede a montagem: o projecto do teste fica como estava.
        const p = await invocar("projecto_abrir", { caminho });
        const projecto = { ...p, linha_do_tempo: { ...p.linha_do_tempo, editada_a_mao: false } };
        const m = await invocar("ia_montar", { projecto, duracaoS: [7, 60], comIa: true });
        const linha = await invocar("corte_montar", { projecto: { ...projecto, corte: { ...p.corte, sugestoes: m.sugestoes }, ia: { ...p.ia, decisoes: m.decisoes } } });
        return { com_ia: m.com_ia, avisos: m.avisos, pendentes: m.sugestoes.filter((s) => s.estado === "pendente").length, escolhas: m.decisoes.map((d) => [d.titulo, d.fez]), clips: linha.faixas[0].clips.length };
      })().then(feito, (x) => feito({ falhou: String(x) }));
    });
    if (r.falhou) throw new Error(r.falhou);
    console.log(`[olhos] ${JSON.stringify(r)}`);
    if (r.com_ia || !r.avisos.some((a) => a.includes("Entra no Hub"))) throw new Error(`sem chave devia dizê-lo: ${JSON.stringify(r)}`);
    if (r.pendentes > 0 || !(r.clips > 0) || r.escolhas.some(([t, f]) => !t || !f)) throw new Error(`montagem incompleta: ${JSON.stringify(r)}`);
  });

  await passo("olhos: a escolha das câmaras e das passagens faz a conta, pede o Hub e desfaz-se, sem mexer no projecto", async () => {
    const r = await browser.executeAsync((feito) => {
      const invocar = window.__TAURI_INTERNALS__.invoke;
      const caminho = localStorage.getItem("hn-estudio.corte.ultimo-projecto");
      (async () => {
        const p = await invocar("projecto_abrir", { caminho });
        // Só aqui na memória: o mesmo bruto a fazer de duas câmaras que gravaram ao mesmo tempo.
        const [b] = p.brutos;
        const camara = (id, bruto_id) => ({ id, nome: id, cor: null, ficheiros: [{ bruto_id, inicio_ms: 0, relogio: 1, acerto: "som", aviso: null }] });
        const projecto = {
          ...p,
          brutos: [...p.brutos, { ...b, id: "maos" }],
          gravacoes: [{ id: "g", confirmada: true, som: "cara", camaras: [camara("cara", b.id), camara("maos", "maos")] }],
        };
        const falhou = (x) => String(x);
        const planos = (x) => x.linha_do_tempo.faixas.find((f) => f.tipo === "video").clips;
        const c = planos(projecto).find((x) => x.bruto_id === b.id);
        const troca = { bruto_id: b.id, inicio_ms: c.entrada_ms, fim_ms: c.saida_ms };
        const decisao = { id: "d", area: "camara", titulo: "maos", viu: "", ouviu: "", fez: "x", estado: "desfeita", trocas: [{ ...troca, camara: "maos" }], antes: [{ ...troca, camara: "" }] };
        const posta = await invocar("ia_camaras_desfazer", { projecto: { ...projecto, ia: { ...p.ia, decisoes: [decisao] } }, id: "d" });
        const tirada = await invocar("ia_camaras_desfazer", { projecto: posta, id: "d" });
        const quantas = (x) => planos(x).filter((y) => y.camara === "maos").length;
        return {
          custo: await invocar("ia_camaras_custo", { projecto }),
          semHub: await invocar("ia_camaras", { projecto }).then(() => "escolheu", falhou),
          trocas: [quantas(posta), posta.ia.decisoes[0].estado, quantas(tirada), tirada.ia.decisoes[0].estado],
          custoDasPassagens: await invocar("ia_passagens_custo", { projecto: p }),
          passagens: await invocar("ia_passagens", { projecto: p }).then((x) => x, falhou),
        };
      })().then(feito, (x) => feito({ falhou: String(x) }));
    });
    if (r.falhou) throw new Error(r.falhou);
    console.log(`[olhos] ${JSON.stringify(r)}`);
    if (!(r.custo > 0) || !r.semHub.includes("Entra no Hub")) throw new Error(`câmaras: ${JSON.stringify(r)}`);
    if (JSON.stringify(r.trocas) !== JSON.stringify([1, "feita", 0, "desfeita"])) throw new Error(`a troca não se fez ou não se desfez: ${JSON.stringify(r.trocas)}`);
    // Sem a IA ter visto os brutos não há nada a escolher, e não se pergunta nem se paga.
    if (r.custoDasPassagens !== 0 || r.passagens.projecto !== null || r.passagens.custou !== 0) throw new Error(`passagens: ${JSON.stringify(r)}`);
  });

  await passo("olhos: «tira este plano», escrito, muda o vídeo e desfaz-se", async () => {
    const planos = () => browser.execute(() => document.querySelectorAll(".corte-pedaco").length);
    const antes = await planos();
    if (antes < 2) return console.log("[olhos] só um plano na linha do tempo: não há o que tirar");
    await browser.execute(() => document.getElementById("montar-ia-ia-pedir").click());
    const caixa = await browser.$('textarea[aria-label="O que queres mudar"]');
    await caixa.waitForDisplayed({ timeout: 5_000 });
    await caixa.setValue("tira este plano");
    // Pelo cartão: «Pedir» também é o começo do separador «Pedir mudanças», que vem antes.
    const pediu = await browser.execute(() => {
      const b = document.querySelector('.ia-conversa button[type="submit"]');
      if (b?.textContent !== "Pedir" || b.disabled) return false;
      b.click();
      return true;
    });
    if (!pediu) throw new Error("botão «Pedir» indisponível");
    await browser.waitUntil(async () => (await planos()) === antes - 1, { timeout: 15_000, interval: 300, timeoutMsg: "o plano não saiu" });
    await foto("96b-pedir-mudancas");
    await browser.execute(() => [...document.querySelectorAll(".ia-conversa button")].find((b) => b.textContent === "Desfazer").click());
    await browser.waitUntil(async () => (await planos()) === antes, { timeout: 15_000, interval: 300, timeoutMsg: "o plano não voltou" });
    await browser.execute(() => document.getElementById("montar-ia-ia-fez").click());
  });

  await passo("olhos: mudar o objectivo do vídeo grava-se, não mexe nos planos e desfaz-se", async () => {
    const planos = () => browser.execute(() => document.querySelectorAll(".corte-pedaco").length);
    const escolhido = () => browser.execute(() => document.querySelector('select[aria-label="Objectivo"]')?.value);
    const lista = await browser.$('select[aria-label="Objectivo"]');
    await lista.waitForDisplayed({ timeout: 10_000 });
    const [antes, quantos] = [await escolhido(), await planos()];
    // Mudar de objectivo não pode deixar cortes por decidir num vídeo já montado, nem depois do «Desfazer».
    const porDecidir = async () => {
      await browser.pause(1500); // grava-se sozinho
      return browser.executeAsync((feito) => {
        const caminho = localStorage.getItem("hn-estudio.corte.ultimo-projecto");
        window.__TAURI_INTERNALS__.invoke("projecto_abrir", { caminho }).then((p) => feito(p.corte.sugestoes.filter((s) => s.estado === "pendente").length), (x) => feito(String(x)));
      });
    };
    const pendentes = await porDecidir();
    await lista.selectByVisibleText("Aula ou curso");
    await browser.waitUntil(async () => (await escolhido()) === "aula", { timeout: 10_000, interval: 200, timeoutMsg: "o objectivo não mudou" });
    await foto("96f-objectivo");
    if ((await porDecidir()) !== pendentes) throw new Error("mudar o objectivo deixou cortes por decidir");
    if ((await planos()) !== quantos) throw new Error("mudar o objectivo mexeu nos planos já montados");
    if ((await clicarBotao(browser, "Desfazer")) !== "ok") throw new Error("botão «Desfazer» indisponível");
    await browser.waitUntil(async () => (await escolhido()) === antes, { timeout: 10_000, interval: 200, timeoutMsg: "o objectivo não voltou" });
    const ficaram = await porDecidir();
    if (ficaram !== pendentes) throw new Error(`havia ${pendentes} cortes por decidir e agora há ${ficaram}`);
  });
}

/**
 * Olhos: procurar nos brutos já vistos e esquecer o que se aprendeu. Aqui a IA não vê nada: escreve-se à mão o que ela
 * teria guardado de um bruto e o que o Davi teria mudado em três vídeos. No fim fica tudo como estava.
 */
async function testarProcurarEAprender(browser, passo, foto) {
  const dados = path.join(process.env.APPDATA ?? "", process.env.HN_IDENTIFICADOR ?? "com.hnhitnails.estudio");
  const vistos = path.join(dados, "vistos");
  const aprendido = path.join(dados, "aprendido.json");
  const invocar = (comando, args) => browser.executeAsync((c, a, feito) => {
    window.__TAURI_INTERNALS__.invoke(c, a).then((x) => feito({ x }), (e) => feito({ falhou: String(e) }));
  }, comando, args).then((r) => { if (r.falhou) throw new Error(`${comando}: ${r.falhou}`); return r.x; });
  const caminho = await browser.execute(() => localStorage.getItem("hn-estudio.corte.ultimo-projecto"));
  const repor = [];
  await browser.execute(() => window.__hnTeste.ir("hoje"));
  await browser.pause(1500); // o Montar grava ao sair
  try {
    await passo("olhos: acha um plano pelas palavras, põe-no no vídeo e desfaz-se", async () => {
      const antes = await invocar("projecto_abrir", { caminho });
      repor.push(async () => {
        const agora = await invocar("projecto_abrir", { caminho });
        await invocar("projecto_gravar", { caminho, projecto: { ...antes, revisao: agora.revisao } });
      });
      const nome = readdirSync(vistos).find((f) => f.endsWith(".json") && antes.brutos.some((b) => b.nome === JSON.parse(readFileSync(path.join(vistos, f), "utf8")).nome));
      if (!nome) throw new Error("não há nenhum bruto desta peça medido");
      const ficheiro = path.join(vistos, nome);
      const original = readFileSync(ficheiro, "utf8");
      repor.push(() => writeFileSync(ficheiro, original));
      const g = JSON.parse(original);
      Object.assign(g.planos[0], { papel: "processo", descricao: "Primeira pétala, de ensaio", etiquetas: ["petala", "ensaio"], desfocado: [] });
      writeFileSync(ficheiro, JSON.stringify(g));

      await browser.execute(() => window.__hnTeste.ir("montar/plano"));
      const caixa = await browser.$('input[aria-label="O que procuras"]');
      await caixa.waitForDisplayed({ timeout: 15_000 });
      const planos = () => browser.execute(() => document.querySelectorAll(".corte-pedaco").length);
      await browser.waitUntil(async () => (await planos()) > 0, { timeout: 15_000, interval: 300, timeoutMsg: "a linha do tempo não abriu" });
      const quantos = await planos();
      await caixa.setValue("pétalas ensaio");
      // Na lista da procura: a mesma frase também aparece no cartão do plano à frente.
      await (await browser.$(".ia-achado")).waitForDisplayed({ timeout: 10_000, timeoutMsg: "não achou o plano" });
      const achou = await browser.execute(() => document.querySelector(".ia-achado").textContent);
      if (!achou.includes("Primeira pétala, de ensaio")) throw new Error(`achou outro plano: ${achou}`);
      await foto("96d-procurar");
      if ((await clicarBotao(browser, "Pôr no vídeo")) !== "ok") throw new Error("botão «Pôr no vídeo» indisponível");
      await browser.waitUntil(async () => (await planos()) === quantos + 1, { timeout: 15_000, interval: 300, timeoutMsg: "o plano não entrou" });
      await browser.execute(() => document.activeElement?.blur());
      await browser.keys(["Control", "z"]);
      await browser.waitUntil(async () => (await planos()) === quantos, { timeout: 15_000, interval: 300, timeoutMsg: "o plano não saiu com o Desfazer" });
    });
    await passo("olhos: à terceira pergunta, com «sim» aprende, e «Esquecer» apaga", async () => {
      const havia = existsSync(aprendido) ? readFileSync(aprendido, "utf8") : null;
      repor.push(() => (havia === null ? rmSync(aprendido, { force: true }) : writeFileSync(aprendido, havia)));
      await browser.execute(() => window.__hnTeste.ir("entregar"));
      writeFileSync(aprendido, JSON.stringify({ vistos: { "ensaio-1": ["ordem"], "ensaio-2": ["ordem"], "ensaio-3": ["ordem"] } }));
      await browser.execute(() => window.__hnTeste.ir("hoje"));
      await esperarTexto(browser, "desfizeste a ordem que a IA escolheu", 10_000, "não perguntou");
      await foto("96e-aprender");
      if ((await clicarBotao(browser, "Sim, passa a ser assim")) !== "ok") throw new Error("botão «Sim» indisponível");
      await esperarTexto(browser, "deixar os planos pela ordem em que foram filmados.", 5_000, "não ficou na lista");
      if ((await clicarBotao(browser, "Esquecer")) !== "ok") throw new Error("botão «Esquecer» indisponível");
      await browser.waitUntil(async () => !(await textoDoEcra(browser)).includes("O que a IA aprendeu contigo"), { timeout: 5_000, interval: 200, timeoutMsg: "não esqueceu" });
    });
  } finally {
    await browser.execute(() => window.__hnTeste.ir("hoje"));
    await browser.pause(1500);
    for (const f of repor.reverse()) await f();
    await browser.execute(() => window.__hnTeste.ir("montar/plano"));
    await browser.pause(1000);
  }
}

/**
 * Muitos cortes (aulas): a partir de uns 66 as instruções ao ffmpeg não cabiam na linha de comando do Windows. Agora vai em
 * blocos. Pede-se a exportação directamente, com um projecto que não se grava.
 */
async function testarMuitosCortes(browser, passo, pastaExportar) {
  await passo("exportar um vídeo com 150 cortes", async () => {
    const saida = path.join(pastaExportar, "Muitos cortes.mp4");
    await browser.execute((saida) => {
      const invocar = window.__TAURI_INTERNALS__.invoke;
      window.__hnMuitos = null;
      (async () => {
        const p = await invocar("projecto_abrir", { caminho: localStorage.getItem("hn-estudio.corte.ultimo-projecto") });
        const b = p.brutos[0];
        const clips = Array.from({ length: 150 }, (_, i) => {
          const entrada_ms = (i * 730) % (b.media.duracao_ms - 200);
          return { id: `m${i}`, bruto_id: b.id, entrada_ms, saida_ms: entrada_ms + 100, posicao_ms: i * 100, velocidade: 1, cor: null };
        });
        const projecto = {
          ...p, id: `${p.id}-muitos`, imagem: { ...p.imagem, clips: [] }, corte: { ...p.corte, sugestoes: [] },
          linha_do_tempo: { ...p.linha_do_tempo, faixas: p.linha_do_tempo.faixas.filter((f) => f.tipo === "video").map((f) => ({ ...f, clips })) },
        };
        const espaco = await invocar("corte_exportar_espaco", { projecto });
        const exportar = async (projecto, saida) => {
          const inicio = performance.now();
          const r = await invocar("corte_exportar", { projecto, saida });
          return { r, ms: Math.round(performance.now() - inicio) };
        };
        const primeira = await exportar(projecto, saida);
        // Outra vez, sem mudar nada; e depois com outro bocado num plano do fim.
        const igual = await exportar(projecto, saida.replace(/\.mp4$/, " igual.mp4"));
        const outro = clips.map((c) => (c.id === "m140" ? { ...c, entrada_ms: c.entrada_ms + 60, saida_ms: c.saida_ms + 60 } : c));
        const faixas = projecto.linha_do_tempo.faixas.map((f) => ({ ...f, clips: outro }));
        const mudado = await exportar({ ...projecto, linha_do_tempo: { ...projecto.linha_do_tempo, faixas } }, saida.replace(/\.mp4$/, " mudado.mp4"));
        return { ...primeira, igual, mudado, espaco };
      })().then((x) => (window.__hnMuitos = x), (e) => (window.__hnMuitos = { falhou: String(e) }));
    }, saida);
    await browser.waitUntil(() => browser.execute(() => window.__hnMuitos !== null), { timeout: 240_000, interval: 1000, timeoutMsg: "a exportação não acabou" });
    const x = await browser.execute(() => window.__hnMuitos);
    if (x.falhou) throw new Error(x.falhou);
    console.log(`[aulas] 150 cortes em ${x.ms} ms com ${x.r.codificador}; livres ${Math.round((x.espaco.livre ?? 0) / 1e9)} GB, temporário ${Math.round(x.espaco.temporario / 1e6)} MB`);
    // O espaço a mais só se diz num vídeo comprido.
    if (!x.espaco.livre || !x.espaco.video || x.espaco.temporario) throw new Error(`não soube dizer o espaço em disco: ${JSON.stringify(x.espaco)}`);
    const partes = [x.r, x.igual.r, x.mudado.r].map((r) => `${r.refeitas} de ${r.partes}`);
    console.log(`[aulas] partes refeitas: ${partes.join(", ")}; outra vez em ${x.igual.ms} ms, com um plano mudado em ${x.mudado.ms} ms`);
    // Cinco segundos são 50 cortes, e um bloco leva 20: três blocos por cada cinco segundos, nove ao todo, e o som. Um plano mudado refaz o bloco dele e o som.
    if (partes.join() !== "10 de 10,0 de 10,2 de 10") throw new Error(`devia refazer só o que mudou: ${partes.join(", ")} (${x.r.feito_por})`);
    const dura = duracoesDoVideo(saida);
    if (dura && dura.some((s) => Math.abs(s - 15) > 0.1)) throw new Error(`o vídeo e o som deviam ter 15 s e têm ${dura.join(" e ")} s`);
  });
}

/** O caminho simples: antes de montar só há o objectivo, a música e um botão; ele ouve e monta, e o resto está recolhido. */
async function testarUmSoCaminho(browser, passo, foto) {
  const CHAVE = "hn-estudio.corte.projectos-das-pecas";
  const antes = await browser.execute((k) => [localStorage.getItem(k), localStorage.getItem("hn-estudio.corte.ultimo-projecto")], CHAVE);
  const coluna = () => browser.execute(() => ({
    cartoes: [...document.querySelectorAll("#montar-ia > section")].map((x) => x.getAttribute("aria-label") ?? x.textContent.slice(0, 40)),
    abertos: document.querySelectorAll(".montar-grupo[open]").length,
    grupos: [...document.querySelectorAll(".montar-grupo > summary")].map((x) => x.textContent),
  }));
  await passo("montar · um só caminho: um botão ouve e monta, e os passos soltos estão recolhidos", async () => {
    await browser.execute(() => (window.__hnAbrirGrupos = false));
    const r = await browser.executeAsync((k, caminho, feito) => {
      const invocar = window.__TAURI_INTERNALS__.invoke;
      (async () => {
        const p = await invocar("projecto_abrir", { caminho });
        const novo = caminho.replace(/[^\\/]+$/, "um-so.hnestudio");
        const projecto = {
          ...p, revisao: 0, id: "um-so", peca: { ...p.peca, id_hub: null, titulo: "Um só caminho" }, brutos: [p.brutos[0]],
          ia: { ...p.ia, planos: [], decisoes: [] }, corte: { transcricoes: [], sugestoes: [] }, legendas: { ...p.legendas, blocos: [], textos: [] },
          linha_do_tempo: { ...p.linha_do_tempo, editada_a_mao: false, faixas: p.linha_do_tempo.faixas.map((f) => ({ ...f, clips: [] })) },
        };
        await invocar("projecto_gravar", { caminho: novo, projecto });
        localStorage.setItem(k, JSON.stringify({ "um-so": novo }));
      })().then(() => feito({}), (x) => feito({ falhou: String(x) }));
    }, CHAVE, antes[1]);
    if (r.falhou) throw new Error(r.falhou);
    await browser.execute(() => window.__hnTeste.ir("montar/plano", { id: "um-so", tipo: "Reel", titulo: "Um só caminho", estado: "em_edicao", prazo: "", resumo: "", destinos: ["reels"], notas: [], faltaFilmar: [] }));
    await esperarTexto(browser, "Fazer o vídeo sem a IA", 20_000, "não aparece o botão de montar");
    await browser.pause(1000);
    const c = await coluna();
    if (c.cartoes.length !== 3 || c.abertos !== 0 || c.grupos.join() !== "Passo a passo e definições") throw new Error(`antes de montar havia mais do que um caminho: ${JSON.stringify(c)}`);
    await foto("96g-um-so-caminho");
    if ((await clicarBotao(browser, "Fazer o vídeo sem a IA")) !== "ok") throw new Error("botão «Fazer o vídeo sem a IA» indisponível");
    await esperarTexto(browser, "A IA está a montar", 10_000, "não diz que está a montar");
    await browser.waitUntil(async () => (await coluna()).cartoes.includes("As escolhas da IA") || Boolean(await browser.execute(() => document.querySelector(".montar-com-ia [role=alert]"))), {
      timeout: 300_000, interval: 1000, timeoutMsg: "não montou em 5 min",
    });
    const erro = await browser.execute(() => document.querySelector(".montar-com-ia [role=alert]")?.textContent ?? "");
    if (erro) throw new Error(`parou a meio: ${erro}`);
    await browser.waitUntil(() => browser.execute(() => document.querySelectorAll(".corte-pedaco").length > 0), { timeout: 15_000, interval: 300, timeoutMsg: "montou sem planos na linha do tempo" });
    const d = await coluna();
    if (d.abertos !== 0 || d.cartoes.some((x) => /Para que é|Estilo e música|Primeiro corte|O que a IA viu/.test(x))) throw new Error(`depois de montar ficou por recolher: ${JSON.stringify(d)}`);
    await foto("96h-um-so-caminho-montado");
  });
  await passo("montar · abre simples: o vídeo pronto e um painel; «Editar» abre tudo e «Fechar a edição» volta", async () => {
    const vista = () => browser.execute(() => ({
      simples: Boolean(document.querySelector(".um-clique")), separadores: document.querySelectorAll('main [role="tab"]').length,
      linha: document.querySelectorAll(".corte-pedaco").length, visor: Boolean(document.querySelector(".visor")),
      sobra: [document.documentElement, ...document.querySelectorAll(".montar-painel, .montar-meio")].filter((e) => e.scrollWidth > e.clientWidth + 1).length,
    }));
    if ((await clicarBotao(browser, "Fechar a edição")) !== "ok") throw new Error("botão «Fechar a edição» indisponível");
    await esperarTexto(browser, "O vídeo está pronto", 10_000, "a vista simples não diz que o vídeo está pronto");
    const s = await vista();
    if (!s.simples || s.separadores !== 0 || s.linha !== 0 || !s.visor || s.sobra) throw new Error(`a vista simples não está simples: ${JSON.stringify(s)}`);
    await foto("96i-simples-pronto");
    if ((await clicarBotao(browser, "Editar")) !== "ok") throw new Error("botão «Editar» indisponível");
    await browser.waitUntil(async () => (await vista()).separadores > 0, { timeout: 10_000, interval: 200, timeoutMsg: "«Editar» não abriu as ferramentas" });
    const e = await vista();
    if (e.simples || e.linha === 0) throw new Error(`«Editar» não abriu tudo: ${JSON.stringify(e)}`);
    // Uma peça que se abre começa simples, mesmo vindo de outra em edição.
    await browser.execute(() => window.__hnTeste.ir("montar", { id: "um-so-2", tipo: "Reel", titulo: "Outra", estado: "em_edicao", prazo: "", resumo: "", destinos: ["reels"], notas: [], faltaFilmar: [] }));
    await esperarTexto(browser, "Importa o que filmaste", 20_000, "uma peça nova não abre na vista simples");
    await foto("96j-simples-importar");
  });
  await browser.execute(() => (window.__hnAbrirGrupos = true));
  await browser.execute(() => window.__hnTeste.ir("destino")); // o Montar grava ao sair
  await browser.pause(1500);
  await browser.execute((k, a, b) => {
    localStorage.setItem(k, a ?? "{}");
    if (b) localStorage.setItem("hn-estudio.corte.ultimo-projecto", b);
  }, CHAVE, ...antes);
  await browser.execute(() => window.__hnTeste.ir("montar/plano", null)); // sem peça: volta ao projecto dos outros testes
  await browser.pause(1000);
}

/** Olhos: monta-se em lote a partir de Hoje. A primeira peça não tem vídeo; a segunda monta-se à mesma. */
async function testarLote(browser, passo, foto) {
  const CHAVE = "hn-estudio.corte.projectos-das-pecas";
  await browser.execute(() => window.__hnTeste.ir("destino")); // o Montar grava ao sair
  await browser.pause(1500);
  const antes = await browser.execute((k) => localStorage.getItem(k), CHAVE);
  await passo("olhos: montar em lote passa por cima da peça que falha e monta a seguinte", async () => {
    const r = await browser.executeAsync((k, feito) => {
      const invocar = window.__TAURI_INTERNALS__.invoke;
      const caminho = localStorage.getItem("hn-estudio.corte.ultimo-projecto");
      (async () => {
        const p = await invocar("projecto_abrir", { caminho });
        const limpo = {
          ...p, revisao: 0,
          ia: { ...p.ia, decisoes: [] },
          corte: { ...p.corte, sugestoes: [] },
          linha_do_tempo: { ...p.linha_do_tempo, editada_a_mao: false, faixas: p.linha_do_tempo.faixas.map((f) => ({ ...f, clips: [] })) },
        };
        const sitio = (n) => caminho.replace(/[^\\/]+$/, `${n}.hnestudio`);
        const b = p.brutos[0];
        const perdido = { ...b, comprimido: null, original: { ...b.original, caminho: "Z:/nao-existe.mp4" } };
        await invocar("projecto_gravar", { caminho: sitio("lote-1"), projecto: { ...limpo, id: "lote-1", peca: { ...p.peca, titulo: "Lote sem vídeo" }, brutos: [perdido], corte: { transcricoes: [], sugestoes: [] } } });
        await invocar("projecto_gravar", { caminho: sitio("lote-2"), projecto: { ...limpo, id: "lote-2", peca: { ...p.peca, titulo: "Lote bom" } } });
        localStorage.setItem(k, JSON.stringify({ "lote-1": sitio("lote-1"), "lote-2": sitio("lote-2") }));
        return { bom: sitio("lote-2") };
      })().then(feito, (x) => feito({ falhou: String(x) }));
    }, CHAVE);
    if (r.falhou) throw new Error(r.falhou);
    await browser.execute(() => window.__hnTeste.ir("hoje"));
    await esperarTexto(browser, "Deixar a montar", 10_000, "falta o cartão «Deixar a montar»");
    // Enquanto não se sabe se há IA, o botão espera.
    await browser.waitUntil(async () => (await clicarBotao(browser, "Montar 2 peças")) === "ok", { timeout: 15_000, interval: 500, timeoutMsg: "botão «Montar 2 peças» indisponível" });
    await esperarTexto(browser, "Pronta para veres", 90_000, "a peça boa não se montou");
    await esperarTexto(browser, "Não montou", 5_000, "a peça sem vídeo devia dizer que não montou");
    await foto("96c-montar-em-lote");
    const clips = await browser.executeAsync((caminho, feito) => {
      window.__TAURI_INTERNALS__.invoke("projecto_abrir", { caminho }).then((p) => feito(p.linha_do_tempo.faixas[0].clips.length), (x) => feito(String(x)));
    }, r.bom);
    if (!(clips > 0)) throw new Error(`a peça montada ficou sem planos: ${clips}`);
  });
  await browser.execute((k, v) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v)), CHAVE, antes);
  await browser.execute(() => window.__hnTeste.ir("montar/plano"));
  await browser.pause(1000);
}

const batidasNoEcra = (browser) => browser.execute(() => {
  const quantas = (s) => document.querySelectorAll(`.ritmo-pista i${s}`).length;
  return { todas: quantas(""), cortes: quantas(".corte"), pedacos: document.querySelectorAll(".corte-pedaco").length, resumo: document.querySelector(".ritmo-resumo")?.textContent ?? "" };
});

async function testarRitmo(browser, passo, foto, pastaExportar) {
  // Os testes seguintes contam com o projecto como estava: guarda-se e repõe-se no fim.
  const projecto = (gravar) => browser.executeAsync((gravar, feito) => {
    const invocar = window.__TAURI_INTERNALS__.invoke;
    const caminho = localStorage.getItem("hn-estudio.corte.ultimo-projecto");
    invocar("projecto_abrir", { caminho })
      .then((p) => (gravar ? invocar("projecto_gravar", { caminho, projecto: { ...gravar, revisao: p.revisao } }) : p))
      .then(feito, (e) => feito({ falhou: String(e) }));
  }, gravar);
  await browser.execute(() => window.__hnTeste.ir("hoje"));
  await browser.pause(1500); // o Montar grava ao sair
  const antes = await projecto(null);

  await passo("ritmo: escolher música e receita leva os cortes às batidas", async () => {
    if (antes.falhou) throw new Error(antes.falhou);
    // Sem cortes à mão, para o ritmo lhes poder mexer.
    const gravado = await projecto({ ...antes, linha_do_tempo: { ...antes.linha_do_tempo, editada_a_mao: false } });
    if (gravado.falhou) throw new Error(gravado.falhou);
    await browser.execute(() => window.__hnTeste.ir("montar/som"));
    await esperarTexto(browser, "Estilo e música", 15_000, "o Montar não abriu com o cartão do estilo e da música");
    await browser.execute(() => [...document.querySelectorAll("main section.cartao")].find((x) => x.getAttribute("aria-label") === "Estilo e música").querySelector("button").click());
    await esperarTexto(browser, "Escolhe o estilo e a música", 10_000, "a escolha não abriu");
    if ((await clicarBotao(browser, "Juntar do computador")) !== "ok") throw new Error("botão «Juntar do computador» indisponível");
    await esperarTexto(browser, "120 batidas por minuto, uma forte a cada 2,0 s", 60_000, "não contou as batidas certas");
    const usou = await browser.execute(() => {
      const linha = [...document.querySelectorAll(".ritmo-musica")].find((x) => x.textContent.includes("musica-com-batida"));
      const b = [...(linha?.querySelectorAll("button") ?? [])].find((x) => x.textContent === "Usar esta");
      b?.click();
      return Boolean(b);
    });
    if (!usou) throw new Error("não há «Usar esta» na música com batida");
    if ((await clicarBotao(browser, "Só o resultado")) !== "ok") throw new Error("não há a receita «Só o resultado»");
    await browser.pause(1500);
    await foto("97-estilo-e-musica");
    if ((await clicarBotao(browser, "Ficar com isto")) !== "ok") throw new Error("não há «Ficar com isto»");
    await browser.waitUntil(async () => (await batidasNoEcra(browser)).cortes > 0, {
      timeout: 20_000, interval: 300, timeoutMsg: `nenhum corte foi para a batida: ${JSON.stringify(await batidasNoEcra(browser))}`,
    });
    console.log(`[ritmo] ${JSON.stringify(await batidasNoEcra(browser))}`);
    await foto("98-cortes-nas-batidas");
  });

  await passo("ritmo: a música toca certa com o vídeo", async () => {
    await esperarTexto(browser, "Volume da música aproximado", 60_000, "a música não ficou pronta para o visor");
    const m = await musicaContraOVideo(browser);
    console.log(`[ritmo] desvio da música no visor: mediana ${m.meio} ms (${m.comSinal < 0 ? "atrás" : "à frente"}), pior ${m.pior} ms (${m.imagens} imagens, ${m.porSegundo} por segundo)`);
    if (m.paradas > 0) throw new Error(`o vídeo tocava e a música não, em ${m.paradas} de ${m.imagens} imagens`);
    if (m.paragens > 3) throw new Error(`a música parou e recomeçou ${m.paragens} vezes com o vídeo a tocar`);
    if (!(m.meio <= 60)) throw new Error(`a música anda a ${m.meio} ms do vídeo`);
  });

  await passo("ritmo: do mesmo projecto sai outro vídeo, com outro início", async () => {
    await browser.execute(() => window.__hnTeste.ir("entregar"));
    await esperarTexto(browser, "Aberturas e línguas", 15_000, "falta o cartão «Aberturas e línguas» no Entregar");
    const plano = await browser.execute(() => {
      const s = document.querySelector('select[aria-label="Juntar outra abertura"]');
      if (!s || s.options.length < 2) return null;
      s.value = s.options[s.options.length - 1].value;
      s.dispatchEvent(new Event("change", { bubbles: true }));
      return s.options[s.options.length - 1].text;
    });
    if (!plano) throw new Error("não há planos para servir de abertura");
    await esperarTexto(browser, "Saem 2 vídeos", 10_000, "a abertura não ficou");
    if ((await clicarBotao(browser, "Exportar esta versão")) !== "ok") throw new Error("não há «Exportar esta versão»");
    await browser.waitUntil(async () => /1 vídeo pronto|não saiu/.test(await browser.execute(() => document.querySelector("main").innerText)), { timeout: 90_000, interval: 400, timeoutMsg: "a versão não acabou de exportar" });
    await foto("99-aberturas-e-linguas");
    const mp4 = path.join(pastaExportar, "Teste automatico · abertura 2.mp4");
    if (!existsSync(mp4)) throw new Error(`não saiu «${mp4}»: ${await browser.execute(() => document.querySelector("main .corte-erro")?.textContent ?? "sem erro no ecrã")}`);
    console.log(`[ritmo] outra abertura: ${plano}`);
  });

  await browser.execute(() => window.__hnTeste.ir("hoje"));
  await browser.pause(1500);
  const reposto = await projecto(antes);
  if (reposto?.falhou) falhar("corte · ritmo: repor o projecto", reposto.falhou);
  await browser.execute(() => window.__hnTeste.ir("montar/plano"));
  await browser.pause(1000);
}


/** Carrega num separador do Montar (ou da coluna da IA) e espera que fique escolhido. */
async function separador(browser, nome) {
  const escolhido = () => browser.execute((n) => {
    const b = [...document.querySelectorAll('main [role="tab"]')].find((x) => x.textContent.trim() === n);
    if (b && b.getAttribute("aria-selected") !== "true") b.click();
    return b?.getAttribute("aria-selected") === "true";
  }, nome);
  await browser.waitUntil(escolhido, { timeout: 10_000, interval: 100, timeoutMsg: `o separador «${nome}» não abriu` });
}

/** Com o projecto aberto: cada separador, em Simples e Profissional, nos dois temas, com captura e sem nada a sair do ecrã. */
async function percorrerSeparadores(browser, erros) {
  for (const tema of ["claro", "escuro"]) {
    await browser.execute((t) => window.__hnTeste.tema(t), tema);
    for (const [i, s] of SEPARADORES.entries()) {
      for (const modo of ["Profissional", "Simples"]) {
        const nome = `${tema} · montar · ${s.nome} · ${modo}`;
        try {
          await separador(browser, s.nome);
          if ((await clicarBotao(browser, modo)) !== "ok") throw new Error(`não há botão «${modo}»`);
          await browser.pause(400);
          if (modo === "Simples" && !(await textoDoEcra(browser)).includes(s.tambem)) throw new Error(`falta «${s.tambem}»`);
          const sobra = await browser.execute(() =>
            [document.documentElement, ...document.querySelectorAll(".montar-separador, .montar-lista, .montar-meio, .montar-baixo")]
              .filter((e) => e.scrollWidth > e.clientWidth + 1)
              .map((e) => `${e.className || "página"} (${e.scrollWidth - e.clientWidth} px)`),
          );
          if (sobra.length) throw new Error(`sai do ecrã para o lado: ${sobra.join(", ")}`);
          await browser.saveScreenshot(path.join(CAPTURAS, `${tema}-2${i + 1}-montar-${s.id}-${modo.toLowerCase()}.png`));
          const novos = await erros();
          if (novos.length) throw new Error(`erros na consola: ${novos.join(" | ")}`);
          passar(nome);
        } catch (err) {
          falhar(nome, err.message);
          await browser.saveScreenshot(path.join(CAPTURAS, `FALHOU-${tema}-montar-${s.id}-${modo}.png`)).catch(() => undefined);
        }
      }
    }
  }
  await browser.execute(() => window.__hnTeste.tema("claro"));
  await separador(browser, "Plano");
}

/** Um botão da moldura (barra do módulo ou topo) ou um módulo do Início, pelo nome inteiro. */
async function clicarNaMoldura(browser, rotulo) {
  await browser.waitUntil(() => browser.execute((r) => {
    const b = [...document.querySelectorAll("nav.barra button, .topo button, button.inicio-modulo")]
      .find((x) => (x.getAttribute("title") ?? x.textContent ?? "").trim() === r);
    b?.click();
    return Boolean(b);
  }, rotulo), { timeout: 5000, interval: 200, timeoutMsg: `não há botão «${rotulo}» na moldura` });
}

/** A língua muda na hora e fica guardada; e a versão de ensaio não usa a pasta do editor de sempre. */
async function testarLinguaEPastas(browser) {
  {
    const nome = "língua: escolhe-se no topo, muda a moldura e volta";
    try {
      const vistos = [];
      for (const [lingua, trabalho] of [["en", "My work"], ["fr", "Mon travail"], ["it", "Il mio lavoro"], ["es", "Mi trabajo"], ["pt", "O meu trabalho"]]) {
        await (await browser.$(".topo-lingua")).selectByAttribute("value", lingua);
        await esperarTexto(browser, trabalho, 5000, `em ${lingua} não aparece «${trabalho}»`);
        vistos.push(await browser.execute(() => `${document.documentElement.lang}/${localStorage.getItem("hn-estudio.lingua-escolhida")}`));
      }
      if (vistos.join() !== "en/en,fr/fr,it/it,es/es,pt-PT/pt") throw new Error(`ficou ${vistos.join()}`);
      passar(nome);
    } catch (err) {
      falhar(nome, err.message);
    }
  }
  {
    const nome = "pasta dos projectos: a do ensaio só no ensaio";
    try {
      const ensaio = (process.env.HN_IDENTIFICADOR ?? "").endsWith(".ensaio");
      const { pasta, marca } = await browser.executeAsync((feito) => {
        window.__TAURI_INTERNALS__.invoke("projecto_caminho_por_omissao", { id: "x" })
          .then((c) => feito({ pasta: c.split(/[\\/]/).at(-3), marca: window.__hnEnsaio === true }), (e) => feito({ pasta: String(e) }));
      });
      if (pasta !== (ensaio ? "HN Estúdio (ensaio)" : "HN Estúdio") || marca !== ensaio) throw new Error(`pasta «${pasta}», marca ${marca}`);
      passar(nome);
    } catch (err) {
      falhar(nome, err.message);
    }
  }
}

async function irParaEntregar(browser) {
  await clicarNaMoldura(browser, "Entregar");
  await esperarTexto(browser, "Ver o vídeo final", 15_000, "o Entregar não abriu o projecto");
}

async function voltarAoCorte(browser) {
  if ((await clicarBotao(browser, "Voltar ao Montar")) !== "ok") throw new Error("botão «Voltar ao Montar» indisponível");
  await separador(browser, "Plano");
  await esperarTexto(browser, "Importar brutos", 15_000, "não voltou ao Montar");
}

/** Do Montar vai ao Entregar, exporta e espera pelo ficheiro. Fica no Entregar. */
async function exportarNoEntregar(browser, mp4) {
  const erroDaApp = () => browser.execute(() => document.querySelector("main .corte-erro")?.textContent ?? "");
  await irParaEntregar(browser);
  await browser.waitUntil(async () => (await clicarBotao(browser, "Exportar")) === "ok" || Boolean(await erroDaApp()), {
    timeout: 15_000, interval: 300, timeoutMsg: "botão «Exportar» indisponível",
  });
  await browser.waitUntil(async () => {
    if (await erroDaApp()) return true;
    const t = await textoDoEcra(browser);
    return existsSync(mp4) && t.includes("Feito:") && !t.includes("A exportar…");
  }, { timeout: 300_000, interval: 1000, timeoutMsg: "a exportação não acabou em 5 min" });
  if (await erroDaApp()) throw new Error(`a exportação deu erro: ${await erroDaApp()}`);
}

/** Número de legendas que o ecrã diz ter verificado; `null` enquanto não o diz. */
const quantasLegendas = async (browser) => {
  const n = (await textoDoEcra(browser)).match(/Verificado palavra a palavra: (\d+) legendas/)?.[1];
  return n === undefined ? null : Number(n);
};

/** Um bruto sem fala (só um tom): zero sugestões, zero legendas, e exporta-se inteiro. */
async function testarBrutoSemFala(browser, erros, pastaExportar) {
  const nome = "corte · bruto sem fala: zero sugestões, zero legendas, exporta";
  const peca = {
    id: "teste-sem-fala", tipo: "Reel", titulo: "Sem fala", estado: "em_edicao", prazo: "", resumo: "",
    destinos: ["reels"], notas: [], faltaFilmar: [],
  };
  const erroDaApp = () => browser.execute(() => document.querySelector("main .corte-erro")?.textContent ?? "");
  try {
    await browser.execute((p) => window.__hnTeste.ir("montar/plano", p), peca);
    await esperarTexto(browser, "Importar brutos", 15_000, "o Montar não abriu um projecto para a peça");
    if ((await clicarBotao(browser, "Importar brutos")) !== "ok") throw new Error("botão «Importar brutos» indisponível");
    await esperarTexto(browser, "1 importado", 60_000, "o bruto não foi importado");
    await (await browser.$('select[aria-label^="Curva de cor"]')).selectByAttribute("value", "rec709");
    await browser.pause(500);
    if ((await clicarBotao(browser, "Analisar")) !== "ok") throw new Error("botão «Analisar» indisponível");
    await separador(browser, "Texto");
    await browser.waitUntil(async () => (await quantasLegendas(browser)) !== null || Boolean(await erroDaApp()), {
      timeout: 300_000, interval: 1000, timeoutMsg: "a análise não chegou às legendas em 5 min",
    });
    if (await erroDaApp()) throw new Error(`a análise deu erro: ${await erroDaApp()}`);
    const legendas = await quantasLegendas(browser);
    const sugestoes = await browser.execute(() => document.querySelectorAll("main .corte-sugestao").length);
    if (legendas !== 0 || sugestoes !== 0) throw new Error(`esperava 0 legendas e 0 sugestões, há ${legendas} e ${sugestoes}`);
    const mp4 = path.join(pastaExportar, "Sem fala.mp4");
    await exportarNoEntregar(browser, mp4);
    await browser.saveScreenshot(path.join(CAPTURAS, "claro-96-sem-fala-exportado.png"));
    const m = medidas(mp4);
    if (!m || m.l !== 1080 || m.a !== 1920) throw new Error(`o MP4 saiu ${JSON.stringify(m)}`);
    const { ms } = medirSom(mp4);
    if (!(Math.abs(ms - 9000) < 150)) throw new Error(`o plano sem fala devia ficar inteiro (9000 ms), saiu com ${ms}`);
    const novos = await erros();
    if (novos.length) throw new Error(`erros na consola: ${novos.join(" | ")}`);
    passar(nome);
  } catch (err) {
    falhar(nome, err.message);
    await browser.saveScreenshot(path.join(CAPTURAS, "FALHOU-corte-sem-fala.png")).catch(() => undefined);
  } finally {
    await browser.execute(() => window.__hnTeste.ir("hoje", null));
  }
}

/** Quantos píxeis desta cor há numa faixa do vídeo (y e altura em px do 1080×1920), neste instante. */
function pixeisDaCor(mp4, segundos, y, altura, [r, g, b]) {
  const x = spawnSync(process.env.FFMPEG, ["-v", "error", "-ss", String(segundos), "-i", mp4, "-frames:v", "1",
    "-vf", `scale=in_color_matrix=bt709:out_range=pc,format=rgb24,crop=1080:${altura}:0:${y}`, "-f", "rawvideo", "-"], { maxBuffer: 1 << 26 });
  let n = 0;
  for (let i = 0; i + 2 < x.stdout.length; i += 3) {
    if (Math.abs(x.stdout[i] - r) < 14 && Math.abs(x.stdout[i + 1] - g) < 14 && Math.abs(x.stdout[i + 2] - b) < 14) n += 1;
  }
  return n;
}

/** Motion no projecto do bruto sem fala: título e fecho no visor e no vídeo exportado; o fecho acrescenta tempo. */
async function testarMotion(browser, erros, pastaExportar) {
  const nome = "motion · título e fecho no visor e na exportação";
  const peca = {
    id: "teste-sem-fala", tipo: "Reel", titulo: "Sem fala", estado: "em_edicao", prazo: "", resumo: "",
    destinos: ["reels"], notas: [], faltaFilmar: [],
  };
  const ligar = (rotulo) => browser.execute((t) => {
    [...document.querySelectorAll('main [role="switch"]')].find((x) => x.textContent.startsWith(t)).click();
  }, rotulo);
  try {
    await browser.execute((p) => window.__hnTeste.ir("montar/texto", p), peca);
    await browser.waitUntil(async () => (await visor(browser))?.copia === "pronta", { timeout: 60_000, interval: 300, timeoutMsg: "o visor não abriu no Motion" });
    const antes = (await visor(browser)).total;
    await ligar("Título de abertura");
    await (await browser.$('section[aria-label="Título de abertura"] input')).setValue("Teste *automático*");
    await ligar("Fecho com logo");
    await ligar("Marca pequena"); // sem marca no Hub sai o nome em letra
    await browser.waitUntil(() => browser.execute(() => document.querySelectorAll(".visor-motion").length === 3), {
      timeout: 20_000, interval: 300, timeoutMsg: "o título, o fecho e a marca pequena não chegaram ao visor",
    });
    const { total } = await visor(browser);
    if (Math.abs(total - antes - 2000) > 1) throw new Error(`o fecho devia acrescentar 2000 ms: ${antes} → ${total}`);
    await browser.execute(() => [...document.querySelectorAll('section[aria-label="Título de abertura"] button')].find((b) => b.textContent === "Ver").click());
    await browser.waitUntil(() => browser.execute(() => {
      const v = [...document.querySelectorAll('.visor-motion[data-visivel="true"]')];
      return v.length === 2 && v.every((x) => x.naturalWidth === 1080 && x.style.opacity === "1");
    }), { timeout: 10_000, interval: 200, timeoutMsg: "«Ver» não mostrou o título com a marca pequena" });
    await browser.pause(300);
    await browser.saveScreenshot(path.join(CAPTURAS, "claro-97-motion.png"));

    const mp4 = path.join(pastaExportar, "Sem fala.mp4");
    rmSync(mp4, { force: true });
    await exportarNoEntregar(browser, mp4);
    const { ms } = medirSom(mp4);
    if (!(Math.abs(ms - total) < 150)) throw new Error(`o vídeo tem ${ms} ms e o visor ${total}`);
    const rosa = [0xe6, 0x0f, 0x7d];
    const [comTitulo, semTitulo, fecho] = [pixeisDaCor(mp4, 1, 300, 400, rosa), pixeisDaCor(mp4, 5, 300, 400, rosa), pixeisDaCor(mp4, total / 1000 - 0.3, 0, 400, [255, 255, 255])];
    console.log(`[motion] rosa a 1 s: ${comTitulo}, a 5 s: ${semTitulo}; branco no fecho: ${fecho}; ${ms} ms`);
    if (comTitulo < 10_000 || semTitulo > 1000) throw new Error(`o título não está no vídeo como devia: ${comTitulo} e ${semTitulo} píxeis rosa`);
    if (fecho < 1080 * 400 * 0.98) throw new Error(`o fecho não está no fim do vídeo: ${fecho} píxeis brancos`);
    const novos = await erros();
    if (novos.length) throw new Error(`erros na consola: ${novos.join(" | ")}`);
    passar(nome);
  } catch (err) {
    falhar(nome, err.message);
    await browser.saveScreenshot(path.join(CAPTURAS, "FALHOU-motion.png")).catch(() => undefined);
  } finally {
    await browser.execute(() => window.__hnTeste.ir("hoje", null));
  }
}

/** O que o visor está a mostrar (atributos do palco e o vídeo que se vê). */
const visor = (browser) =>
  browser.execute(() => {
    const p = document.querySelector(".visor-palco");
    if (!p) return null;
    const v = p.querySelector("video.activo");
    const d = p.dataset;
    return {
      t: Number(d.t), total: Number(d.total), pedaco: Number(d.pedaco), pedacos: Number(d.pedacos),
      aTocar: d.aTocar === "true", copia: d.copia, video: v?.currentTime ?? null, largura: v?.videoWidth ?? null,
      texto: p.innerText,
    };
  });

/**
 * Toca do princípio ao fim e compara a música com o vídeo que se vê, os dois lidos no mesmo instante. Não depende de quantas
 * imagens por segundo a máquina consegue: sem placa gráfica o visor pode andar a 3, e a música tem de estar certa à mesma.
 */
async function musicaContraOVideo(browser) {
  await (await browser.$(".visor-regua")).click();
  await browser.keys("Home");
  await browser.pause(500);
  await browser.execute(() => {
    const p = document.querySelector(".visor-palco");
    const log = (window.__hnMusica = []);
    // As paragens contam-se pelos acontecimentos: entre duas imagens, num visor lento, não se viam. Num corte pode haver uma, de um instante.
    window.__hnParagens = 0;
    p.querySelector("audio.visor-musica")?.addEventListener("pause", () => p.dataset.aTocar === "true" && window.__hnParagens++);
    const ver = () => {
      const [a, v] = [p.querySelector("audio.visor-musica"), p.querySelector("video.activo")];
      if (a && v && p.dataset.aTocar === "true" && !v.paused && !v.seeking) {
        log.push({ pedaco: Number(p.dataset.pedaco), video: v.currentTime * 1000, musica: a.currentTime * 1000, volume: a.volume, parada: a.paused, agora: performance.now() });
      }
      if (log.length < 5000 && window.__hnMusica === log) requestAnimationFrame(ver);
    };
    ver();
  });
  await browser.keys(" ");
  await browser.waitUntil(() => browser.execute(() => {
    const d = document.querySelector(".visor-palco").dataset;
    return window.__hnMusica.length > 0 && d.aTocar === "false" && d.t === d.total;
  }), { timeout: 60_000, interval: 300, timeoutMsg: "o visor não tocou até ao fim" });
  const { log, clips, paragens } = await browser.executeAsync((feito) => {
    window.__TAURI_INTERNALS__.invoke("projecto_abrir", { caminho: localStorage.getItem("hn-estudio.corte.ultimo-projecto") })
      .then((p) => feito({ log: window.__hnMusica.splice(0), paragens: window.__hnParagens, clips: p.linha_do_tempo.faixas.find((f) => f.tipo === "video").clips }), (e) => feito({ log: [], clips: [], falhou: String(e) }));
  });
  // Onde vai o vídeo, na linha do tempo. O primeiro segundo é o arranque; na passagem de um plano ao outro o número ainda é o do anterior.
  const v = log.flatMap((x) => {
    const c = clips[x.pedaco];
    if (!c || x.video < c.entrada_ms - 45 || x.video > c.saida_ms + 45) return [];
    const t = c.posicao_ms + (x.video - c.entrada_ms) / c.velocidade;
    return t > 1000 ? [{ ...x, t, anda: x.musica - t, desvio: Math.abs(x.musica - t) }] : [];
  });
  if (v.length < 5 || v.at(-1).t - v[0].t < 3000) throw new Error(`não se viu o vídeo a tocar com a música: ${v.length} imagens de ${log.length}, ${clips.length} planos`);
  const desvios = v.map((x) => x.desvio).sort((x, y) => x - y);
  const andam = v.map((x) => x.anda).sort((x, y) => x - y);
  return {
    imagens: v.length, porSegundo: Math.round((1000 * (v.length - 1)) / (v.at(-1).agora - v[0].agora)), paradas: v.filter((x) => x.parada).length, paragens, comSinal: Math.round(andam[andam.length >> 1]),
    meio: Math.round(desvios[desvios.length >> 1]), pior: Math.round(desvios.at(-1)), longe: desvios.filter((d) => d > 350).length, volume: Math.max(...v.map((x) => x.volume)),
  };
}

/** Toca com o espaço até ao fim e devolve o que se viu a cada imagem: [pedaço, ms no bruto, ms de relógio, vídeo]. */
async function tocarAteAoFim(browser) {
  await browser.execute(() => {
    const palco = document.querySelector(".visor-palco");
    const log = (window.__hnVisor = []);
    const ver = () => {
      const v = palco.querySelector("video.activo");
      if (v && !v.paused && !v.seeking) log.push([Number(palco.dataset.pedaco), v.currentTime * 1000, performance.now(), v.src]);
      if (log.length < 5000 && window.__hnVisor === log) requestAnimationFrame(ver);
    };
    ver();
  });
  await browser.keys(" "); // o espaço toca
  await browser.waitUntil(async () => (await visor(browser)).aTocar, { timeout: 5000, interval: 100, timeoutMsg: "o espaço não pôs a tocar" });
  await browser.waitUntil(async () => !(await visor(browser)).aTocar, { timeout: 40_000, interval: 300, timeoutMsg: "o visor não chegou ao fim" });
  const fim = await visor(browser);
  if (fim.t !== fim.total) throw new Error(`parou em ${fim.t} de ${fim.total} ms`);
  return { fim, log: await browser.execute(() => window.__hnVisor) };
}

/** Regista os acontecimentos dos dois vídeos do visor, para se perceber porque prendeu. */
const vigiarVideos = (browser) =>
  browser.execute(() => {
    const diario = (window.__hnDiario = []);
    const inicio = performance.now();
    const nomes = "loadstart loadedmetadata loadeddata canplay playing pause waiting stalled suspend abort emptied seeking seeked ended error".split(" ");
    for (const nome of nomes) {
      document.addEventListener(nome, (e) => {
        if (window.__hnDiario !== diario || e.target.tagName !== "VIDEO") return;
        const k = [...document.querySelectorAll(".visor-quadro video")].indexOf(e.target);
        diario.push(`${Math.round(performance.now() - inicio)}:v${k}:${nome}@${e.target.currentTime.toFixed(2)}`);
      }, true);
    }
  });

/** O estado dos dois vídeos, e se o ficheiro do que está à vista ainda se consegue ler. */
const porquePrendeu = (browser) =>
  browser.execute(async () => {
    const videos = [...document.querySelectorAll(".visor-quadro video")].map((v) => ({
      activo: v.className, ficheiro: v.src.slice(-14), pronto: v.readyState, rede: v.networkState, aProcurar: v.seeking,
      t: v.currentTime, parado: v.paused, erro: v.error?.message, tem: v.buffered.length ? v.buffered.end(v.buffered.length - 1) : 0,
    }));
    const src = document.querySelector(".visor-quadro video.activo")?.src;
    const antes = performance.now();
    const leitura = !src ? "sem src" : await Promise.race([
      fetch(src, { headers: { range: "bytes=0-99" } }).then((r) => `${r.status} em ${Math.round(performance.now() - antes)} ms`, String),
      new Promise((r) => setTimeout(() => r("sem resposta em 5 s"), 5000)),
    ]);
    const erro = document.querySelector(".visor .corte-erro")?.textContent;
    return JSON.stringify({ palco: { ...document.querySelector(".visor-palco")?.dataset }, videos, leitura, erro, diario: (window.__hnDiario ?? []).slice(-70) });
  });

/** Dois brutos e vários cortes: o visor passa de um para o outro e só mostra o que está na linha do tempo gravada. */
async function testarDoisBrutos(browser, erros) {
  const nome = "corte · visor: dois brutos e vários cortes";
  const peca = {
    id: "teste-dois-brutos", tipo: "Reel", titulo: "Dois brutos", estado: "em_edicao", prazo: "", resumo: "",
    destinos: ["reels"], notas: [], faltaFilmar: [],
  };
  try {
    await vigiarVideos(browser);
    await browser.execute((p) => window.__hnTeste.ir("montar/plano", p), peca);
    await esperarTexto(browser, "Importar brutos", 15_000, "o Montar não abriu um projecto para a peça");
    for (const quantos of ["1 importado", "2 importados"]) {
      if ((await clicarBotao(browser, "Importar brutos")) !== "ok") throw new Error("botão «Importar brutos» indisponível");
      await esperarTexto(browser, quantos, 60_000, `não chegou a «${quantos}»`);
    }
    if ((await clicarBotao(browser, "Analisar")) !== "ok") throw new Error("botão «Analisar» indisponível");
    await browser.waitUntil(async () => /Aceitar as \d+ pausas/.test(await textoDoEcra(browser)), {
      timeout: 300_000, interval: 1000, timeoutMsg: "a análise dos dois brutos não deu pausas para aceitar",
    });
    if ((await clicarBotao(browser, "Aceitar as")) !== "ok") throw new Error("não consegui aceitar as pausas");
    // Os pedaços a comparar são os que ficaram gravados no disco, não os que o ecrã diz.
    let clips = [];
    await browser.waitUntil(async () => {
      clips = await browser.execute(async (id) => {
        const caminho = JSON.parse(localStorage.getItem("hn-estudio.corte.projectos-das-pecas") ?? "{}")[id];
        const p = await window.__TAURI_INTERNALS__.invoke("projecto_abrir", { caminho });
        return p.linha_do_tempo.faixas.find((f) => f.tipo === "video").clips;
      }, peca.id);
      const v = await visor(browser);
      return clips.length >= 4 && v.pedacos === clips.length && v.copia === "pronta";
    }, { timeout: 60_000, interval: 500, timeoutMsg: "a linha do tempo com os dois brutos não ficou pronta (4 pedaços ou mais)" });
    const brutos = [...new Set(clips.map((c) => c.bruto_id))];
    if (brutos.length !== 2) throw new Error(`a linha do tempo tem ${brutos.length} bruto(s), esperava 2`);

    await (await browser.$(".visor-regua")).click();
    await browser.keys("Home");
    await browser.pause(800);
    const { fim, log } = await tocarAteAoFim(browser);
    // Cada imagem tem de vir do bruto certo e de dentro do seu pedaço (com uma imagem de tolerância).
    const videoDe = {};
    for (const [i, ms, , src] of log) {
      const c = clips[i];
      videoDe[c.bruto_id] ??= src;
      if (videoDe[c.bruto_id] !== src) throw new Error(`o pedaço ${i} mostrou o vídeo de outro bruto`);
      if (ms < c.entrada_ms - 45 || ms > c.saida_ms + 45) {
        throw new Error(`o pedaço ${i} (${c.entrada_ms}–${c.saida_ms} ms) mostrou ${Math.round(ms)} ms`);
      }
    }
    if (new Set(Object.values(videoDe)).size !== 2) throw new Error("os dois brutos mostraram o mesmo vídeo");
    const vistos = new Set(log.map((l) => l[0]));
    if (vistos.size !== fim.pedacos) throw new Error(`viram-se ${vistos.size} de ${fim.pedacos} pedaços`);
    const passagens = log.slice(1).flatMap((l, k) => (l[0] !== log[k][0] ? [Math.round(l[2] - log[k][2])] : []));
    console.log(`[visor] dois brutos: ${fim.pedacos} pedaços, ${log.length} imagens, passagens em ${passagens.join(", ")} ms`);
    if (Math.max(...passagens) > 500) throw new Error(`uma passagem demorou ${Math.max(...passagens)} ms`);
    await browser.saveScreenshot(path.join(CAPTURAS, "claro-95-visor-dois-brutos.png"));
    const novos = await erros();
    if (novos.length) throw new Error(`erros na consola: ${novos.join(" | ")}`);
    passar(nome);
    await testarTirarEVoltar(browser, erros);
  } catch (err) {
    falhar(nome, err.message);
    console.log(`[visor] dois brutos, porque falhou: ${await porquePrendeu(browser).catch(String)}`);
    await browser.saveScreenshot(path.join(CAPTURAS, "FALHOU-visor-dois-brutos.png")).catch(() => undefined);
  } finally {
    await browser.execute(() => window.__hnTeste.ir("hoje", null));
  }
}

/** Tirar todos os brutos e voltar a importar um: o visor desaparece, volta e toca (já ficou preto em 0:00). */
async function testarTirarEVoltar(browser, erros) {
  const nome = "corte · visor: tirar os brutos e voltar a importar";
  try {
    for (const falta of [1, 0]) {
      await browser.execute(() => document.querySelector('main button[aria-label^="Tirar "][aria-label$=" do projecto"]').click());
      await browser.waitUntil(
        () => browser.execute((n) => document.querySelectorAll('main button[aria-label^="Tirar "][aria-label$=" do projecto"]').length === n, falta),
        { timeout: 10_000, interval: 200, timeoutMsg: `não ficaram ${falta} brutos` },
      );
    }
    await browser.waitUntil(() => browser.execute(() => !document.querySelector(".visor-palco")), {
      timeout: 5000, interval: 200, timeoutMsg: "o visor ficou à vista sem brutos",
    });
    if ((await clicarBotao(browser, "Importar brutos")) !== "ok") throw new Error("botão «Importar brutos» indisponível");
    await esperarTexto(browser, "1 importado", 60_000, "o bruto não voltou a entrar");
    await browser.waitUntil(async () => (await visor(browser))?.copia === "pronta", { timeout: 60_000, interval: 300, timeoutMsg: "a cópia não ficou pronta" });
    if ((await visor(browser)).aTocar) throw new Error("começou a tocar sozinho");
    await (await browser.$(".visor-tocar")).click();
    await browser.waitUntil(async () => (await visor(browser)).t > 1200, { timeout: 15_000, interval: 200, timeoutMsg: "o visor não avançou" });
    await (await browser.$(".visor-tocar")).click();
    const novos = await erros();
    if (novos.length) throw new Error(`erros na consola: ${novos.join(" | ")}`);
    passar(nome);
  } catch (err) {
    falhar(nome, err.message);
    console.log(`[visor] tirar e voltar, porque falhou: ${await porquePrendeu(browser).catch(String)}`);
    await browser.saveScreenshot(path.join(CAPTURAS, "FALHOU-visor-tirar-e-voltar.png")).catch(() => undefined);
  }
}

/** A Capa de uma peça da fila grava-se no projecto que o Montar abriu para ela. */
async function testarCapaDaPeca(browser, erros, video) {
  const peca = {
    id: "teste-capa", tipo: "Reel", titulo: "Peca inventada", estado: "em_edicao", prazo: "", resumo: "",
    destinos: ["reels"], notas: [], faltaFilmar: [],
  };
  try {
    await browser.execute((p) => window.__hnTeste.ir("montar/plano", p), peca);
    await esperarTexto(browser, "Importar brutos", 15_000, "o Montar não abriu um projecto para a peça");
    await browser.waitUntil(async () => (await textoDoEcra(browser)).includes("Guardado"), {
      timeout: 15_000, interval: 300, timeoutMsg: "o projecto da peça não se gravou",
    });
    await browser.execute((p) => window.__hnTeste.ir("montar/capa", p), peca);
    await esperarTexto(browser, "Fica no projecto «Peca inventada»", 10_000, "a Capa não encontrou o projecto da peça");
    await browser.execute(() => {
      document.querySelector('input[type="file"][accept="video/*"]').hidden = false;
    });
    await (await browser.$('input[type="file"][accept="video/*"]')).setValue(video);
    await browser.waitUntil(async () => (await clicarBotao(browser, "Usar como capa")) === "ok", {
      timeout: 20_000, interval: 500, timeoutMsg: "«Usar como capa» não ficou disponível",
    });
    await esperarTexto(browser, "Ligada ao projecto da peça", 20_000, "a capa não ficou ligada ao projecto");
    await browser.saveScreenshot(path.join(CAPTURAS, "claro-94-capa-da-peca.png"));
    const novos = await erros();
    if (novos.length) throw new Error(`erros na consola: ${novos.join(" | ")}`);
    passar("capa da peça no projecto");
  } catch (err) {
    falhar("capa da peça no projecto", err.message);
    await browser.saveScreenshot(path.join(CAPTURAS, "FALHOU-capa-da-peca.png")).catch(() => undefined);
  } finally {
    await browser.execute(() => window.__hnTeste.ir("hoje", null));
  }
}

/** Uma aula por duas câmaras: a das mãos começou 5,2 s depois, com outra cor e o mesmo som mais baixo e com ruído por cima. */
function gerarAula() {
  const som = "anoisesrc=color=pink:seed=7:duration=76:r=48000,volume='0.05+0.95*abs(sin(t*3.1)*sin(t*1.7+1)*sin(t*0.37+0.4))':eval=frame";
  const uma = (nome, cor, de, dura, mais) => {
    const f = path.join(aqui, nome);
    const r = spawnSync(process.env.FFMPEG, ["-y", "-loglevel", "error", "-f", "lavfi", "-i", `color=c=${cor}:size=320x180:rate=30:duration=${dura}`,
      "-f", "lavfi", "-i", `${som},atrim=start=${de},asetpts=PTS-STARTPTS${mais}`, "-c:v", "libvpx-vp9", "-b:v", "200k", "-deadline", "realtime", "-cpu-used", "8", "-c:a", "libopus", "-t", String(dura), f], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`a aula de teste não se fez: ${r.stderr || r.error}`);
    return f;
  };
  return [uma("aula-cara.webm", "red", 0, 72, ""), uma("aula-maos.webm", "blue", 5.2, 66, ",volume=0.3,aeval=val(0)+0.004*(random(1)-0.5):c=same")];
}

/** Várias câmaras: o editor junta-as pelo som, troca-se com a tecla 2, e o som continua a ser o da primeira. */
async function testarCamaras(browser, erros) {
  const nome = "várias câmaras: junta pelo som, troca com a tecla 2 e o som não muda";
  try {
    const ficheiros = gerarAula();
    const projecto = await browser.execute(async (ficheiros) => {
      const invocar = window.__TAURI_INTERNALS__.invoke;
      const p = await invocar("projecto_abrir", { caminho: localStorage.getItem("hn-estudio.corte.ultimo-projecto") });
      const lidos = await invocar("brutos_importar", { caminhos: ficheiros, pecaIdHub: null });
      return { p, lidos };
    }, ficheiros);
    const brutos = projecto.lidos.map((x) => x.bruto ?? { falhou: x.erro });
    if (brutos.some((b) => b.falhou)) throw new Error(`não importou: ${JSON.stringify(brutos)}`);
    const [cara] = brutos;
    const clip = (id, entrada_ms, posicao_ms) => ({ id, bruto_id: cara.id, entrada_ms, saida_ms: entrada_ms + 2000, posicao_ms, velocidade: 1, cor: null });
    const p = projecto.p;
    const caminho = path.join(aqui, "aula-teste.hnestudio");
    writeFileSync(caminho, JSON.stringify({
      formato: p.formato, versao: p.versao, id: "teste-camaras", criado_em: p.criado_em, gravado_em: p.gravado_em, revisao: 0,
      peca: { ...p.peca, id_hub: null, titulo: "Aula de teste" }, destino: p.destino, brutos,
      corte: { ...p.corte, transcricoes: [], sugestoes: [] },
      linha_do_tempo: { ...p.linha_do_tempo, editada_a_mao: true, faixas: p.linha_do_tempo.faixas.filter((f) => f.tipo === "video").slice(0, 1).map((f) => ({ ...f, clips: [clip("a1", 10_000, 0), clip("a2", 12_000, 2000), clip("a3", 30_000, 4000)] })) },
    }));
    const ler = () => JSON.parse(readFileSync(caminho, "utf8"));
    await browser.execute((c) => {
      localStorage.setItem("hn-estudio.corte.ultimo-projecto", c);
      window.__hnTeste.ir("montar/plano", null);
    }, caminho);
    await esperarTexto(browser, "São da mesma aula?", 60_000, "não perguntou se são da mesma aula");
    await browser.saveScreenshot(path.join(CAPTURAS, "claro-96-mesma-aula.png"));
    if ((await clicarBotao(browser, "Sim, são da mesma aula")) !== "ok") throw new Error("não deixou confirmar");
    await browser.waitUntil(() => ler().gravacoes?.[0]?.confirmada, { timeout: 15_000, interval: 300, timeoutMsg: "não ficou confirmada no ficheiro" });
    const maos = ler().gravacoes[0].camaras.flatMap((c) => c.ficheiros).find((f) => f.bruto_id !== cara.id);
    if (Math.abs(maos.inicio_ms - 5200) > 20) throw new Error(`as mãos começam aos 5200 ms e o editor diz ${maos.inicio_ms}`);
    await browser.waitUntil(async () => (await visor(browser))?.copia === "pronta", { timeout: 60_000, interval: 300, timeoutMsg: "as cópias das câmaras não ficaram prontas" });

    await (await browser.$(".visor-regua")).click();
    await browser.keys("Home");
    await browser.pause(500);
    await browser.keys("2");
    const planos = () => ler().linha_do_tempo.faixas.find((f) => f.tipo === "video").clips;
    await browser.waitUntil(() => Boolean(planos()[0].camara), { timeout: 10_000, interval: 200, timeoutMsg: "a tecla 2 não trocou de câmara" });
    if (planos().some((c) => c.bruto_id !== cara.id)) throw new Error("trocar de câmara mudou o som");
    await browser.pause(800);
    // O que os dois <audio> tocam, contra o instante que o visor mostra.
    await browser.execute(() => {
      const palco = document.querySelector(".visor-palco");
      const log = (window.__hnSomDaAula = []);
      const ver = () => {
        const v = palco.querySelector("video.activo");
        const sons = [...document.querySelectorAll("audio.visor-som-da-aula")].filter((a) => !a.paused);
        if (v && !v.paused && !v.seeking) log.push([Number(palco.dataset.pedaco), v.currentTime * 1000, sons.map((a) => a.currentTime * 1000), v.volume]);
        if (log.length < 5000 && window.__hnSomDaAula === log) requestAnimationFrame(ver);
      };
      ver();
    });
    const { log } = await tocarAteAoFim(browser);
    const src = (k) => new Set(log.filter((l) => l[0] === k).map((l) => l[3]));
    const [s0, s1, s2] = [src(0), src(1), src(2)];
    if (s0.size !== 1 || s1.size !== 1 || [...s0][0] === [...s1][0] || [...s1][0] !== [...s2][0]) throw new Error("a imagem não trocou de câmara onde devia");
    const som = await browser.execute(() => window.__hnSomDaAula.splice(0));
    if (som.some((x) => x[3] > 0)) throw new Error("ouve-se também o som da câmara");
    // Do ficheiro das mãos para o do som: mais 5200 ms. Os 300 ms a seguir a um salto são para o som arrancar.
    const desvios = som.flatMap(([k, ms, sons], i) => {
      const noSom = ms + (k === 0 ? maos.inicio_ms : 0);
      const inicio = [10_000, 12_000, 30_000][k];
      if (i < 5 || (k !== 1 && noSom - inicio < 300)) return [];
      return [sons.length === 1 ? Math.abs(sons[0] - noSom) : 9999];
    }).sort((a, b) => a - b);
    const [meio, pior] = [desvios[desvios.length >> 1], desvios.at(-1)];
    console.log(`[camaras] desvio do som no visor: mediana ${Math.round(meio)} ms, pior ${Math.round(pior)} ms (${desvios.length} imagens); acerto ${maos.inicio_ms.toFixed(1)} ms`);
    if (!desvios.length || meio > 60) throw new Error(`o som anda ${Math.round(meio)} ms fora da imagem`);
    await browser.saveScreenshot(path.join(CAPTURAS, "claro-97-camaras.png"));
    // A tocar, trocar de câmara não pode fazer o som saltar nem parar.
    await browser.keys("Home");
    await browser.pause(600);
    await browser.execute(() => {
      const log = (window.__hnSomSeguido = []);
      const ver = () => {
        const sons = [...document.querySelectorAll("audio.visor-som-da-aula")].filter((a) => !a.paused);
        if (document.querySelector(".visor-palco")?.dataset.aTocar === "true") log.push([performance.now(), sons.map((a) => a.currentTime * 1000)]);
        if (log.length < 5000 && window.__hnSomSeguido === log) requestAnimationFrame(ver);
      };
      ver();
    });
    const antesDaTroca = planos().length;
    // A tecla carrega-se dentro da página, ainda no primeiro plano: numa máquina lenta o vídeo já ia no fim.
    await browser.execute(() => {
      const p = document.querySelector(".visor-palco");
      const ver = () => {
        if (p.dataset.aTocar === "true" && Number(p.dataset.t) > 800) window.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true }));
        else requestAnimationFrame(ver);
      };
      ver();
    });
    await browser.keys(" ");
    await browser.waitUntil(() => planos().length > antesDaTroca, { timeout: 10_000, interval: 200, timeoutMsg: "a tocar, a tecla 1 não trocou de câmara" });
    await browser.waitUntil(async () => !(await visor(browser)).aTocar, { timeout: 40_000, interval: 300, timeoutMsg: "depois da troca o visor não chegou ao fim" });
    const seguido = (await browser.execute(() => window.__hnSomSeguido.splice(0))).filter((x) => x[1].length === 1);
    // O único salto certo é o do corte, dos 14 para os 30 s da aula. O primeiro meio segundo é o arranque.
    const saltos = seguido.flatMap(([t, [ms]], i) => {
      const [t0, [ms0]] = seguido[Math.max(0, i - 1)];
      const d = ms - ms0 - (t - t0);
      return t - seguido[0][0] > 500 && Math.abs(d) > 80 && !(ms0 > 13_800 && ms >= 29_900) ? [`${Math.round(ms0)}→${Math.round(ms)} em ${Math.round(t - t0)} ms`] : [];
    });
    console.log(`[camaras] troca a tocar: ${seguido.length} imagens, saltos do som: ${saltos.join(", ") || "nenhum"}`);
    if (seguido.length < 60 || saltos.length > 0) throw new Error(`ao trocar de câmara a tocar, o som saltou: ${saltos.join(", ") || "não se ouviu"}`);
    const novos = await erros();
    if (novos.length) throw new Error(`erros na consola: ${novos.join(" | ")}`);
    passar(nome);
  } catch (err) {
    falhar(nome, err.message);
    await browser.saveScreenshot(path.join(CAPTURAS, "FALHOU-camaras.png")).catch(() => undefined);
  } finally {
    await browser.execute(() => window.__hnTeste.ir("hoje", null));
  }
}

async function main() {
  mkdirSync(CAPTURAS, { recursive: true });
  if (!existsSync(APP)) throw new Error(`não encontrei a app em ${APP}`);

  // Ganchos da F1 (docs/testes-automaticos.md): importar e exportar sem as janelas do Windows.
  // O gancho aponta sempre para o mesmo ficheiro; antes de cada importação copia-se para lá o bruto que se quer.
  const temFfmpeg = Boolean(process.env.FFMPEG && existsSync(process.env.FFMPEG));
  const brutoDoCorte = temFfmpeg ? path.join(aqui, "bruto-teste.webm") : null;
  const frases = temFfmpeg ? gerarFrases() : [];
  const comFala = temFfmpeg ? gerarBrutoComFala("bruto-fala.webm", frases.slice(0, 3)) : null;
  const outroBruto = temFfmpeg ? gerarBrutoComFala("bruto-teste-2.webm", frases.slice(3)) : null;
  const semFala = temFfmpeg ? gerarBrutoSemFala() : null;
  const pastaExportar = path.join(aqui, "exportado");
  mkdirSync(pastaExportar, { recursive: true });
  process.env.HN_TESTE_EXPORTAR = pastaExportar;
  if (brutoDoCorte) {
    copyFileSync(comFala, brutoDoCorte);
    process.env.HN_TESTE_IMPORTAR = `${brutoDoCorte}|${outroBruto}`; // cada clique em «Importar» leva o seguinte
    process.env.HN_TESTE_PASTA = path.join(aqui, "outro-disco"); // onde se procuram os vídeos que mudaram de sítio
  }
  process.env.HN_TESTE_FOTO = gerarFotografia(path.join(aqui, "fotografia-teste.png"));
  const musica = gerarMusica();
  if (musica) process.env.HN_TESTE_MUSICA = `${musica}|${gerarMusicaComBatida()}`; // a 2.ª é a de «Juntar do computador»

  if (temFfmpeg) {
    envato = await envatoAFingir(path.join(aqui, "envato"));
    process.env.HN_TESTE_ENVATO = envato.endereco; // só aceita este computador: nunca chega à Envato verdadeira
  }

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
    // Os testes antigos usam os passos soltos, que agora estão recolhidos: abrem-se à medida que aparecem.
    // «um só caminho» desliga isto, para ver a coluna como o Davi a vê.
    await browser.execute(() => {
      window.__hnAbrirGrupos = true;
      const abrir = () => window.__hnAbrirGrupos && document.querySelectorAll(".montar-grupo:not([open])").forEach((g) => (g.open = true));
      new MutationObserver(abrir).observe(document.body, { childList: true, subtree: true });
      abrir();
    });
    passar("arranque");

    const erros = async () => browser.execute(() => (window.__hnErros ?? []).splice(0));
    const antes = await erros();
    if (antes.length) falhar("arranque sem erros", antes.join(" | "));

    // Sem escolha guardada arranca em claro, seja qual for o tema do Windows; o botão do topo muda e guarda.
    const temaDoArranque = await browser.execute(() => document.documentElement.dataset.tema);
    await browser.execute(() => document.querySelector(".topo-tema").click());
    await browser.pause(200);
    const escolhido = await browser.execute(() => [document.documentElement.dataset.tema, localStorage.getItem("hn-estudio.tema-escolhido")].join());
    if (temaDoArranque === "claro" && escolhido === "escuro,escuro") passar("tema claro ao arrancar, escuro só por escolha");
    else falhar("tema claro ao arrancar, escuro só por escolha", `arrancou em «${temaDoArranque}»; depois do botão: «${escolhido}»`);

    await testarLinguaEPastas(browser);

    for (const tema of ["claro", "escuro"]) {
      await browser.execute((t) => window.__hnTeste.tema(t), tema);
      const aplicado = await browser.execute(() => document.documentElement.dataset.tema);
      if (aplicado !== tema) falhar(`tema ${tema}`, `ficou «${aplicado}»`);

      await browser.execute(() => window.__hnTeste.ir("montar/plano")); // o Montar lembra-se do último separador

      let n = 0;
      for (const e of ECRAS) {
        n += 1;
        const nome = `${tema} · ${e.id}`;
        try {
          if (e.cliques) {
            for (const rotulo of e.cliques) await clicarNaMoldura(browser, rotulo);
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
          await browser.saveScreenshot(path.join(CAPTURAS, `${tema}-${String(n).padStart(2, "0")}-${e.id.replace("/", "-")}.png`));
          const novos = await erros();
          if (novos.length) throw new Error(`erros na consola: ${novos.join(" | ")}`);
          passar(nome);
        } catch (err) {
          falhar(nome, err.message);
          try {
            await browser.saveScreenshot(path.join(CAPTURAS, `FALHOU-${tema}-${e.id.replace("/", "-")}.png`));
          } catch {
            /* sem captura */
          }
        }
      }
    }

    await testarFoto(browser, erros, { capturas: CAPTURAS, exportar: pastaExportar, fotografia: process.env.HN_TESTE_FOTO, passar, falhar });
    await testarJunto(browser, erros, { capturas: CAPTURAS, passar, falhar });

    // Capa com um vídeo de verdade (gerado): o fotograma tem de chegar ao canvas.
    const video = gerarVideo();
    if (!video) {
      passar("capa com vídeo", "saltado: sem ffmpeg para gerar o vídeo de teste");
    } else {
      try {
        await browser.execute(() => window.__hnTeste.tema("claro"));
        await browser.execute(() => window.__hnTeste.ir("montar/capa"));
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
        await browser.execute(() => document.querySelector(".montar-separador, .montar-painel")?.scrollTo(0, 0));
        // Propostas de fotograma: aparecem, e carregar numa leva o vídeo para lá.
        await browser.waitUntil(() => browser.execute(() => document.querySelectorAll(".capa-proposta").length > 0), {
          timeout: 60_000, interval: 500, timeoutMsg: "não apareceram propostas de fotograma",
        });
        const proposta = await browser.execute(() => {
          const lista = [...document.querySelectorAll(".capa-proposta")];
          lista.at(-1).click();
          return { quantas: lista.length, tempo: lista.at(-1).textContent };
        });
        if (proposta.quantas > 5) throw new Error(`${proposta.quantas} propostas, no máximo são 5`);
        await browser.waitUntil(async () => (await browser.execute(() => document.querySelector(".capa-tempo").textContent)) === proposta.tempo, {
          timeout: 5000, interval: 200, timeoutMsg: `carregar na proposta não levou o vídeo para ${proposta.tempo}`,
        });
        await browser.pause(500);
        await browser.saveScreenshot(path.join(CAPTURAS, "claro-90-capa-com-video.png"));
        const novos = await erros();
        if (novos.length) throw new Error(`erros na consola: ${novos.join(" | ")}`);
        passar("capa com vídeo");
      } catch (err) {
        falhar("capa com vídeo", err.message);
      }
    }

    // Importar → primeiro corte (whisper, sem chaves) → exportar: o MP4 tem de sair 1080×1920.
    if (!brutoDoCorte) {
      passar("corte ponta a ponta", "saltado: sem ffmpeg para gerar o bruto de teste");
    } else {
      await testarCorte(browser, erros, pastaExportar, Boolean(musica));
      await testarDoisBrutos(browser, erros);
      copyFileSync(semFala, brutoDoCorte);
      await testarBrutoSemFala(browser, erros, pastaExportar);
      await testarMotion(browser, erros, pastaExportar);
      await testarCamaras(browser, erros); // deixa a aula como último projecto: fica para o fim
    }
    if (video) await testarCapaDaPeca(browser, erros, video);
    else passar("capa da peça no projecto", "saltado: sem ffmpeg para gerar o vídeo de teste");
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

  const corridos = new Set(resultados.map((r) => r.nome));
  const porCorrer = previstos().filter((n) => !corridos.has(n));
  const linhas = resultados.map((r) => `${r.ok ? "✓" : "✗"} ${r.nome}${r.motivo ? ` — ${r.motivo}` : ""}`);
  linhas.push(...porCorrer.map((n) => `– ${n} — não corrido`));
  const falhados = resultados.filter((r) => !r.ok).length;
  const resumo = `# Testes ponta a ponta\n\n${resultados.length - falhados} passaram, ${falhados} falharam, ${porCorrer.length} não corridos, em ${resultados.length + porCorrer.length}.\n\n${linhas.join("\n")}\n`;
  writeFileSync(path.join(CAPTURAS, "resumo.md"), resumo);
  console.log(resumo);
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, resumo, { flag: "a" });
  // Sem ffmpeg saltam-se de propósito; com ele, um teste que não correu não é um verde.
  process.exit(falhados || (porCorrer.length && process.env.FFMPEG) ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
