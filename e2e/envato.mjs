// Envato · Uma Envato e um Hub A FINGIR, neste computador, e o percurso no editor compilado: ligar a conta, procurar, ouvir com
// o vídeo a tocar, licenciar, gerar, e cada coisa que pode correr mal. Nunca se fala com a Envato nem com o Hub verdadeiros:
// o editor só aceita `HN_TESTE_ENVATO` neste computador (src-tauri/src/hub/envato.rs).
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";

export async function envatoAFingir(pasta) {
  mkdirSync(pasta, { recursive: true });
  const gerar = (nome, ...args) => {
    const r = spawnSync(process.env.FFMPEG, ["-y", "-loglevel", "error", ...args, path.join(pasta, nome)], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`amostra «${nome}» não gerada: ${r.stderr || r.error}`);
  };
  const lavfi = (x) => ["-f", "lavfi", "-i", x];
  // Um toque grave a cada 0,5 s: 120 batidas por minuto.
  gerar("musica.wav", ...lavfi("aevalsrc='(0.35+0.45*lt(mod(t-0.25,2),0.5))*gte(t,0.25)*sin(2*PI*70*mod(t-0.25,0.5))*exp(-12*mod(t-0.25,0.5))':s=48000:d=20"), "-ac", "2");
  gerar("efeito.wav", ...lavfi("sine=f=1500:r=48000:d=0.8"));
  gerar("neve.webm", ...lavfi("color=c=0x3366cc:s=540x960:r=30:d=5"), "-c:v", "libvpx-vp9", "-b:v", "500k", "-deadline", "realtime");

  /** O que o servidor recebeu e como responde. */
  const e = { pedidos: [], ligada: false, pode: true, erro: null, caiu: false, passos: 0, endereco: "" };
  const item = (id, nome, mais) => ({ id, nome, autor: "Autora a fingir", duracao_s: 20, pagina: null, previa: `${e.endereco}/${mais.ficheiro}`, miniatura: null, bpm: null, impedido: null, ...mais, ficheiro: undefined });
  const ficheiro = (f, nome, ia, creditos) => ({ url: `${e.endereco}/${f}`, nome, licenca: "LIC-TESTE", creditos, certificado: `${e.endereco}/certificado.txt`, feito_com_ia: ia });
  const responder = (c) => {
    switch (c.accao) {
      case "estado": return { pode: e.pode, disponivel: e.pode, ligada: e.pode && e.ligada };
      case "iniciar": e.volta = c.volta; return { url: `${e.endereco}/autorizar`, estado: "E-1" };
      case "terminar": e.ligada = c.codigo === "C-1" && c.estado === "E-1"; return { ligada: e.ligada };
      case "desligar": e.ligada = false; return { ligada: false, revogada: true };
      case "procurar":
        if (c.texto === "nada") return { itens: [] };
        if (c.tipo === "musica") return { itens: [item("m1", "Noite de festa", { ficheiro: "musica.wav", bpm: 118 }), item("m2", "So noutro plano", { ficheiro: "musica.wav", impedido: "não está incluído no teu plano." })] };
        return { itens: [item("e1", "Sino suave", { ficheiro: "efeito.wav", duracao_s: 0.8 })] };
      case "custo": return { creditos: 20, restam: 274 };
      case "licenciar": return c.item === "m1" ? ficheiro("musica.wav", "Noite de festa.wav", false, null) : ficheiro("efeito.wav", "Sino suave.wav", false, null);
      case "gerar": e.passos = 0; return { a_fazer: true };
      case "acompanhar": return ++e.passos < 2 ? { a_fazer: true } : ficheiro("neve.webm", "Neve.webm", true, 20);
      default: return { error: "acção desconhecida" };
    }
  };
  const servidor = http.createServer((req, res) => {
    const json = (estado, x) => res.writeHead(estado, { "content-type": "application/json" }).end(JSON.stringify(x));
    const onde = new URL(req.url, "http://x").pathname;
    if (onde === "/functions/v1/editor-envato") {
      let corpo = "";
      req.on("data", (d) => (corpo += d)).on("end", () => {
        const c = JSON.parse(corpo);
        e.pedidos.push(c);
        const erro = e.erro && c.accao !== "estado" ? e.erro : null;
        if (e.caiu && c.accao !== "estado") return req.socket.destroy();
        if (erro) {
          e.erro = null;
          if (erro.codigo === "caducada") e.ligada = false;
          return json(400, erro);
        }
        json(200, responder(c));
      });
    } else if (onde === "/autorizar") res.writeHead(302, { location: `${e.volta}?code=C-1&state=E-1` }).end();
    else if (onde === "/certificado.txt") res.end("Certificado a fingir");
    else if (["/musica.wav", "/efeito.wav", "/neve.webm"].includes(onde)) res.end(readFileSync(path.join(pasta, onde.slice(1))));
    else res.writeHead(404).end();
  });
  await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));
  servidor.unref();
  e.endereco = `http://127.0.0.1:${servidor.address().port}`;
  return e;
}

/** Com um projecto montado aberto. Deixa o projecto como o encontrou. */
export async function testarEnvato(browser, passo, foto, e) {
  const espera = async (o_que, f, timeout = 30_000) => browser.waitUntil(f, { timeout, interval: 300, timeoutMsg: o_que });
  const cartao = (titulo) => browser.execute((t) => [...document.querySelectorAll("main section.cartao")].find((x) => x.getAttribute("aria-label") === t)?.innerText ?? "", titulo);
  /** Carrega num botão dentro de um cartão, pelo texto ou pelo rótulo. */
  const carregar = async (titulo, texto) => {
    let r;
    await espera(`«${titulo}»: o botão «${texto}» não ficou pronto`, async () => {
      r = await browser.execute((t, b) => {
        const c = [...document.querySelectorAll("main section.cartao")].find((x) => x.getAttribute("aria-label") === t);
        const a = [...(c?.querySelectorAll("button") ?? [])].find((x) => x.textContent.trim() === b || x.getAttribute("aria-label") === b);
        if (!a || a.disabled) return false;
        a.scrollIntoView({ block: "center" });
        a.click();
        return true;
      }, titulo, texto);
      return r;
    }, 20_000);
  };
  const escrever = (titulo, texto) => browser.execute((t, x) => {
    const c = [...document.querySelectorAll("main section.cartao")].find((y) => y.getAttribute("aria-label") === t);
    const campo = c.querySelector("form textarea, form input");
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(campo), "value").set.call(campo, x);
    campo.dispatchEvent(new Event("input", { bubbles: true }));
  }, titulo, texto);
  const diz = (titulo, texto, timeout) => espera(`«${titulo}» não disse «${texto}»`, async () => (await cartao(titulo)).includes(texto), timeout)
    .catch(async (err) => { throw new Error(`${err.message}. Dizia: ${(await cartao(titulo)).replace(/\s+/g, " ").slice(0, 600)}`); });
  const projecto = (gravar) => browser.executeAsync((g, feito) => {
    const invocar = window.__TAURI_INTERNALS__.invoke;
    const caminho = localStorage.getItem("hn-estudio.corte.ultimo-projecto");
    invocar("projecto_abrir", { caminho })
      .then((p) => (g ? invocar("projecto_gravar", { caminho, projecto: { ...g, revisao: p.revisao } }) : p))
      .then(feito, (x) => feito({ falhou: String(x) }));
  }, gravar ?? null);
  const gravado = async (o_que, f) => {
    let p;
    await espera(`o projecto não ficou com ${o_que}`, async () => f((p = await projecto())), 15_000);
    return p;
  };
  const ir = (onde) => browser.execute((o) => window.__hnTeste.ir(o), onde);
  const clips = (p) => p.linha_do_tempo.faixas.find((f) => f.tipo === "video").clips;
  const musica = (p) => p.linha_do_tempo.faixas.find((f) => f.musica)?.musica;
  const [SOM, PLANO, HOJE] = ["Procurar na Envato", "Ambiente da Envato", "A tua conta Envato"];

  await ir("hoje");
  await browser.pause(1800); // o Montar grava ao sair
  const antes = await projecto();

  await passo("envato: quem o Hub não deixa nem a vê", async () => {
    e.pode = false;
    await ir("filmar");
    await ir("hoje");
    await espera("a Envato continua à vista de quem não está na lista", async () => !(await cartao(HOJE)));
    await ir("montar/som");
    await browser.pause(1500);
    if (await cartao(SOM)) throw new Error("aparece em Som a quem não está na lista");
    e.pode = true;
    await ir("hoje");
  });

  await passo("envato: ligar a conta em «O meu trabalho»", async () => {
    await diz(HOJE, "Ligar a minha conta");
    await carregar(HOJE, "Ligar a minha conta");
    await diz(HOJE, "Só tu usas esta conta");
    await foto("a1-envato-conta");
  });

  await passo("envato: ouvir uma música com o vídeo a tocar não muda o projecto; usá-la leva a licença e o certificado", async () => {
    await ir("montar/som");
    await diz(SOM, "O que procuras");
    await escrever(SOM, "natal");
    await browser.execute((t) => [...document.querySelectorAll("main section.cartao")].find((x) => x.getAttribute("aria-label") === t).querySelector("form").requestSubmit(), SOM);
    await diz(SOM, "118 batidas por minuto");
    await diz(SOM, "Não se pode usar: não está incluído no teu plano.");
    if (await browser.execute(() => Boolean(document.querySelector('[aria-label="Usar So noutro plano"]')))) throw new Error("deixa usar o que a conta não pode");
    await carregar(SOM, "Ouvir com o vídeo: Noite de festa");
    // Ver que toca e carregar em «Parar» é um passo só, dentro da página: o vídeo tem 6 s e numa máquina lenta acabava entre os dois.
    await espera("a amostra não tocou com o vídeo, ou não deixou parar", () => browser.execute(() => {
      const a = document.querySelector("audio.visor-musica");
      if (document.querySelector(".visor-palco")?.dataset.aTocar !== "true" || a.paused || !(a.currentTime > 0.3)) return false;
      const parar = document.querySelector('[aria-label="Parar: Noite de festa"]');
      parar?.click();
      return Boolean(parar);
    }), 60_000);
    await diz(SOM, "120 batidas por minuto, uma forte a cada 2,0 s");
    await foto("a2-envato-ouvir");
    await espera("não parou", () => browser.execute(() => document.querySelector(".visor-palco").dataset.aTocar === "false"));
    await browser.pause(1800);
    if (JSON.stringify(musica(await projecto())) !== JSON.stringify(musica(antes))) throw new Error("ouvir mudou a música do projecto");
    if (e.pedidos.some((p) => p.confirmado)) throw new Error("gastou sem confirmar");
    await carregar(SOM, "Usar Noite de festa");
    await carregar(SOM, "Licenciar e usar");
    await diz(SOM, "é agora a música do vídeo");
    const p = await gravado("a música da Envato", (x) => musica(x)?.nome.startsWith("Envato Noite de festa"));
    if (p.ritmo.origem !== "envato" || p.ritmo.licenca !== "LIC-TESTE" || !/Certificados/.test(p.ritmo.certificado ?? "")) throw new Error(`ficou sem os direitos: ${JSON.stringify([p.ritmo.origem, p.ritmo.licenca, p.ritmo.certificado])}`);
  });

  await passo("envato: um efeito toca onde está o cursor, muda-se e tira-se", async () => {
    // Com o cursor no fim do vídeo, o efeito acaba com ele: tem de se ouvir na mesma.
    await browser.execute(() => document.querySelector(".visor-regua").focus());
    // Uma imagem para trás e outra vez para o fim: assim o plano escolhido é o último, como quando o vídeo toca até acabar.
    for (const k of ["End", "ArrowLeft", "End"]) {
      await browser.keys(k);
      await browser.pause(400);
    }
    await carregar(SOM, "Efeito");
    await carregar(SOM, "Passagem");
    await carregar(SOM, "Usar Sino suave");
    await carregar(SOM, "Licenciar e usar");
    await diz("Efeitos e vozes", "Sino suave");
    const p = await gravado("o efeito", (x) => x.sons.length === 1);
    if (!clips(p).some((c) => c.id === p.sons[0].clip_id) || p.sons[0].licenca !== "LIC-TESTE") throw new Error(JSON.stringify(p.sons));
    const [t, total] = await browser.execute(() => [document.querySelector(".visor-palco").dataset.t, document.querySelector(".visor-palco").dataset.total].map(Number));
    const c = clips(p).find((x) => x.id === p.sons[0].clip_id);
    const comeca = c.posicao_ms + (p.sons[0].no_bruto_ms - c.entrada_ms) / c.velocidade;
    if (!(comeca < total - 200)) throw new Error(`com o cursor aos ${t} de ${total} ms, o efeito começa aos ${comeca} ms: nunca se ouve`);
    await espera("a pista dos efeitos não chegou ao visor", () => browser.execute(() => Boolean(document.querySelector("audio.visor-sons")?.src)));
    await foto("a3-envato-efeito");
    await carregar("Efeitos e vozes", "Pôr no cursor");
  });

  await passo("envato: gerar diz o custo, recusa unhas, espera e só entra depois de se ver", async () => {
    await ir("montar/plano");
    await carregar(PLANO, "Gerar com IA");
    const n = e.pedidos.length;
    await escrever(PLANO, "unhas vermelhas de perto");
    await carregar(PLANO, "Ver quanto custa");
    await diz(PLANO, "isso filma-se");
    if (e.pedidos.slice(n).some((p) => p.accao !== "estado")) throw new Error("pediu à Envato uma coisa que nunca se gera");
    await escrever(PLANO, "neve a cair num pinhal");
    await carregar(PLANO, "Ver quanto custa");
    await diz(PLANO, "Gasta 20 créditos da tua conta Envato. Ficas com 254.");
    await foto("a4-envato-custo");
    await carregar(PLANO, "Gerar");
    await diz(PLANO, "A Envato está a fazê-lo");
    await foto("a5-envato-a-fazer");
    await diz(PLANO, "Vê se serve antes de o pores no vídeo", 90_000);
    if (clips(await projecto()).length !== clips(antes).length) throw new Error("entrou no vídeo sem se escolher");
    await carregar(PLANO, "Ver");
    await espera("não se vê o que foi gerado", () => browser.execute(() => document.querySelector(".envato-video")?.videoWidth > 0));
    await foto("a6-envato-ver");
    await carregar(PLANO, "Pôr no vídeo");
    await diz(PLANO, "entrou a seguir ao plano", 60_000);
    const p = await gravado("o plano de ambiente", (x) => clips(x).length === clips(antes).length + 1);
    const novo = p.brutos.find((b) => b.nome.startsWith("Envato Neve"));
    const fonte = p.ritmo.fontes.find((f) => f.bruto_id === novo?.id);
    if (!fonte?.feito_com_ia || fonte.origem !== "envato" || novo.media.cor.curva !== "rec709") throw new Error(JSON.stringify([fonte, novo?.media.cor]));
  });

  await passo("envato: sem créditos, sem rede e com a autorização acabada, diz o que fazer", async () => {
    await escrever(PLANO, "luzes ao longe");
    e.erro = { error: "Já não tens créditos de IA na Envato que cheguem para isto.", codigo: "sem_creditos" };
    await carregar(PLANO, "Ver quanto custa");
    await diz(PLANO, "Procurar no catálogo continua a dar");
    await foto("a7-envato-sem-creditos");
    e.caiu = true;
    await carregar(PLANO, "Ver quanto custa");
    await diz(PLANO, "Tentar outra vez");
    await foto("a8-envato-sem-rede");
    e.caiu = false;
    await carregar(PLANO, "Tentar outra vez");
    await diz(PLANO, "Gasta 20 créditos");
    await carregar(PLANO, "Cancelar");
    e.erro = { error: "A ligação à Envato acabou. Liga a tua conta outra vez.", codigo: "caducada" };
    await carregar(PLANO, "Ver quanto custa");
    await diz(PLANO, "A autorização da Envato acabou");
    await foto("a9-envato-caducada");
    await carregar(PLANO, "Ligar a minha conta");
    await diz(PLANO, "O que queres gerar");
  });

  await passo("envato: cada pedido que gasta foi confirmado, uma vez", async () => {
    const pagos = e.pedidos.filter((p) => ["licenciar", "gerar"].includes(p.accao));
    if (pagos.length !== 3 || pagos.some((p) => p.confirmado !== true) || new Set(pagos.map((p) => p.pedido)).size !== 3) throw new Error(JSON.stringify(pagos));
  });

  await ir("hoje");
  await browser.pause(1800);
  const reposto = await projecto(antes);
  if (reposto?.falhou) throw new Error(`não repus o projecto: ${reposto.falhou}`);
  e.ligada = false;
  await ir("montar/plano");
  await browser.pause(1000);
}
