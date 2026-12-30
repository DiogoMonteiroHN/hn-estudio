// A Foto, ferramenta a ferramenta. Cada uma: abre-se uma imagem, faz-se o gesto com o rato e as teclas no ecrã, lê-se o
// resultado na imagem que está no ecrã, desfaz-se e refaz-se, mexe-se nas opções, grava-se, abre-se outra vez e compara-se.
// Nenhum caso chama comandos do motor. Serve para dois sítios: o Windows (e2e/testes.mjs, com a app instalada) e a bancada
// (e2e/foto-bancada.mjs). `mao` é o rato e o teclado; o resto lê-se da página.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { crc32, deflateSync } from "node:zlib";

export const [L, A] = [600, 450];
/** A imagem de ensaio, feita aqui: um degradê claro com um quadrado, uma pinta, um olho vermelho, outro quadrado e uma trama. */
const ROSA = [194, 24, 91], AZUL = [30, 80, 200], ESCURO = [40, 40, 40], VERMELHO = [205, 25, 25];
export function corDaAmostra(x, y) {
  const d = (cx, cy) => Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
  if (x >= 60 && x < 180 && y >= 60 && y < 180) return ROSA;
  if (d(420, 90) < 10) return ESCURO;
  if (d(470, 330) < 14) return VERMELHO;
  if (((x - 470) / 50) ** 2 + ((y - 330) / 30) ** 2 < 1) return [245, 245, 245];
  if (x >= 240 && x < 340 && y >= 260 && y < 360) return AZUL;
  if (x >= 380 && x < 560 && y >= 170 && y < 250) return (Math.floor(x / 5) + Math.floor(y / 5)) % 2 ? [110, 110, 110] : [150, 150, 150];
  return [250 - (y >> 4), 226 - (x >> 5), 214];
}
export function gerarAmostra(ficheiro) {
  const cru = Buffer.alloc((L * 3 + 1) * A);
  for (let y = 0; y < A; y++) for (let x = 0; x < L; x++) cru.set(corDaAmostra(x, y), y * (L * 3 + 1) + 1 + x * 3);
  const bloco = (tipo, dados) => {
    const corpo = Buffer.concat([Buffer.from(tipo), dados]);
    const [n, c] = [Buffer.alloc(4), Buffer.alloc(4)];
    n.writeUInt32BE(dados.length);
    c.writeUInt32BE(crc32(corpo));
    return Buffer.concat([n, corpo, c]);
  };
  const cabeca = Buffer.alloc(13);
  cabeca.writeUInt32BE(L, 0);
  cabeca.writeUInt32BE(A, 4);
  cabeca.set([8, 2, 0, 0, 0], 8);
  writeFileSync(ficheiro, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloco("IHDR", cabeca), bloco("IDAT", deflateSync(cru)), bloco("IEND", Buffer.alloc(0))]));
  return ficheiro;
}

/** O que corre dentro da página: tira fotografias da tela e compara-as, para não as trazer cá para fora. */
export function naPagina() {
  const F = (window.__ensaio = { fotos: {} });
  const ler = () => {
    const c = document.querySelector("canvas.foto-imagem");
    const { doc } = window.__hnFoto();
    return { l: c.width, a: c.height, e: c.width / doc.largura, L: doc.largura, A: doc.altura, d: c.getContext("2d").getImageData(0, 0, c.width, c.height).data };
  };
  F.soma = () => {
    const { d, l } = ler();
    let s = l;
    for (let i = 0; i < d.length; i += 4) s = (Math.imul(s, 31) + ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3])) | 0;
    return s;
  };
  F.tirar = (n) => { F.fotos[n] = ler(); };
  /** A cor média de 3×3 à volta do ponto. */
  F.px = (n, x, y) => {
    const f = F.fotos[n];
    const [cx, cy] = [Math.floor((x + 0.5) * f.e), Math.floor((y + 0.5) * f.e)];
    const r = [0, 0, 0, 0];
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (let k = 0; k < 4; k++) r[k] += f.d[(Math.min(f.a - 1, Math.max(0, cy + j)) * f.l + Math.min(f.l - 1, Math.max(0, cx + i))) * 4 + k] / 9;
    return r.map(Math.round);
  };
  /** Quantos píxeis (em % da tela) mudaram mais do que `folga`, e onde. */
  F.dif = (n, m, folga) => {
    const [f, g] = [F.fotos[n], F.fotos[m]];
    if (f.l !== g.l || f.a !== g.a) return { n: 100, medida: true };
    let [q, x0, y0, x1, y1] = [0, 1e9, 1e9, -1, -1];
    for (let i = 0; i < f.d.length; i += 4) {
      if (Math.max(Math.abs(f.d[i] - g.d[i]), Math.abs(f.d[i + 1] - g.d[i + 1]), Math.abs(f.d[i + 2] - g.d[i + 2]), Math.abs(f.d[i + 3] - g.d[i + 3])) <= folga) continue;
      q++;
      const [x, y] = [(i / 4) % f.l, Math.floor(i / 4 / f.l)];
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    return { n: (q / (f.l * f.a)) * 100, caixa: q ? [x0 / f.e, y0 / f.e, (x1 + 1) / f.e, (y1 + 1) / f.e].map(Math.round) : null };
  };
}

/** Quase a mesma cor. Meio transparente nunca é a cor cheia. */
export const perto = (a, b, f = 12) => Math.abs((a[3] ?? 255) - (b[3] ?? 255)) <= f && a.slice(0, 3).every((x, i) => Math.abs(x - b[i]) <= f);
export const luz = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;

/** As mãos de quem ensaia: as mesmas palavras nos dois sítios. */
export function fazerMaos(mao, { capturas }) {
  const js = mao.js;
  const k = { js, mao, L, A };
  k.certo = (x, msg) => { if (!x) throw new Error(msg); };
  k.espera = async (f, msg, ms = 15_000) => {
    const fim = Date.now() + ms;
    for (;;) {
      const r = await f();
      if (r) return r;
      if (Date.now() > fim) throw new Error(msg);
      await mao.pausa(40);
    }
  };
  /** Até o motor acabar e a imagem deixar de mudar. */
  k.sossego = async () => {
    let antes = null, iguais = 0;
    await k.espera(async () => {
      const [o, s] = await js(() => [window.__hnFoto().ocupado || document.querySelector("canvas.foto-imagem").hasAttribute("data-a-desenhar"), window.__ensaio.soma()]);
      iguais = !o && s === antes ? iguais + 1 : 0;
      antes = s;
      return iguais >= 2;
    }, "a imagem não parou de mudar");
  };
  k.doc = () => js(() => window.__hnFoto().doc);
  k.mesa = () => js(() => window.__hnFoto().mesa);
  k.tirar = async (n) => { await k.sossego(); await js((x) => window.__ensaio.tirar(x), n); };
  k.px = (n, x, y) => js((a, b, c) => window.__ensaio.px(a, b, c), n, x, y);
  k.dif = (n, m, folga = 6) => js((a, b, c) => window.__ensaio.dif(a, b, c), n, m, folga);
  /** De um ponto da imagem para o ecrã, com o zoom e a vista rodada. */
  k.ecra = (x, y) => js((x, y) => {
    const s = document.querySelector("svg.foto-por-cima");
    const { doc } = window.__hnFoto();
    const p = new DOMPoint((x * s.width.baseVal.value) / doc.largura, (y * s.height.baseVal.value) / doc.altura).matrixTransform(s.getScreenCTM());
    return [p.x, p.y];
  }, x, y);
  const comTeclas = async (teclas, f) => {
    for (const t of teclas) await mao.carregar(t);
    try { await f(); } finally { for (const t of [...teclas].reverse()) await mao.soltar(t); }
  };
  k.ir = async (x, y, passos = 1) => { const [a, b] = await k.ecra(x, y); await mao.ir(a, b, passos); };
  /** Arrasta por pontos da imagem. `teclas` ficam em baixo do princípio ao fim. */
  k.arrastar = async (pontos, { teclas = [], passos = 6 } = {}) => {
    const ps = [];
    for (const [x, y] of pontos) ps.push(await k.ecra(x, y));
    await comTeclas(teclas, async () => {
      await mao.ir(...ps[0]);
      await mao.baixar();
      for (const p of ps.slice(1)) await mao.ir(p[0], p[1], passos);
      await mao.largar();
    });
    await k.sossego();
  };
  k.clicar = async (x, y, teclas = []) => {
    const p = await k.ecra(x, y);
    await comTeclas(teclas, async () => { await mao.ir(...p); await mao.baixar(); await mao.largar(); });
    await k.sossego();
  };
  k.tecla = async (t, com = []) => {
    await comTeclas(com, async () => { await mao.carregar(t); await mao.soltar(t); });
    await k.sossego();
  };
  k.carregarEm = async (selector, texto) => {
    const p = await k.espera(() => js((s, t) => {
      const e = [...document.querySelectorAll(s)].find((x) => !t || (x.getAttribute("aria-label") ?? x.textContent ?? "").trim() === t);
      if (!e || e.disabled) return null;
      e.scrollIntoView({ block: "nearest" });
      const r = e.getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    }, selector, texto ?? null), `não há ${texto ? `«${texto}»` : selector} para carregar`);
    await mao.ir(...p);
    await mao.baixar();
    await mao.largar();
    await mao.pausa(30);
  };
  k.ha = (s) => js((x) => !!document.querySelector(x), s);
  /** Pela barra, com o rato: a setinha do grupo e a ferramenta na lista. */
  k.escolher = async (f) => {
    if ((await k.mesa()).ferramenta === f) return;
    const grupo = await js((f) => { const b = document.querySelector(`.foto-grupo [data-ferramenta="${f}"]`); return b ? true : [...document.querySelectorAll(".foto-setinha")].length; }, f);
    if (grupo === true) await k.carregarEm(`.foto-grupo [data-ferramenta="${f}"]`);
    else {
      const n = await js(() => document.querySelectorAll(".foto-setinha").length);
      for (let i = 0; i < n; i++) {
        await js((i) => { document.querySelectorAll("[data-alvo]").forEach((x) => x.removeAttribute("data-alvo")); document.querySelectorAll(".foto-setinha")[i].setAttribute("data-alvo", ""); }, i);
        await k.carregarEm("[data-alvo]");
        if (await k.ha(`.foto-menu-ferramentas [data-ferramenta="${f}"]`)) { await k.carregarEm(`.foto-menu-ferramentas [data-ferramenta="${f}"]`); break; }
        await k.carregarEm(".foto-fora");
      }
    }
    k.certo((await k.mesa()).ferramenta === f, `a barra não deu a ferramenta ${f}`);
  };
  k.menuDeOpcoes = async (aberto) => {
    if ((await k.ha(".foto-menu-op")) !== aberto) aberto ? await k.carregarEm('.foto-mais-op > [aria-expanded]:not(.foto-degrade)') : await k.carregarEm(".foto-fora");
  };
  /** Uma opção da ferramenta, no sítio dela: em cima ou em «Mais opções». */
  k.opcao = async (nome, valor) => {
    const s = `[data-opcao="${nome}"]`;
    const escondida = !(await k.ha(s));
    if (escondida) await k.menuDeOpcoes(true);
    k.certo(await k.ha(s), `a opção ${nome} não está no ecrã`);
    const que = await js((s) => { const e = document.querySelector(s); return e.matches(".foto-barra") ? "barra" : e.matches("select") ? "lista" : e.matches(".segmentos") ? "segmentos" : e.matches(".foto-degrade") ? "degrade" : "sim"; }, s);
    if (que === "barra") {
      await k.carregarEm(`${s} .foto-numero-op`);
      await mao.pausa(40);
      await mao.escrever(String(valor));
      await mao.carregar("Enter");
      await mao.soltar("Enter");
    } else if (que === "segmentos") await k.carregarEm(`${s} [data-valor="${valor}"]`);
    else if (que === "sim") { if ((await js((s) => document.querySelector(`${s} input`).checked, s)) !== valor) await k.carregarEm(`${s} input`); }
    else if (que === "degrade") { await k.carregarEm(s); await k.carregarEm(`.foto-degrades [data-valor="${valor}"]`); }
    // A lista abre uma janela do sistema, que o ensaio não alcança: escolhe-se nela e avisa-se como ela avisa.
    else k.certo(await js((s, v) => { const e = document.querySelector(s); if (![...e.options].some((o) => o.value === v)) return false; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("change", { bubbles: true })); return true; }, s, String(valor)), `a lista ${nome} não tem «${valor}»`);
    if (escondida) await k.menuDeOpcoes(false);
    await k.sossego();
  };
  /** O que a lista de uma opção oferece. */
  k.lista = async (nome) => {
    const fechada = !(await k.ha(`[data-opcao="${nome}"]`));
    if (fechada) await k.menuDeOpcoes(true);
    const r = await js((n) => [...document.querySelector(`[data-opcao="${n}"]`).options].map((o) => o.value), nome);
    if (fechada) await k.menuDeOpcoes(false);
    return r;
  };
  k.opcoes = async (o) => { for (const [n, x] of Object.entries(o)) await k.opcao(n, x); };
  k.corDaFrente = async (hex) => {
    await k.carregarEm(".foto-opcoes .foto-hex");
    await k.tecla("a", ["Control"]);
    await mao.escrever(hex);
    await k.tecla("Enter");
    k.certo((await k.mesa()).frente === hex.toUpperCase(), `a cor não ficou ${hex}`);
  };
  k.captura = (n) => mao.captura(path.join(capturas, n));
  k.abrirAmostra = async () => {
    await js(() => window.__hnTeste.ir("foto"));
    await k.espera(() => k.ha(".foto-medidas"), "a página da Foto não abriu");
    await k.espera(() => js(() => { const b = [...document.querySelectorAll("main button")].find((x) => x.textContent.trim() === "Abrir um ficheiro"); if (!b || b.disabled) return false; b.click(); return true; }), "não há «Abrir um ficheiro»");
    await k.espera(() => js(() => { const f = window.__hnFoto?.(); return !!document.querySelector("canvas.foto-imagem")?.width && f?.doc?.largura === 600 && f.doc.camadas.length === 1 && !f.ocupado; }), "a imagem de ensaio não abriu", 40_000);
    await js(naPagina);
    await k.sossego();
    // Pequenas diferenças de altura da janela não podem pôr a imagem a meio de um píxel.
    const [x, y] = await k.ecra(0, 0);
    k.certo(Math.abs(x - Math.round(x)) < 0.01 && Math.abs(y - Math.round(y)) < 0.01, `a imagem está a meio de um píxel: ${x}, ${y}`);
  };
  k.gravarEReabrir = async () => {
    await k.sossego();
    await k.espera(() => js(() => window.__hnFoto().guardado === "guardado"), "não se guardou sozinho", 20_000);
    await js(() => window.__hnTeste.ir("foto"));
    await k.espera(() => js(() => { const b = document.querySelector(".foto-recentes button"); if (!b || b.disabled) return false; b.click(); return true; }), "o trabalho não aparece na lista");
    await k.espera(() => js(() => !!document.querySelector("canvas.foto-imagem")?.width && !window.__hnFoto().ocupado), "o trabalho não voltou a abrir", 40_000);
    await k.sossego();
  };
  k.desfazer = () => k.tecla("z", ["Control"]);
  k.refazer = () => k.tecla("y", ["Control"]);
  /** O que está seleccionado, lido na imagem: apaga-se e vê-se onde mudou. */
  k.apagado = async (nome = "apagado") => { await k.tirar("antes_de_apagar"); await k.tecla("Delete"); await k.tirar(nome); return k.dif("antes_de_apagar", nome); };
  /** Um quadrado em camada própria, para as ferramentas que precisam de duas. */
  k.forma = async (x, y, l, a) => { await k.escolher("f_rect"); await k.opcao("fazer", "forma"); await k.arrastar([[x, y], [x + l, y + a]]); };
  return k;
}
const caixaPerto = (c, d, f = 4) => !!c && c.every((x, i) => Math.abs(x - d[i]) <= f);

/**
 * Os casos. `gesto` faz e confere (as fotografias «antes» e «depois» já estão tiradas quando `confere` corre); `extra` mexe em
 * opções e teclas numa imagem nova. `soVista`: não muda o trabalho, por isso não há o que desfazer nem gravar.
 * `soEstado`: muda o trabalho sem mudar a imagem (guias, medidas); compara-se o que ficou no documento.
 */
export const CASOS = {
  mover: {
    gesto: (k) => k.arrastar([[120, 120], [170, 150]]),
    confere: async (k) => { k.certo(perto(await k.px("depois", 220, 200), ROSA), "o quadrado não foi com o rato"); k.certo((await k.px("depois", 20, 10))[3] < 10 || !perto(await k.px("depois", 20, 10), await k.px("antes", 20, 10), 1), "a fotografia não saiu do sítio"); },
    extra: async (k) => {
      await k.forma(300, 60, 60, 60);
      await k.escolher("mover");
      await k.tirar("a");
      await k.arrastar([[330, 90], [380, 130]], { teclas: ["Alt"] });
      k.certo((await k.doc()).camadas.length === 3, "Alt não duplicou a camada");
      await k.tecla("ArrowRight", ["Shift"]);
      const c = (await k.doc()).camadas.find((x) => x.id === 0) ?? (await k.doc()).camadas[0];
      k.certo(Math.abs(c.limites[0] - 360) <= 1, `as setas não andaram 10: está em ${c.limites}`);
      await k.arrastar([[c.limites[0] + c.limites[2], c.limites[1] + c.limites[3]], [c.limites[0] + 120, c.limites[1] + 120]]);
      const d = (await k.doc()).camadas[0];
      k.certo(Math.abs(d.limites[2] - 120) <= 2 && Math.abs(d.limites[3] - 120) <= 2, `esticar pela pega deu ${d.limites}`);
      // Transformar: as teclas, cancelar sem levar o que já lá estava, e mudar de camada a meio.
      await k.tecla("t", ["Control"]); await k.arrastar([[d.limites[0] + 120, d.limites[1] + 120], [d.limites[0] + 60, d.limites[1] + 60]]); await k.tecla("Enter");
      const e = (await k.doc()).camadas[0].limites; k.certo(Math.abs(e[2] - 60) <= 2, `Ctrl+T e Enter deram ${e}`);
      await k.tecla("t", ["Control"]); await k.arrastar([[e[0] + 60, e[1] + 60], [e[0] + 100, e[1] + 100]]); await k.tecla("z", ["Control"]); await k.tecla("Escape");
      const g = (await k.doc()).camadas[0].limites; k.certo(g.join() === e.join(), `cancelar levou a transformação de antes: ${g} em vez de ${e}`);
    },
  },
  prancheta: {
    gesto: (k) => k.arrastar([[300, 40], [500, 240]]),
    confere: async (k) => { const d = await k.doc(); k.certo(d.camadas.some((c) => c.prancheta), "não ficou nenhuma prancheta"); k.certo(perto(await k.px("depois", 420, 90), [255, 255, 255], 3), "a prancheta não tem o fundo branco"); },
    extra: async (k) => { await k.opcao("fundo", "custom"); await k.arrastar([[300, 40], [500, 240]]); await k.tirar("a"); k.certo(perto(await k.px("a", 420, 90), [255, 255, 255], 3), "o fundo não é a cor de trás"); },
  },
  sel_rect: {
    gesto: async (k) => { await k.arrastar([[70, 70], [130, 150]]); await k.tecla("Delete"); },
    confere: async (k) => { const d = await k.dif("antes", "depois"); k.certo(caixaPerto(d.caixa, [70, 70, 130, 150], 2), `a selecção ficou em ${d.caixa}`); },
    extra: async (k) => {
      await k.arrastar([[60, 60], [100, 100]]);
      await k.arrastar([[140, 140], [180, 180]], { teclas: ["Shift"] });
      await k.arrastar([[60, 60], [80, 80]], { teclas: ["Alt"] });
      await k.apagado("b");
      k.certo(perto(await k.px("b", 70, 70), ROSA) && !perto(await k.px("b", 90, 90), ROSA) && !perto(await k.px("b", 160, 160), ROSA), "Shift e Alt não juntam e tiram");
      await k.desfazer(); await k.tecla("d", ["Control"]);
      await k.arrastar([[60, 60], [120, 90]], { teclas: ["Shift"] });
      const s = (await k.doc()).seleccao; k.certo(Math.abs(s[2] - s[3]) <= 1, `Shift não fez um quadrado: ${s}`);
      await k.arrastar([[70, 70], [170, 120]]);
      const t = (await k.doc()).seleccao; k.certo(Math.abs(t[0] - s[0] - 100) <= 2 && t[2] === s[2], `arrastar por dentro não levou o contorno: ${t}`);
      await k.clicar(500, 400); k.certo(!(await k.doc()).seleccao, "carregar fora não tirou a selecção");
      await k.opcoes({ estilo: "fixo", largura: 50, altura: 30 }); await k.clicar(300, 100);
      const u = (await k.doc()).seleccao; k.certo(u && u[2] === 50 && u[3] === 30, `a medida certa deu ${u}`);
      await k.opcoes({ estilo: "livre", esbater: 10 }); await k.arrastar([[250, 270], [330, 350]]); await k.apagado("c");
      const m = await k.px("c", 251, 310); k.certo(!perto(m, AZUL, 6) && !perto(m, [255, 255, 255], 6), `o esbater não esbateu: ${m}`);
    },
  },
  sel_elipse: {
    gesto: async (k) => { await k.arrastar([[60, 60], [180, 180]]); await k.tecla("Delete"); },
    confere: async (k) => { k.certo(perto(await k.px("depois", 64, 64), ROSA) && !perto(await k.px("depois", 120, 120), ROSA), "não é uma elipse"); },
    extra: async (k) => { await k.arrastar([[120, 120], [160, 140]], { teclas: ["Alt"] }); const s = (await k.doc()).seleccao; k.certo(caixaPerto([s[0], s[1], s[0] + s[2], s[1] + s[3]], [80, 100, 160, 140], 2), `Alt não abriu do centro: ${s}`); },
  },
  sel_linha: {
    gesto: async (k) => { await k.clicar(300, 220); await k.tecla("Delete"); },
    confere: async (k) => { const s = (await k.doc()).seleccao; k.certo(s && s[0] === 0 && s[2] === 600 && s[3] === 1 && s[1] === 220, `a linha ficou em ${s}`); k.certo((await k.dif("antes", "depois", 1)).n > 0, "apagar a linha não se viu"); },
    extra: async (k) => { await k.clicar(300, 100); await k.clicar(300, 200, ["Shift"]); const s = (await k.doc()).seleccao; k.certo(s[1] === 100 && s[3] === 101, `Shift não juntou a segunda linha: ${s}`); },
  },
  sel_coluna: {
    gesto: async (k) => { await k.clicar(220, 200); await k.tecla("Delete"); },
    confere: async (k) => { const s = (await k.doc()).seleccao; k.certo(s && s[1] === 0 && s[3] === 450 && s[2] === 1 && s[0] === 220, `a coluna ficou em ${s}`); k.certo((await k.dif("antes", "depois", 1)).n > 0, "apagar a coluna não se viu"); },
    extra: async (k) => { await k.clicar(100, 100); await k.clicar(200, 100, ["Shift"]); const s = (await k.doc()).seleccao; k.certo(s[0] === 100 && s[2] === 101, `Shift não juntou: ${s}`); },
  },
  laco: {
    gesto: async (k) => { await k.arrastar([[70, 70], [170, 70], [70, 170], [70, 72]]); await k.tecla("Delete"); },
    confere: async (k) => { k.certo(!perto(await k.px("depois", 90, 90), ROSA) && perto(await k.px("depois", 160, 160), ROSA), "o laço não seguiu o rato"); },
    extra: async (k) => { await k.arrastar([[70, 70], [170, 70], [170, 170], [70, 170], [70, 72]]); await k.arrastar([[100, 100], [140, 100], [140, 140], [100, 140], [100, 102]], { teclas: ["Alt"] }); await k.apagado("b"); k.certo(perto(await k.px("b", 120, 120), ROSA) && !perto(await k.px("b", 80, 120), ROSA), "Alt não tirou o meio"); },
  },
  laco_poligonal: {
    gesto: async (k) => { for (const p of [[70, 70], [170, 70], [70, 170]]) await k.clicar(...p); await k.clicar(70, 70); await k.tecla("Delete"); },
    confere: async (k) => { k.certo(!perto(await k.px("depois", 90, 90), ROSA) && perto(await k.px("depois", 160, 160), ROSA), "o contorno não é o dos cliques"); },
    extra: async (k) => {
      for (const p of [[70, 70], [170, 70], [171, 171], [100, 100]]) await k.clicar(...p);
      await k.tecla("Backspace"); await k.clicar(70, 170); await k.tecla("Enter");
      const s = (await k.doc()).seleccao; k.certo(s && s[2] >= 99 && s[3] >= 99, `Enter não fechou: ${s}`);
      await k.tecla("d", ["Control"]); await k.clicar(70, 70); await k.clicar(170, 80, ["Shift"]); await k.clicar(170, 170); await k.tecla("Escape");
      k.certo(!(await k.doc()).seleccao, "Esc não largou o contorno");
    },
  },
  laco_magnetico: {
    gesto: async (k) => { await k.clicar(240, 260); for (const [x, y] of [[290, 262], [338, 258], [342, 310], [338, 362], [290, 358], [238, 362], [242, 310], [241, 275]]) await k.ir(x, y, 8); await k.tecla("Enter"); await k.tecla("Delete"); },
    confere: async (k) => { const d = await k.dif("antes", "depois", 30); k.certo(caixaPerto(d.caixa, [240, 260, 340, 360], 4), `não se agarrou ao quadrado: ${d.caixa}`); },
    extra: async (k) => { await k.opcoes({ alcance: 20, contraste: 30, frequencia: 80 }); await k.clicar(240, 260); for (const [x, y] of [[338, 266], [334, 362], [246, 354]]) await k.ir(x, y, 8); await k.tecla("Enter"); const s = (await k.doc()).seleccao; k.certo(s && caixaPerto([s[0], s[1], s[0] + s[2], s[1] + s[3]], [240, 260, 340, 360], 6), `com outro alcance deu ${s}`); },
  },
  sel_objecto: {
    gesto: async (k) => { await k.arrastar([[220, 240], [360, 380]]); await k.tecla("Delete"); },
    confere: async (k) => { const d = await k.dif("antes", "depois", 30); k.certo(caixaPerto(d.caixa, [240, 260, 340, 360], 4), `não achou o quadrado azul: ${d.caixa}`); },
    extra: async (k) => { await k.clicar(120, 120); const s = (await k.doc()).seleccao; k.certo(s && caixaPerto([s[0], s[1], s[0] + s[2], s[1] + s[3]], [60, 60, 180, 180], 4), `com um clique deu ${s}`); await k.arrastar([[220, 240], [360, 380]], { teclas: ["Shift"] }); const t = (await k.doc()).seleccao; k.certo(t[0] + t[2] > 330, "Shift não juntou o segundo"); },
  },
  sel_rapida: {
    gesto: async (k) => { await k.arrastar([[90, 90], [150, 150]]); await k.tecla("Delete"); },
    confere: async (k) => { const d = await k.dif("antes", "depois", 30); k.certo(caixaPerto(d.caixa, [60, 60, 180, 180], 4), `não cresceu até ao contorno: ${d.caixa}`); },
    extra: async (k) => { await k.opcao("tamanho", 20); await k.arrastar([[90, 90], [150, 150]]); await k.arrastar([[290, 290], [300, 320]]); const s = (await k.doc()).seleccao; k.certo(s[0] + s[2] > 330, "o segundo traço não somou"); await k.arrastar([[290, 290], [300, 320]], { teclas: ["Alt"] }); const t = (await k.doc()).seleccao; k.certo(t[0] + t[2] < 200, `Alt não tirou: ${t}`); },
  },
  varinha: {
    gesto: async (k) => { await k.clicar(120, 120); await k.tecla("Delete"); },
    confere: async (k) => { const d = await k.dif("antes", "depois", 30); k.certo(caixaPerto(d.caixa, [60, 60, 180, 180], 2), `escolheu ${d.caixa}`); },
    extra: async (k) => { await k.opcoes({ contiguos: false, tolerancia: 5 }); await k.clicar(382, 172); const s = (await k.doc()).seleccao; k.certo(s && s[2] > 150, `sem «pegado» devia ir à trama toda: ${s}`); await k.opcoes({ contiguos: true }); await k.clicar(382, 172); const t = (await k.doc()).seleccao; k.certo(t[2] <= 12, `«pegado» devia ficar num quadradinho: ${t}`); await k.opcao("tolerancia", 255); await k.clicar(382, 172); k.certo((await k.doc()).seleccao[2] === 600, "a tolerância toda não escolheu tudo"); },
  },
  sel_pincel: {
    gesto: async (k) => { await k.arrastar([[80, 120], [160, 120]]); await k.tecla("Delete"); },
    confere: async (k) => { const d = await k.dif("antes", "depois", 30); k.certo(caixaPerto(d.caixa, [60, 100, 180, 140], 3), `pintou ${d.caixa}`); },
    extra: async (k) => { await k.arrastar([[80, 120], [160, 120]]); await k.arrastar([[120, 90], [120, 150]], { teclas: ["Alt"] }); await k.apagado("b"); k.certo(perto(await k.px("b", 120, 120), ROSA) && !perto(await k.px("b", 80, 120), ROSA), "Alt não tirou"); },
  },
  recortar: {
    gesto: async (k) => { await k.arrastar([[0, 0], [40, 40]]); await k.arrastar([[600, 450], [360, 380]]); await k.tecla("Enter"); },
    confere: async (k) => { const d = await k.doc(); k.certo(d.largura === 320 && d.altura === 340, `ficou ${d.largura}×${d.altura}`); k.certo(perto(await k.px("depois", 80, 80), ROSA), "o que ficou não é o que estava na moldura"); },
    extra: async (k) => {
      await k.opcao("proporcao", "1:1"); await k.tecla("Enter"); let d = await k.doc(); k.certo(d.largura === 450 && d.altura === 450, `1:1 deu ${d.largura}×${d.altura}`);
      await k.desfazer(); await k.escolher("mover"); await k.escolher("recortar"); await k.opcao("proporcao", "");
      await k.carregarEm(".foto-opcoes button", "Endireitar"); await k.arrastar([[100, 100], [400, 160]]);
      k.certo(Math.abs((await k.mesa()).recorte.angulo - 11.3) < 0.4, `endireitar deu ${(await k.mesa()).recorte.angulo}°`); await k.tecla("Escape"); k.certo((await k.mesa()).recorte?.angulo === 0 || !(await k.mesa()).recorte, "Esc não largou o recorte");
      await k.escolher("mover"); await k.escolher("recortar"); await k.arrastar([[600, 450], [660, 510]], { teclas: ["Control"] }); await k.tecla("Enter"); d = await k.doc(); k.certo(d.largura === 660 && d.altura === 510, `para fora deu ${d.largura}×${d.altura}`);
      await k.desfazer(); await k.escolher("mover"); await k.escolher("recortar"); await k.opcao("preencher", true); await k.arrastar([[600, 450], [630, 480]], { teclas: ["Control"] }); await k.tecla("Enter"); await k.tirar("p"); k.certo(perto(await k.px("p", 615, 200), corDaAmostra(590, 200), 30), `a margem não se preencheu: ${await k.px("p", 615, 200)}`);
      await k.desfazer(); await k.forma(300, 60, 60, 60); await k.escolher("recortar"); await k.arrastar([[600, 450], [630, 480]], { teclas: ["Control"] }); await k.tecla("Enter"); k.certo((await k.mesa()).recorte && (await k.js(() => document.body.textContent.includes("camada da fotografia"))), "recusado, devia dizer porquê e deixar a moldura");
      await k.opcoes({ preencher: false, apagar: true }); await k.tecla("Escape");
    },
  },
  recortar_perspectiva: {
    gesto: async (k) => { await k.arrastar([[60, 60], [180, 180]]); await k.arrastar([[180, 60], [340, 60]]); await k.arrastar([[180, 180], [340, 360]]); await k.tecla("Enter"); },
    confere: async (k) => { const d = await k.doc(); k.certo(d.largura !== 600 && d.largura > 100 && d.altura > 100, `ficou ${d.largura}×${d.altura}`); k.certo(perto(await k.px("depois", 4, 4), ROSA), "o canto da moldura não passou a canto da imagem"); k.certo(perto(await k.px("depois", d.largura - 5, d.altura - 6), AZUL, 20), "o canto de baixo não é o do quadrado azul"); },
    extra: async (k) => { await k.arrastar([[60, 60], [180, 180]]); await k.tecla("Escape"); k.certo((await k.doc()).largura === 600 && !(await k.mesa()).perspectiva, "Esc não largou"); },
  },
  moldura: {
    gesto: (k) => k.arrastar([[200, 60], [330, 200]]),
    confere: async (k) => { const c = (await k.doc()).camadas.find((x) => x.moldura); k.certo(c, "não ficou nenhuma moldura"); },
    extra: async (k) => { await k.opcao("forma", "ellipse"); await k.arrastar([[200, 60], [330, 200]]); k.certo((await k.doc()).camadas.some((x) => x.moldura), "a moldura redonda não ficou"); },
    semImagem: true,
  },
  conta_gotas: {
    soVista: true,
    gesto: (k) => k.clicar(120, 120),
    confere: async (k) => { k.certo((await k.mesa()).frente === "#C2185B", `a cor da frente ficou ${(await k.mesa()).frente}`); },
    extra: async (k) => { await k.clicar(290, 310, ["Alt"]); k.certo((await k.mesa()).fundo === "#1E50C8", `Alt devia dar a do fundo: ${(await k.mesa()).fundo}`); await k.opcao("lado", "31"); await k.clicar(470, 210); const f = (await k.mesa()).frente; k.certo(/^#(7F|80|81|82|83|84)/.test(f), `a média da trama deu ${f}`); await k.tecla("d");}, // as cores ficam para o ensaio seguinte

  },
  amostrador: {
    soEstado: async (k) => js2(k, () => document.querySelectorAll(".foto-regua").length),
    gesto: async (k) => { await k.clicar(120, 120); await k.clicar(290, 310); },
    confere: async (k) => { k.certo((await k.js(() => document.querySelectorAll(".foto-numero").length)) === 2, "não se vêem os dois pontos"); },
    extra: async (k) => { await k.clicar(120, 120); await k.clicar(290, 310); await k.clicar(120, 120, ["Alt"]); await k.espera(() => k.js(() => document.querySelectorAll(".foto-numero").length === 1), "Alt não tirou o ponto"); },
  },
  regua: {
    semHistorico: true, // medir não é um passo: «Desfazer» passa por cima dela, como noutros editores
    soEstado: async (k) => (await k.doc()).regua,
    gesto: (k) => k.arrastar([[100, 100], [400, 200]], { teclas: ["Control"] }),
    confere: async (k) => { const t = await k.js(() => document.querySelector(".foto-opcoes").textContent); k.certo(t.includes("316.2 px") && t.includes("-18.4°"), `a medida no ecrã: ${t}`); },
    extra: async (k) => { await k.arrastar([[100, 100], [400, 130]], { teclas: ["Shift"] }); const r = (await k.doc()).regua; k.certo(Math.abs(r.end[1] - 100) < 0.01, `Shift não prendeu: ${r.end}`); await k.arrastar([[100, 200], [400, 260]], { teclas: ["Control"] }); await k.tirar("a"); await k.carregarEm(".foto-opcoes button", "Endireitar a camada por aqui"); await k.tirar("b"); k.certo((await k.dif("a", "b")).n > 5, "endireitar não rodou a camada"); await k.arrastar([[100, 200], [400, 260]]); await k.carregarEm(".foto-opcoes button", "Limpar"); await k.sossego(); k.certo(!(await k.doc()).regua, "limpar não tirou a régua"); },
  },
  nota: {
    soEstado: async (k) => (await k.doc()).notas,
    gesto: async (k) => { await k.clicar(300, 100); await k.espera(() => k.ha(".foto-nota-folha textarea"), "a nota não abriu"); await k.carregarEm(".foto-nota-folha textarea"); await k.mao.escrever("rever a cor"); await k.carregarEm(".foto-nota-folha button", "Fechar"); await k.sossego(); },
    confere: async (k) => { const n = (await k.doc()).notas; k.certo(n.length === 1 && n[0].text === "rever a cor", `ficou ${JSON.stringify(n)}`); },
    extra: async (k) => { await k.clicar(300, 100); await k.espera(() => k.ha(".foto-nota-folha"), "a nota não abriu"); await k.carregarEm(".foto-nota-folha textarea"); await k.mao.escrever("com Esc"); await k.tecla("Escape"); k.certo((await k.doc()).notas[0].text === "com Esc" && !(await k.ha(".foto-nota-folha")), "Esc perdeu o que estava escrito"); await k.carregarEm(".foto-nota button"); await k.carregarEm(".foto-nota-folha button", "Apagar"); await k.sossego(); k.certo(!(await k.doc()).notas.length, "não apagou a nota"); },
  },
  contagem: {
    soEstado: async (k) => (await k.doc()).contagem,
    gesto: async (k) => { for (const p of [[100, 100], [200, 100], [300, 100]]) await k.clicar(...p); },
    confere: async (k) => { k.certo((await k.js(() => document.querySelector(".foto-opcoes").textContent)).includes("3 contados"), "o total não está no ecrã"); },
    extra: async (k) => { for (const p of [[100, 100], [200, 100]]) await k.clicar(...p); await k.clicar(100, 100, ["Alt"]); k.certo((await k.doc()).contagem.length === 1, "Alt não tirou"); await k.carregarEm(".foto-opcoes button", "Limpar"); await k.sossego(); k.certo(!(await k.doc()).contagem.length, "não limpou"); },
  },
  corrigir: {
    gesto: async (k) => { await k.opcao("tamanho", 34); await k.arrastar([[418, 90], [422, 90]]); },
    confere: async (k) => { const c = await k.px("depois", 420, 90); k.certo(perto(c, corDaAmostra(420, 130), 14), `a pinta não desapareceu: ${c}`); },
    extra: async (k) => { for (const tipo of ["createTexture", "proximityMatch"]) { await k.opcoes({ tamanho: 34, tipo }); await k.arrastar([[418, 90], [422, 90]]); await k.tirar("a"); k.certo(luz(await k.px("a", 420, 90)) > 150, `${tipo} não corrigiu`); await k.desfazer(); } },
  },
  remover: {
    gesto: async (k) => { await k.opcao("tamanho", 34); await k.arrastar([[418, 90], [422, 90]]); },
    confere: async (k) => { const c = await k.px("depois", 420, 90); k.certo(perto(c, corDaAmostra(420, 130), 16), `a pinta não desapareceu: ${c}`); },
    extra: async (k) => { await k.opcao("tamanho", 8); await k.arrastar([[395, 65], [445, 65], [445, 115], [395, 115], [395, 65]]); await k.tirar("a"); k.certo(luz(await k.px("a", 420, 90)) > 150, "contornar não tirou o que está dentro"); },
  },
  corrigir_fonte: {
    gesto: async (k) => { await k.opcao("tamanho", 34); await k.clicar(500, 90, ["Alt"]); await k.arrastar([[418, 90], [422, 90]]); },
    confere: async (k) => { const c = await k.px("depois", 420, 90); k.certo(luz(c) > 150, `a pinta não foi tapada: ${c}`); },
    extra: async (k) => { await k.arrastar([[418, 90], [422, 90]]); k.certo(await k.ha(".foto-recado"), "sem origem escolhida devia avisar"); await k.opcoes({ tamanho: 34, modo: "replace" }); await k.clicar(120, 120, ["Alt"]); await k.arrastar([[500, 60], [504, 60]]); await k.tirar("a"); k.certo(perto(await k.px("a", 502, 60), ROSA, 30), "«Substituir» não trouxe o que estava na origem"); },
  },
  remendo: {
    gesto: async (k) => { await k.arrastar([[400, 70], [440, 70], [440, 110], [400, 110], [400, 72]]); await k.arrastar([[420, 90], [500, 90]]); },
    confere: async (k) => { k.certo(luz(await k.px("depois", 420, 90)) > 170, `a pinta não foi remendada: ${await k.px("depois", 420, 90)}`); },
    extra: async (k) => { await k.opcao("sentido", "destination"); await k.arrastar([[400, 70], [440, 70], [440, 110], [400, 110], [400, 72]]); await k.arrastar([[420, 90], [500, 90]]); await k.tirar("a"); k.certo(luz(await k.px("a", 500, 90)) < 120, "ao contrário, a pinta devia ir para o destino"); },
  },
  mover_conteudo: {
    gesto: async (k) => { await k.arrastar([[230, 250], [350, 250], [350, 370], [230, 370], [230, 252]]); await k.arrastar([[290, 310], [130, 310]]); },
    confere: async (k) => { k.certo(perto(await k.px("depois", 130, 310), AZUL, 30), "o quadrado não chegou ao sítio"); k.certo(!perto(await k.px("depois", 290, 310), AZUL, 60), "o sítio de onde saiu não se preencheu"); },
    extra: async (k) => { await k.opcao("acto", "extend"); await k.arrastar([[230, 250], [350, 250], [350, 370], [230, 370], [230, 252]]); await k.arrastar([[290, 310], [130, 310]]); await k.tirar("a"); k.certo(perto(await k.px("a", 290, 310), AZUL, 30) && perto(await k.px("a", 130, 310), AZUL, 30), "«Estender» devia ficar nos dois sítios"); },
  },
  olhos_vermelhos: {
    gesto: (k) => k.clicar(470, 330),
    confere: async (k) => { const c = await k.px("depois", 470, 330); k.certo(c[0] - Math.max(c[1], c[2]) < 40, `continua vermelho: ${c}`); k.certo(perto(await k.px("depois", 440, 330), [245, 245, 245], 6), "mexeu no branco do olho"); },
    extra: async (k) => { await k.opcoes({ escurecer: 100 }); await k.clicar(470, 330); await k.tirar("a"); const c = luz(await k.px("a", 470, 330)); await k.desfazer(); await k.opcoes({ escurecer: 0 }); await k.clicar(470, 330); await k.tirar("b"); k.certo(luz(await k.px("b", 470, 330)) > c, "«Escurecer» não faz diferença"); },
  },
  pincel: {
    gesto: async (k) => { await k.corDaFrente("#00A060"); await k.arrastar([[220, 60], [340, 60], [340, 200]]); },
    confere: async (k) => { for (const p of [[280, 60], [340, 130]]) k.certo(perto(await k.px("depois", ...p), [0, 160, 96], 8), `em ${p} não há tinta`); k.certo(perto(await k.px("depois", 280, 130), await k.px("antes", 280, 130), 2), "pintou onde não se passou"); },
    extra: async (k) => {
      await k.corDaFrente("#000000"); await k.opcoes({ tamanho: 20, dureza: 100, opacidade: 50 }); await k.arrastar([[220, 100], [340, 130]], { teclas: ["Shift"] }); await k.tirar("a");
      const c = luz(await k.px("a", 280, 100)); k.certo(c > 80 && c < 140, `a 50% e a direito deu ${c}`);
      await k.opcoes({ opacidade: 100, simetria: "vertical" }); await k.arrastar([[60, 300], [160, 300]]); await k.tirar("b"); k.certo(luz(await k.px("b", 490, 300)) < 30, "a simetria não pintou do outro lado"); await k.opcao("simetria", "");
      await k.opcoes({ preset: "Chalk", tamanho: 40 }); await k.tirar("c0"); await k.arrastar([[220, 420], [380, 420]]); await k.tirar("c"); k.certo((await k.dif("c0", "c", 20)).n > 0.4, "o giz não pintou"); await k.opcoes({ preset: "", tamanho: 20 });
      await k.clicar(290, 310, ["Alt"]); k.certo((await k.mesa()).frente === "#1E50C8", "Alt não apanhou a cor");
      const t = Number((await k.mesa()).valores.pincel.tamanho); await k.tecla("]"); k.certo((await k.mesa()).valores.pincel.tamanho > t, "«]» não aumenta");
      await k.opcao("tamanho", 40); await k.js(() => document.querySelector('[data-opcao="tamanho"] input[type=range]').focus()); await k.tecla("ArrowRight"); k.certo((await k.mesa()).valores.pincel.tamanho === 41, "a seta na barra não andou um"); await k.clicar(560, 20); await k.desfazer();
      await k.tecla("5"); k.certo((await k.mesa()).valores.pincel.opacidade === 50, "«5» não põe 50%");
      await k.opcoes({ opacidade: 100, tamanho: 12 }); await k.clicar(400, 300); await k.clicar(560, 440, ["Shift"]); await k.tirar("d"); k.certo(perto(await k.px("d", 480, 370), AZUL, 12), "Shift e carregar não ligou os dois pontos");
    },
  },
  lapis: {
    gesto: async (k) => { await k.corDaFrente("#000000"); await k.opcao("tamanho", 6); await k.arrastar([[220, 60], [340, 60]]); },
    confere: async (k) => { k.certo(luz(await k.px("depois", 280, 60)) < 10, "não riscou"); },
    extra: async (k) => { await k.corDaFrente("#000000"); await k.opcoes({ tamanho: 12 }); await k.arrastar([[220, 60], [340, 60]]); await k.opcoes({ apagarSozinho: true }); await k.arrastar([[260, 60], [300, 60]]); await k.tirar("a"); k.certo(luz(await k.px("a", 280, 60)) > 245, `«Apagar sozinho» não pôs a cor do fundo: ${await k.px("a", 280, 60)}`); },
  },
  substituir_cor: {
    gesto: async (k) => { await k.corDaFrente("#00A060"); await k.arrastar([[90, 120], [150, 120]]); },
    confere: async (k) => { const c = await k.px("depois", 120, 120); k.certo(c[1] > c[0] && c[1] > c[2], `não ficou verde: ${c}`); k.certo(Math.abs(luz(c) - luz(ROSA)) < 40, "mudou também a luz"); },
    extra: async (k) => { await k.corDaFrente("#00A060"); await k.opcoes({ recolher: "once", limites: "contiguous", tolerancia: 20, tamanho: 80 }); await k.arrastar([[150, 120], [200, 120]]); await k.tirar("a"); k.certo(perto(await k.px("a", 200, 120), corDaAmostra(200, 120), 6), "com «a do primeiro ponto» não devia mexer no fundo"); },
  },
  misturador: {
    gesto: async (k) => { await k.corDaFrente("#000000"); await k.arrastar([[120, 120], [260, 120]]); },
    confere: async (k) => { k.certo((await k.dif("antes", "depois")).n > 0.5, "não pintou"); const c = await k.px("depois", 200, 120); k.certo(!perto(c, corDaAmostra(200, 120), 12), `não arrastou tinta: ${c}`); },
    extra: async (k) => { await k.corDaFrente("#000000"); await k.opcoes({ molhado: 0, mistura: 0, carga: 100 }); await k.arrastar([[220, 60], [340, 60]]); await k.tirar("a"); k.certo(luz(await k.px("a", 280, 60)) < 60, `a seco devia ser quase só a cor: ${await k.px("a", 280, 60)}`); },
  },
  clonar: {
    gesto: async (k) => { await k.clicar(120, 120, ["Alt"]); await k.arrastar([[460, 60], [500, 60]]); },
    confere: async (k) => { k.certo(perto(await k.px("depois", 480, 60), ROSA, 10), "não copiou da origem"); },
    extra: async (k) => {
      await k.arrastar([[460, 60], [500, 60]]); k.certo(await k.ha(".foto-recado"), "sem origem escolhida devia avisar");
      await k.opcoes({ tamanho: 20, dureza: 100 }); await k.clicar(120, 120, ["Alt"]); await k.arrastar([[460, 60], [480, 60]]); await k.arrastar([[460, 140], [480, 140]]); await k.tirar("a"); k.certo(!perto(await k.px("a", 470, 140), ROSA, 30), "alinhado, a origem anda com o rato");
      await k.opcao("alinhado", false); await k.clicar(120, 120, ["Alt"]); await k.arrastar([[460, 60], [480, 60]]); await k.arrastar([[460, 140], [480, 140]]); await k.tirar("b"); k.certo(perto(await k.px("b", 470, 140), ROSA, 12), "sem alinhar, cada traço começa na origem");
      await k.opcao("alinhado", true); await k.arrastar([[300, 60], [320, 60]]); await k.opcao("alinhado", false); await k.arrastar([[300, 140], [320, 140]]); await k.tirar("c"); k.certo(perto(await k.px("c", 310, 140), ROSA, 12), "desligar o alinhar devia voltar à origem marcada");
      const modos = await k.lista("modo"); k.certo(!modos.includes("clear") && modos.length > 20, "o carimbo não tem o que limpar");
    },
  },
  carimbo_padrao: {
    gesto: (k) => k.arrastar([[220, 60], [340, 60]]),
    confere: async (k) => { k.certo((await k.dif("antes", "depois", 20)).n > 0.5, "o padrão não apareceu"); },
    extra: async (k) => { await k.opcoes({ padrao: "Bricks", escala: 200 }); await k.arrastar([[220, 60], [340, 60]]); await k.tirar("a"); await k.desfazer(); await k.opcoes({ padrao: "Dots" }); await k.arrastar([[220, 60], [340, 60]]); await k.tirar("b"); k.certo((await k.dif("a", "b", 20)).n > 0.2, "os padrões saem iguais"); },
  },
  pincel_historico: {
    preparar: async (k) => { await k.arrastar([[60, 60], [180, 180]], {}); },
    comecaEm: "sel_rect", antesDoGesto: async (k) => { await k.tecla("Delete"); await k.tecla("d", ["Control"]); },
    gesto: (k) => k.arrastar([[90, 120], [150, 120]]),
    confere: async (k) => { k.certo(!perto(await k.px("antes", 120, 120), ROSA) && perto(await k.px("depois", 120, 120), ROSA, 8), "não voltou ao que estava ao abrir"); },
    extra: async (k) => { await k.escolher("sel_rect"); await k.arrastar([[60, 60], [180, 180]]); await k.tecla("Delete"); await k.tecla("d", ["Control"]); await k.escolher("pincel_historico"); await k.opcao("opacidade", 50); await k.arrastar([[90, 120], [150, 120]]); await k.tirar("a"); const c = await k.px("a", 120, 120); k.certo(!perto(c, ROSA, 20) && luz(c) < 220, `a 50% deu ${c}`); },
  },
  pincel_artistico: {
    gesto: (k) => k.arrastar([[400, 210], [540, 210]]),
    confere: async (k) => { k.certo((await k.dif("antes", "depois")).n > 0.3, "não pintou"); },
    extra: async (k) => { await k.opcoes({ estilo: "looseLong", tamanho: 25, area: 100 }); await k.tirar("a"); await k.arrastar([[400, 210], [540, 210]]); await k.tirar("b"); k.certo((await k.dif("a", "b")).n > 0.3, "com outro estilo não pintou"); },
  },
  borracha: {
    preparar: (k) => k.forma(200, 40, 160, 160), comecaEm: "f_rect", camadaDeImagem: true,
    gesto: (k) => k.arrastar([[240, 120], [320, 120]]),
    confere: async (k) => { k.certo(perto(await k.px("depois", 280, 120), corDaAmostra(280, 120), 4), `não apagou até à fotografia: ${await k.px("depois", 280, 120)}`); },
    extra: async (k) => { await k.opcoes({ ponta: "bloco", tamanho: 40 }); await k.arrastar([[90, 120], [150, 120]]); await k.tirar("a"); k.certo(!perto(await k.px("a", 120, 120), ROSA), "em bloco não apagou"); await k.desfazer(); await k.arrastar([[90, 120], [150, 120]]); await k.opcoes({ ponta: "pincel", paraHistorico: true }); await k.arrastar([[90, 120], [150, 120]]); await k.tirar("b"); k.certo(perto(await k.px("b", 120, 120), ROSA, 8), "«Voltar ao que estava» não voltou"); },
  },
  borracha_fundo: {
    gesto: async (k) => { await k.opcoes({ tolerancia: 20, tamanho: 80 }); await k.arrastar([[200, 120], [200, 150]]); },
    confere: async (k) => { k.certo(perto(await k.px("depois", 172, 130), ROSA, 10), "comeu o quadrado"); const c = await k.px("depois", 200, 130); k.certo(!perto(c, corDaAmostra(200, 130), 1) || c[3] < 250, `não apagou o fundo: ${c}`); },
    extra: async (k) => { await k.opcoes({ tolerancia: 100, tamanho: 80 }); await k.arrastar([[200, 120], [200, 150]]); await k.tirar("a"); k.certo(!perto(await k.px("a", 172, 130), ROSA, 10), "com a tolerância toda devia ir também ao quadrado"); },
  },
  borracha_magica: {
    gesto: (k) => k.clicar(120, 120),
    confere: async (k) => { const d = await k.dif("antes", "depois", 30); k.certo(caixaPerto(d.caixa, [60, 60, 180, 180], 2), `apagou ${d.caixa}`); },
    extra: async (k) => { await k.opcao("opacidade", 50); await k.clicar(120, 120); await k.tirar("a"); const c = await k.px("a", 120, 120); k.certo(!perto(c, ROSA, 20), `a 50% deu ${c}`); },
  },
  gradiente: {
    gesto: async (k) => { await k.tecla("d"); await k.arrastar([[0, 200], [600, 200]], { teclas: ["Shift"] }); },
    confere: async (k) => { const [a, b, c] = [luz(await k.px("depois", 10, 200)), luz(await k.px("depois", 300, 200)), luz(await k.px("depois", 590, 200))]; k.certo(a < 20 && b > 80 && b < 175 && c > 235, `da esquerda para a direita: ${a}, ${b}, ${c}`); },
    extra: async (k) => {
      await k.tecla("d"); await k.opcoes({ estilo: "radial", inverter: true }); await k.arrastar([[300, 225], [300, 25]]); await k.tirar("a"); k.certo(luz(await k.px("a", 300, 225)) > 235 && luz(await k.px("a", 300, 30)) < 30, "radial ao contrário: claro ao centro");
      await k.opcoes({ estilo: "linear", inverter: false, degrade: "Red_01" }); await k.arrastar([[0, 200], [600, 200]]); await k.tirar("b"); const c = await k.px("b", 300, 200); k.certo(c[0] > c[2] && c[0] - Math.min(c[1], c[2]) > 20, `o degradê da biblioteca não é vermelho: ${c}`);
    },
  },
  balde: {
    gesto: async (k) => { await k.corDaFrente("#00A060"); await k.clicar(120, 120); },
    confere: async (k) => { const d = await k.dif("antes", "depois", 20); k.certo(caixaPerto(d.caixa, [60, 60, 180, 180], 2) && perto(await k.px("depois", 120, 120), [0, 160, 96], 4), `encheu ${d.caixa}`); },
    extra: async (k) => { await k.opcoes({ com: "pattern", padrao: "Checkerboard" }); await k.clicar(290, 310); await k.tirar("a"); await k.tirar("b"); const c = new Set(); for (let x = 250; x < 330; x += 4) c.add(luz(await k.px("a", x, 300)) > 230); k.certo(c.size === 2, "o padrão não encheu"); },
  },
  desfocar: {
    gesto: async (k) => { await k.opcoes({ forca: 100 }); await k.arrastar([[400, 210], [540, 210], [400, 210], [540, 210]]); },
    confere: async (k) => { const v = await contraste(k, "depois"), w = await contraste(k, "antes"); k.certo(v < w * 0.8, `o contraste passou de ${w} a ${v}`); },
    extra: async (k) => { await k.opcoes({ forca: 100, modo: "darken" }); await k.tirar("a"); await k.arrastar([[400, 210], [540, 210], [400, 210]]); await k.tirar("b"); k.certo((await k.dif("a", "b", 2)).n > 0.1, "em «escurecer» não fez nada"); },
  },
  nitidez: {
    gesto: async (k) => { await k.opcoes({ forca: 100 }); await k.arrastar([[400, 210], [540, 210], [400, 210]]); },
    confere: async (k) => { const v = await contraste(k, "depois"), w = await contraste(k, "antes"); k.certo(v > w * 1.05, `o contraste passou de ${w} a ${v}`); },
    extra: async (k) => { await k.opcoes({ forca: 100, proteger: false }); await k.tirar("a"); await k.arrastar([[400, 210], [540, 210], [400, 210]]); await k.tirar("b"); k.certo((await k.dif("a", "b", 2)).n > 0.1, "sem proteger não fez nada"); },
  },
  dedo: {
    gesto: async (k) => { await k.opcoes({ forca: 90 }); await k.arrastar([[160, 120], [230, 120]]); },
    confere: async (k) => { const c = await k.px("depois", 195, 120); k.certo(!perto(c, corDaAmostra(195, 120), 15), `não arrastou a cor: ${c}`); },
    extra: async (k) => { await k.tecla("d"); await k.opcoes({ comTinta: true, forca: 90 }); await k.arrastar([[220, 60], [300, 60]]); await k.tirar("a"); k.certo(luz(await k.px("a", 235, 60)) < 150, "com tinta devia começar na cor da frente"); },
  },
  subexpor: {
    gesto: async (k) => { await k.opcoes({ exposicao: 100 }); await k.arrastar([[400, 210], [540, 210]]); },
    confere: async (k) => { k.certo((await media(k, "depois")) > (await media(k, "antes")) + 6, "não clareou"); },
    extra: async (k) => { await k.opcoes({ exposicao: 100 }); await k.tirar("a"); await k.arrastar([[400, 210], [540, 210]], { teclas: ["Alt"] }); await k.tirar("b"); k.certo((await media(k, "b")) < (await media(k, "a")) - 6, "Alt não escureceu"); await k.opcao("zona", "shadows"); await k.arrastar([[400, 210], [540, 210]]); },
  },
  sobreexpor: {
    gesto: async (k) => { await k.opcoes({ exposicao: 100 }); await k.arrastar([[400, 210], [540, 210]]); },
    confere: async (k) => { k.certo((await media(k, "depois")) < (await media(k, "antes")) - 6, "não escureceu"); },
    extra: async (k) => { await k.opcoes({ exposicao: 100 }); await k.tirar("a"); await k.arrastar([[400, 210], [540, 210]], { teclas: ["Alt"] }); await k.tirar("b"); k.certo((await media(k, "b")) > (await media(k, "a")) + 6, "Alt não clareou"); },
  },
  esponja: {
    gesto: async (k) => { await k.opcoes({ fluxo: 100 }); await k.arrastar([[90, 120], [150, 120], [90, 120]]); },
    confere: async (k) => { const s = (c) => Math.max(...c.slice(0, 3)) - Math.min(...c.slice(0, 3)); k.certo(s(await k.px("depois", 120, 120)) < s(ROSA) - 15, `a cor ficou ${await k.px("depois", 120, 120)}`); },
    extra: async (k) => { const s = (c) => Math.max(...c.slice(0, 3)) - Math.min(...c.slice(0, 3)); await k.opcoes({ acto: "saturate", fluxo: 100, vivacidade: false }); await k.tirar("a"); await k.arrastar([[220, 60], [340, 60], [220, 60]]); await k.tirar("b"); k.certo(s(await k.px("b", 280, 60)) > s(await k.px("a", 280, 60)) + 3, "«Dar cor» não deu cor"); },
  },
  caneta: {
    gesto: async (k) => { await k.opcao("fazer", "forma"); for (const p of [[220, 60], [340, 60], [340, 200]]) await k.clicar(...p); await k.clicar(220, 60); },
    confere: async (k) => { const c = (await k.doc()).camadas[0]; k.certo(c.tipo === "forma", "não ficou uma forma"); k.certo(!perto(await k.px("depois", 320, 90), await k.px("antes", 320, 90), 20) && perto(await k.px("depois", 240, 180), await k.px("antes", 240, 180), 3), "o triângulo não está onde se clicou"); },
    extra: async (k) => {
      await k.opcao("fazer", "caminho"); await k.arrastar([[220, 200], [260, 120]]); await k.arrastar([[360, 200], [400, 280]]); await k.tecla("Enter");
      const c = await k.js(() => document.querySelector(".foto-tracado")?.getAttribute("d") ?? ""); k.certo(/C/i.test(c), `arrastar não fez curva: ${c}`);
      k.certo((await k.doc()).caminhoDeTrabalho, "o caminho não ficou"); await k.carregarEm(".foto-opcoes button", "Fazer selecção"); await k.sossego(); k.certo((await k.doc()).seleccao, "o caminho não deu selecção"); await k.carregarEm(".foto-opcoes button", "Fazer forma"); await k.sossego(); k.certo((await k.doc()).camadas.length === 2, "o caminho não deu forma");
    },
  },
  caneta_livre: {
    gesto: async (k) => { await k.opcao("fazer", "forma"); await k.arrastar([[220, 60], [340, 60], [340, 200], [220, 200], [220, 62]]); },
    confere: async (k) => { k.certo((await k.doc()).camadas[0].tipo === "forma" && !perto(await k.px("depois", 280, 130), await k.px("antes", 280, 130), 20), "o risco não fechou numa forma"); const d = await k.dif("antes", "depois", 20); k.certo(caixaPerto(d.caixa, [220, 60, 340, 200], 4) && !perto(await k.px("depois", 225, 65), corDaAmostra(225, 65), 20), `os bicos do risco não ficaram: ${d.caixa}`); },
    extra: async (k) => { await k.opcoes({ fazer: "caminho", ajuste: 8 }); await k.arrastar([[220, 60], [300, 90], [380, 60]]); k.certo((await k.doc()).caminhoDeTrabalho, "o caminho não ficou"); },
  },
  caneta_curva: {
    gesto: async (k) => { await k.opcao("fazer", "forma"); for (const p of [[280, 60], [340, 130], [280, 200], [220, 130]]) await k.clicar(...p); await k.clicar(280, 60); },
    confere: async (k) => { k.certo((await k.doc()).camadas[0].tipo === "forma" && !perto(await k.px("depois", 318, 88), await k.px("antes", 318, 88), 20), "a curva não passa por fora dos cantos"); },
    extra: async (k) => { await k.opcao("fazer", "caminho"); for (const p of [[280, 60], [340, 130]]) await k.clicar(...p); await k.clicar(280, 200, ["Alt"]); await k.tecla("Enter"); k.certo((await k.doc()).caminhoDeTrabalho, "o caminho não ficou"); },
  },
  ancora_mais: { ...comCaminho(), gesto: (k) => k.clicar(280, 60), confere: async (k) => { k.certo((await nos(k)) === 5, `ficaram ${await nos(k)} pontos`); } },
  ancora_menos: { ...comCaminho(), gesto: (k) => k.clicar(220, 60), confere: async (k) => { k.certo((await nos(k)) === 3, `ficaram ${await nos(k)} pontos`); } },
  ancora_converter: {
    ...comCaminho(),
    gesto: (k) => k.arrastar([[220, 60], [260, 20]], { teclas: ["Control"] }),
    confere: async (k) => { k.certo(await curvo(k), "o canto não ficou curvo"); },
    extra: async (k) => { await k.escolher("f_rect"); await k.opcao("fazer", "caminho"); await k.arrastar([[220, 60], [340, 200]]); await k.escolher("ancora_converter"); await k.arrastar([[220, 60], [260, 20]], { teclas: ["Control"] }); await k.clicar(220, 60); k.certo(!(await curvo(k)), "carregar não voltou a pôr o canto"); },
  },
  sel_caminho: {
    ...comCaminho(),
    gesto: (k) => k.arrastar([[280, 130], [380, 160]]),
    confere: async (k) => { const c = await caixaDoCaminho(k); k.certo(caixaPerto(c, [320, 90, 440, 230], 3), `o caminho ficou em ${c}`); },
    extra: async (k) => { await k.escolher("f_rect"); await k.opcao("fazer", "caminho"); await k.arrastar([[220, 60], [340, 200]]); await k.escolher("sel_caminho"); await k.clicar(280, 130); await k.tecla("Delete"); k.certo(!(await k.doc()).caminhoDeTrabalho, "Delete não tirou o caminho"); },
  },
  sel_directa: {
    ...comCaminho(),
    gesto: (k) => k.arrastar([[340, 200], [400, 260]]),
    confere: async (k) => { const c = await caixaDoCaminho(k); k.certo(caixaPerto(c, [220, 60, 400, 260], 3), `o ponto não foi: ${c}`); },
    extra: async (k) => {
      await k.forma(220, 60, 120, 140); await k.tirar("a"); await k.escolher("sel_directa"); await k.arrastar([[340, 200], [400, 260]]); await k.tirar("b"); k.certo((await k.dif("a", "b")).n > 0.5, "mexer num ponto de uma camada de forma não mudou a imagem");
      await k.arrastar([[200, 40], [240, 220]]); k.certo((await k.js(() => document.querySelectorAll(".foto-ancora.escolhida").length)) === 2, "a área não apanhou os dois pontos");
    },
  },
  texto: {
    gesto: async (k) => { await k.clicar(200, 220); await escreverNoPainel(k, "Olá"); },
    confere: async (k) => { const c = (await k.doc()).camadas[0]; k.certo(c.tipo === "texto" && c.nome === "Olá", `ficou ${c.tipo} «${c.nome}»`); k.certo((await k.dif("antes", "depois", 40)).n > 0.2, "o texto não se vê"); },
    extra: async (k) => {
      await k.opcoes({ tamanhoLetra: 60, peso: 400, alinhar: "center" }); await k.arrastar([[200, 40], [560, 160]]); await escreverNoPainel(k, "um texto numa caixa que dobra"); const c = (await k.doc()).camadas[0]; k.certo(c.limites[3] > 90, `na caixa devia dobrar: ${c.limites}`);
      await k.escolher("caneta"); await k.opcao("fazer", "caminho"); await k.arrastar([[60, 420], [120, 340]]); await k.arrastar([[380, 420], [440, 440]]); await k.tecla("Enter"); await k.escolher("texto"); await k.opcoes({ tamanhoLetra: 30 }); await k.clicar(70, 407); await escreverNoPainel(k, "a seguir a linha"); const d = (await k.doc()).camadas[0]; k.certo(d.limites[3] > 40, `o texto não seguiu o caminho: ${d.limites}`);
    },
  },
  texto_vertical: {
    gesto: async (k) => { await k.clicar(300, 60); await escreverNoPainel(k, "ABC"); },
    confere: async (k) => { const c = (await k.doc()).camadas[0]; k.certo(c.tipo === "texto" && c.limites[3] > c.limites[2] * 1.5, `não está ao alto: ${c.limites}`); },
  },
  texto_mascara: {
    gesto: async (k) => { await k.opcao("tamanhoLetra", 120); await k.clicar(150, 220); await escreverNoPainel(k, "OK"); await k.carregarEm(".foto-opcoes button", "Aplicar"); await k.sossego(); await k.tecla("Delete"); },
    confere: async (k) => { const d = await k.doc(); k.certo(d.camadas.length === 1, "a camada de texto devia ter saído"); k.certo((await k.dif("antes", "depois")).n > 0.5, "o apagado não tem a forma do texto"); },
    extra: async (k) => { await k.clicar(150, 220); await k.tecla("Escape"); k.certo((await k.doc()).camadas.length === 1 && !(await k.mesa()).textoParaSeleccao, "Esc não largou"); await k.clicar(150, 220); await escreverNoPainel(k, "A"); await k.clicar(400, 100); k.certo((await k.doc()).camadas.length === 1 && (await k.doc()).seleccao, "carregar fora devia acabar o texto, sem deixar camadas"); },
  },
  texto_mascara_vertical: {
    gesto: async (k) => { await k.opcao("tamanhoLetra", 90); await k.clicar(300, 60); await escreverNoPainel(k, "AB"); await k.carregarEm(".foto-opcoes button", "Aplicar"); await k.sossego(); await k.tecla("Delete"); },
    confere: async (k) => { const s = (await k.doc()).seleccao; k.certo(s && s[3] > s[2], `a selecção não está ao alto: ${s}`); k.certo((await k.dif("antes", "depois")).n > 0.3, "não apagou"); },
  },
  f_rect: {
    gesto: async (k) => { await k.opcao("fazer", "forma"); await k.arrastar([[220, 60], [340, 200]]); },
    confere: async (k) => { const d = await k.dif("antes", "depois", 20); k.certo(caixaPerto(d.caixa, [220, 60, 340, 200], 2), `ficou em ${d.caixa}`); },
    extra: async (k) => {
      await k.opcoes({ fazer: "forma", cantos: 30, contorno: 10, encher: "frente" }); await k.arrastar([[220, 60], [340, 200]]); await k.tirar("a"); k.certo(perto(await k.px("a", 222, 62), corDaAmostra(222, 62), 6) && perto(await k.px("a", 280, 64), [255, 255, 255], 6), `cantos e contorno: ${await k.px("a", 222, 62)} / ${await k.px("a", 280, 64)}`);
      await k.opcoes({ operacao: "subtract", cantos: 0, contorno: 0 }); await k.arrastar([[250, 100], [310, 160]]); await k.tirar("b"); k.certo((await k.doc()).camadas.length === 2 && perto(await k.px("b", 280, 130), corDaAmostra(280, 130), 6), "«Tirar» não furou a forma");
      await k.opcoes({ operacao: "nova", fazer: "pixeis" }); await k.arrastar([[400, 60], [500, 100]], { teclas: ["Shift"] }); const c = (await k.doc()).camadas[0]; k.certo(c.tipo === "pixeis" && Math.abs(c.limites[2] - c.limites[3]) <= 1, `em imagem e com Shift: ${c.tipo} ${c.limites}`);
    },
  },
  f_elipse: { gesto: (k) => k.arrastar([[220, 60], [340, 200]]), confere: async (k) => { const d = await k.dif("antes", "depois", 20); k.certo(caixaPerto(d.caixa, [220, 60, 340, 200], 2) && perto(await k.px("depois", 224, 64), corDaAmostra(224, 64), 6), `ficou em ${d.caixa}`); }, extra: async (k) => { await k.arrastar([[280, 130], [320, 170]], { teclas: ["Alt"] }); await k.sossego(); const c = (await k.doc()).camadas[0].limites; k.certo(caixaPerto([c[0], c[1], c[0] + c[2], c[1] + c[3]], [240, 90, 320, 170], 2), `Alt não abriu do centro: ${c}`); } },
  f_triangulo: { gesto: (k) => k.arrastar([[220, 60], [340, 200]]), confere: async (k) => { k.certo(perto(await k.px("depois", 230, 70), corDaAmostra(230, 70), 6) && !perto(await k.px("depois", 280, 170), corDaAmostra(280, 170), 20), "não é um triângulo"); }, extra: async (k) => { await k.opcao("cantos", 30); await k.arrastar([[220, 60], [340, 200]]); await k.tirar("a"); k.certo(perto(await k.px("a", 280, 64), corDaAmostra(280, 64), 6), "o bico não ficou redondo"); } },
  f_poligono: { gesto: (k) => k.arrastar([[220, 60], [340, 180]]), confere: async (k) => { k.certo(!perto(await k.px("depois", 280, 120), corDaAmostra(280, 120), 20) && perto(await k.px("depois", 223, 63), corDaAmostra(223, 63), 6), "não é um polígono"); }, extra: async (k) => { await k.opcao("lados", 3); await k.arrastar([[220, 60], [340, 180]]); await k.tirar("a"); k.certo(perto(await k.px("a", 232, 76), corDaAmostra(232, 76), 6), "com 3 lados devia ser um triângulo"); } },
  f_estrela: { gesto: (k) => k.arrastar([[220, 60], [340, 180]]), confere: async (k) => { k.certo(!perto(await k.px("depois", 280, 120), corDaAmostra(280, 120), 20) && perto(await k.px("depois", 245, 75), corDaAmostra(245, 75), 6), "não é uma estrela"); }, extra: async (k) => { await k.opcoes({ lados: 8, miolo: 90 }); await k.arrastar([[220, 60], [340, 180]]); await k.tirar("a"); k.certo(!perto(await k.px("a", 245, 85), corDaAmostra(245, 85), 20), "miolo e pontas não contam"); } },
  f_linha: { gesto: (k) => k.arrastar([[220, 60], [340, 60]]), confere: async (k) => { const d = await k.dif("antes", "depois", 20); k.certo(caixaPerto(d.caixa, [220, 56, 340, 64], 2), `ficou em ${d.caixa}`); }, extra: async (k) => { await k.opcoes({ espessura: 10, setaFim: true }); await k.arrastar([[220, 130], [340, 150]], { teclas: ["Shift"] }); const c = (await k.doc()).camadas[0].limites; k.certo(c[3] > 20 && Math.abs(c[1] + c[3] / 2 - 130) < 3, `seta a direito: ${c}`); } },
  f_personalizada: { gesto: (k) => k.arrastar([[220, 60], [340, 180]]), confere: async (k) => { const d = await k.dif("antes", "depois", 20); k.certo(caixaPerto(d.caixa, [220, 60, 340, 180], 4) && perto(await k.px("depois", 224, 176), corDaAmostra(224, 176), 6), `o coração ficou em ${d.caixa}`); }, extra: async (k) => { await k.opcoes({ desenho: "Arrow Right", proporcoes: true }); await k.arrastar([[220, 60], [340, 180]]); k.certo((await k.doc()).camadas[0].tipo === "forma", "a seta não ficou"); await k.opcoes({ desenho: "Heart", encher: "nada", contorno: 10, contornoCor: "frente" }); await k.arrastar([[380, 280], [500, 400]]); await k.tirar("a"); k.certo(perto(await k.px("a", 440, 345), corDaAmostra(440, 345), 6) && (await k.doc()).camadas.length === 3, "só com contorno, o meio devia ficar vazio"); } },
  mao: { soVista: true, gesto: async (k) => { for (let i = 0; i < 4; i++) await k.tecla("+", ["Control"]); k.s0 = await rolar(k); await k.arrastarNoEcra([700, 500], [600, 430]); }, confere: async (k) => { const s = await rolar(k); k.certo(s[0] - k.s0[0] > 80 && s[1] - k.s0[1] > 50, `andou ${s[0] - k.s0[0]}, ${s[1] - k.s0[1]}`); }, extra: async (k) => { await k.escolher("pincel"); for (let i = 0; i < 4; i++) await k.tecla("+", ["Control"]); const a = await rolar(k); await k.mao.carregar(" "); await k.arrastarNoEcra([700, 500], [600, 430]); await k.mao.soltar(" "); k.certo((await rolar(k))[0] - a[0] > 80 && !(await k.doc()).podeDesfazer, "o espaço devia mover a vista sem pintar"); } },
  rodar_vista: { soVista: true, gesto: (k) => k.arrastar([[500, 225], [300, 400]], { teclas: ["Shift"] }), confere: async (k) => { k.certo((await k.mesa()).angulo === 90, `rodou ${(await k.mesa()).angulo}°`); }, extra: async (k) => { await k.opcao("angulo", 30); await k.escolher("f_rect"); await k.arrastar([[220, 60], [340, 200]], { teclas: ["Control"] }); const c = (await k.doc()).camadas[0].limites; k.certo(c[2] > 20 && c[3] > 20, `desenhar com a vista rodada: ${c}`); await k.tecla("Escape"); k.certo((await k.mesa()).angulo === 0, "Esc não endireitou"); } },
  zoom: { soVista: true, gesto: async (k) => { k.z0 = await larguraNoEcra(k); await k.clicar(300, 200); }, confere: async (k) => { const z = await larguraNoEcra(k); k.certo(Math.abs(z / k.z0 - 1.5) < 0.02, `aproximou ${z / k.z0} vezes`); }, extra: async (k) => { const z0 = await larguraNoEcra(k); await k.clicar(300, 200, ["Alt"]); k.certo((await larguraNoEcra(k)) < z0, "Alt não afastou"); await k.arrastar([[200, 200], [400, 200]]); k.certo((await larguraNoEcra(k)) > z0 * 0.7, "arrastar não regulou"); } },
};
const js2 = (k, f) => k.js(f);
function comCaminho() {
  return { comecaEm: "f_rect", preparar: async (k) => { await k.opcao("fazer", "caminho"); await k.arrastar([[220, 60], [340, 200]]); }, soEstado: (k) => k.js(() => document.querySelector(".foto-tracado")?.getAttribute("d") ?? "") };
}
const nos = (k) => k.js(() => document.querySelectorAll(".foto-ancora").length);
/** O caminho desenhado no ecrã, em pontos da imagem. */
const numeros = (k) => k.js(() => { const z = document.querySelector("svg.foto-por-cima").width.baseVal.value / window.__hnFoto().doc.largura; return (document.querySelector(".foto-tracado")?.getAttribute("d") ?? "").match(/-?[\d.]+/g)?.map((n) => Number(n) / z) ?? []; });
const caixaDoCaminho = (k) => k.js(() => { const r = document.querySelector(".foto-tracado").getBBox(); const z = document.querySelector("svg.foto-por-cima").width.baseVal.value / window.__hnFoto().doc.largura; return [r.x, r.y, r.x + r.width, r.y + r.height].map((n) => Math.round(n / z)); });
const curvo = async (k) => { const c = await caixaDoCaminho(k); return c[1] < 56 || c[0] < 216 || (await numeros(k)).some((n) => Math.abs(n - 20) < 2); };
const contraste = async (k, n) => { let s = 0; for (let x = 422; x < 518; x += 5) s += Math.abs(luz(await k.px(n, x, 212)) - luz(await k.px(n, x + 5, 212))); return s / 20; };
const media = async (k, n) => { let s = 0; for (let x = 422; x < 518; x += 8) s += luz(await k.px(n, x, 210)); return s / 12; };
const rolar = (k) => k.js(() => { const j = document.querySelector(".foto-janela"); return [j.scrollLeft, j.scrollTop]; });
const larguraNoEcra = (k) => k.js(() => document.querySelector(".foto-folha").getBoundingClientRect().width);
export async function escreverNoPainel(k, texto) {
  await k.espera(() => k.ha("textarea.foto-texto"), "o painel do texto não apareceu");
  await k.carregarEm("textarea.foto-texto");
  await k.tecla("a", ["Control"]);
  await k.mao.escrever(texto);
  if (!(await k.mesa()).textoParaSeleccao) await k.tecla("Escape"); // sai do campo: Ctrl+Z volta a ser o do editor
  await k.sossego();
}

/** Corre os casos e diz, por ferramenta, o que passou. `so`: só estas. */
export async function ensaiarFerramentas(mao, { capturas, erros, so = null, dizer = () => undefined, fechoRapido = false, casos = CASOS }) {
  const k = fazerMaos(mao, { capturas });
  k.arrastarNoEcra = async (de, ate) => { await mao.ir(...de); await mao.baixar(); await mao.ir(...ate, 5); await mao.largar(); await k.sossego(); };
  const linhas = [];
  await k.js(() => window.__hnTeste.tema("claro"));
  for (const [f, c] of Object.entries(casos)) {
    if (so && !so.includes(f)) continue;
    const linha = { ferramenta: f, gesto: "não testado", opcoes: c.extra ? "não testado" : "não tem", desfazer: c.soVista ? "não se aplica" : "não testado", gravar: c.soVista ? "não se aplica" : "não testado", captura: `foto-${f.replace(":", "-")}.png`, falhas: [] };
    linhas.push(linha);
    const parte = async (nome, faz) => {
      try { await faz(); linha[nome] = "passou"; return true; } catch (e) { linha[nome] = "falhou"; linha.falhas.push(`${nome}: ${e.message.split("\n")[0]}`); await k.captura(`FALHOU-${f.replace(":", "-")}-${nome}.png`).catch(() => undefined); return false; }
    };
    const comeco = Date.now();
    const pegar = () => (c.doMenu ? undefined : k.escolher(f));
    const estado = async (n) => { await k.tirar(n); if (c.soEstado) linha[`_${n}`] = JSON.stringify(await c.soEstado(k)); };
    const iguais = async (a, b, msg) => {
      const d = await k.dif(a, b, 3);
      k.certo(d.n < 0.02, `${msg} (${d.n.toFixed(2)}% diferente, em ${d.caixa})`);
      if (c.soEstado) k.certo(linha[`_${a}`] === linha[`_${b}`], `${msg}: ${linha[`_${a}`]} / ${linha[`_${b}`]}`.slice(0, 300));
    };
    const feito = await parte("gesto", async () => {
      await k.abrirAmostra();
      if (c.preparar) {
        if (c.comecaEm) await k.escolher(c.comecaEm);
        await c.preparar(k);
        await c.antesDoGesto?.(k);
        if (c.camadaDeImagem) { await k.escolher("borracha"); await k.arrastar([[210, 50], [212, 50]]); if (await k.ha(".foto-recado button")) { await k.carregarEm(".foto-recado button", "Transformar a camada em imagem"); await k.sossego(); } }
      }
      await pegar();
      await estado("antes");
      k.passosAntes = (await k.doc()).historico?.agora ?? 0;
      await c.gesto(k);
      await estado("depois");
      await k.captura(linha.captura);
      await c.confere(k);
      // Uma camada que nasce com o nome de fábrica do motor aparece em inglês no ecrã.
      const alheios = (function nomes(l) { return l.flatMap((x) => [x.nome, ...nomes(x.filhos ?? [])]); })((await k.doc()).camadas).filter((n) => /\b(Layer|Group|Shape|copy|Artboard|Frame|Background|Fill|Merged|Smart|Rectangle|Ellipse|Adjustment)\b/.test(n));
      k.certo(!alheios.length, `camadas com nome em inglês: ${alheios.join(", ")}`);
    });
    if (feito && !c.soVista) {
      const feitos = ((await k.doc()).historico?.agora ?? 0) - k.passosAntes;
      if (c.semHistorico) linha.desfazer = "não se aplica";
      else await parte("desfazer", async () => {
        k.certo(feitos > 0, "o gesto não ficou no histórico");
        for (let i = 0; i < feitos; i++) await k.desfazer();
        await estado("desfeito");
        await iguais("antes", "desfeito", "desfazer não voltou ao que estava");
        for (let i = 0; i < feitos; i++) await k.refazer();
        await estado("refeito");
        await iguais("depois", "refeito", "refazer não deu o mesmo");
      });
      if (!fechoRapido) await parte("gravar", async () => {
        await k.gravarEReabrir();
        await pegar();
        await estado("reaberto");
        await iguais("depois", "reaberto", "ao abrir outra vez não está igual");
      });
    }
    if (c.extra) await parte("opcoes", async () => { await k.abrirAmostra(); await pegar(); await c.extra(k); });
    const novos = (await erros?.()) ?? [];
    if (novos.length) linha.falhas.push(`erros na consola: ${novos.join(" | ").slice(0, 400)}`);
    for (const x of Object.keys(linha)) if (x.startsWith("_")) delete linha[x];
    linha.ms = Date.now() - comeco;
    if (k.nota) linha.nota = k.nota;
    delete k.nota;
    dizer(linha);
  }
  return linhas;
}
