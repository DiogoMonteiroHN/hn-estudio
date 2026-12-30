// O Vetor, ferramenta a ferramenta: o gesto faz-se com o rato no ecrã e o resultado lê-se no documento que o motor tem.
// Cada ferramenta tem a sua prova; nenhuma passa por analogia com outra. Depois de cada gesto: desfazer volta ao que estava,
// refazer volta ao que ficou, e gravar, sair e reabrir dá o mesmo documento.
//
// O guião não sabe onde corre: `c` é o rato e o teclado, do Playwright (vetor-navegador.mjs) ou do WebDriver (vetor.mjs).
// As medidas são pontos do documento, numa folha de 100 × 100 mm (283,46 pontos de lado).

const perto = (a, b, folga = 0.6) => Math.abs(a - b) <= folga;
const iguais = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Os objectos, com os que estão dentro de grupos, e os pontos de cada um. */
function nos(doc) {
  const saida = [];
  const pontosDe = (x, v = []) => {
    if (Array.isArray(x)) for (const y of x) pontosDe(y, v);
    else if (x && typeof x === "object") for (const [k, y] of Object.entries(x)) if (k === "anchors" && Array.isArray(y)) v.push(...y); else if (k !== "children" && k !== "appearance") pontosDe(y, v);
    return v;
  };
  const ir = (n, pai) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach((x) => ir(x, pai));
    if ("id" in n && "kind" in n) {
      const camada = JSON.stringify(n.kind).startsWith('{"Layer"') || n.kind?.type === "layer";
      if (!camada) saida.push({ ...n, pai, pontos: pontosDe(n.kind) });
      for (const [k, v] of Object.entries(n.kind ?? {})) if (typeof v === "object") ir(v, n.id);
      return;
    }
    for (const v of Object.values(n)) if (typeof v === "object") ir(v, pai);
  };
  ir(doc.layers, null);
  return saida;
}

/** O que muda sozinho e não é desenho. */
function so_desenho(doc) {
  const { ...d } = doc;
  for (const k of ["revision", "uid", "next_id", "nextId", "modified", "metadata"]) delete d[k];
  return d;
}

export function bancada(c) {
  const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
  async function ate(f, msg, ms = 10_000) {
    const fim = Date.now() + ms;
    for (;;) {
      const r = await f();
      if (r) return r;
      if (Date.now() > fim) throw new Error(msg);
      await espera(25);
    }
  }
  /** Pergunta ao motor, só a ler. */
  const pedir = (pedido) => c.js(async (p) => {
    const r = await window.__TAURI_INTERNALS__.invoke("vetor_pedir", { pedido: p, partilhada: false });
    const b = r instanceof ArrayBuffer ? r : new Uint8Array(r).buffer;
    const n = new DataView(b).getUint32(0, true);
    return JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n)));
  }, pedido);
  const ler = (id, p) => pedir({ pedido: "ler", id, p });
  const vetor = () => c.js(() => {
    const v = window.__hnTeste.vetor?.();
    const r = document.querySelector(".vetor-tela")?.getBoundingClientRect();
    return v && r && v.fase === "aberto" ? { vista: v.vista, ferramenta: v.ferramenta, guardado: v.guardado, erro: v.erro && `${v.erro.codigo}: ${v.erro.detalhe}`, escolhidos: v.estado.documento.selection.length, ocupado: v.ocupado, x: r.x, y: r.y } : null;
  });
  let onde = null;
  const noEcra = ([x, y]) => [onde.x + (x - onde.vista.x) * onde.vista.zoom, onde.y + (y - onde.vista.y) * onde.vista.zoom];
  const quieto = async () => {
    // O rato e os pedidos vão numa fila: um pedido de leitura só chega depois deles.
    await espera(30);
    await c.js(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
    await c.js(() => window.__hnTeste.vetorFeito?.());
    await espera(20);
  };
  const com = async (teclas, f) => {
    for (const k of teclas) await c.segurar(k);
    try { await f(); } finally { for (const k of [...teclas].reverse()) await c.largar(k); }
  };
  const b = {
    ler, vetor, quieto, espera, ate, tecla: async (k) => { await c.tecla(k); await quieto(); }, escrever: async (t) => { await c.escrever(t); await quieto(); }, com,
    doc: async () => so_desenho(await ler("document.json")),
    nos: async () => nos(await ler("document.json")),
    /** Caixas e nomes, como o motor as mede. */
    async caixas() {
      const v = [];
      const ir = (n) => { v.push(n); n.children?.forEach(ir); };
      (await ler("document.inspect", {})).layers.forEach((l) => l.children?.forEach(ir));
      return v;
    },
    async nova() {
      await c.js(() => { document.activeElement?.blur(); window.__hnTeste.ir("vetor"); });
      await ate(() => c.js(() => Boolean(document.querySelector("[data-medida=logotipo]:not(:disabled)"))), "a página do Vetor não abriu");
      await c.js(() => document.querySelector("[data-medida=logotipo]").click());
      await b.situar();
    },
    /** Espera que o desenho esteja aberto e a vista parada: é por ela que se sabe onde carregar. */
    async situar() {
      onde = await ate(vetor, "a folha nova não abriu", 30_000);
      await ate(async () => { const v = await vetor(); const igual = onde && v && iguais(v.vista, onde.vista); onde = v; return igual && v.vista.zoom !== 1; }, "a vista não assentou");
      await quieto();
    },
    /** Pela barra, como quem usa: se não é a que está à vista no grupo, abre-se o leque. */
    async usar(id) {
      const r = await c.js((f) => {
        const vista = document.querySelector(`.vetor-ferramentas [data-ferramenta="${f}"]`);
        if (vista) return vista.click(), true;
        for (const s of document.querySelectorAll(".vetor-grupo .vetor-seta")) {
          s.click();
        }
        return false;
      }, id);
      if (!r) {
        const achou = await c.js(async (f) => {
          const um = () => new Promise((ok) => setTimeout(ok, 20));
          for (const s of document.querySelectorAll(".vetor-grupo .vetor-seta")) {
            s.click();
            await um();
            const x = document.querySelector(`.vetor-menu [data-ferramenta="${f}"]`);
            if (x) return x.click(), true;
            document.querySelector(".foto-fora")?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
            await um();
          }
          return false;
        }, id);
        if (!achou) throw new Error(`«${id}» não está na barra`);
      }
      await ate(async () => (await vetor())?.ferramenta === id, `«${id}» não ficou escolhida`);
      await quieto();
    },
    async passar(p) { await c.mover(...noEcra(p)); await quieto(); },
    async arrastar(pontos, teclas = [], { antes, passos = 4 } = {}) {
      await c.mover(...noEcra(pontos[0]));
      await com(teclas, async () => {
        await c.baixo();
        for (let i = 1; i < pontos.length; i++) {
          const [[x0, y0], [x1, y1]] = [pontos[i - 1], pontos[i]];
          for (let k = 1; k <= passos; k++) await c.mover(...noEcra([x0 + ((x1 - x0) * k) / passos, y0 + ((y1 - y0) * k) / passos]));
        }
        await antes?.();
        await c.cima();
      });
      await quieto();
    },
    async duploClique(p) {
      await c.mover(...noEcra(p));
      for (let i = 0; i < 2; i++) { await c.baixo(); await c.cima(); }
      await quieto();
    },
    async clicar(p, teclas = []) {
      await c.mover(...noEcra(p));
      await com(teclas, async () => { await c.baixo(); await c.cima(); });
      await quieto();
      await espera(420); // que o clique seguinte não conte como duplo
    },
    async duplo(p) { await c.mover(...noEcra(p)); for (let i = 0; i < 2; i++) { await c.baixo(); await c.cima(); } await quieto(); await espera(420); },
    /** Pelo menu, como quem usa. */
    async comando(id) {
      const r = await c.js(async (alvo) => {
        const um = () => new Promise((ok) => setTimeout(ok, 20));
        for (const topo of document.querySelectorAll(".vetor-menu-topo > button")) {
          topo.click();
          await um();
          const achar = () => document.querySelector(`.vetor-menus [data-comando="${alvo}"]`);
          for (const k of document.querySelectorAll(".vetor-menus [role=menu] > div > [aria-expanded=false]")) {
            if (achar()) break;
            k.click();
            await um();
          }
          const x = achar();
          if (x) { if (x.disabled) return "apagado"; x.click(); return "sim"; }
          document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
          await um();
        }
        return "não há";
      }, id);
      if (r !== "sim") throw new Error(`comando «${id}»: ${r}`);
      await quieto();
    },
    async tudo() { await b.tecla("Control+a"); },
    async nada() { await b.tecla("Control+Shift+a"); },
    async rect(x, y, l, a) { await b.usar("rectangle"); await b.arrastar([[x, y], [x + l, y + a]]); },
    async elipse(x, y, l, a) { await b.usar("ellipse"); await b.arrastar([[x, y], [x + l, y + a]]); },
    async linha(p, q) { await b.usar("lineSegment"); await b.arrastar([p, q]); },
    /** As guias que o motor manda desenhar por cima. */
    async guias() { return (await pedir({ pedido: "quadro", vista: (await vetor()).vista })).guias; },
    async painel(id) { await c.js((k) => { document.querySelectorAll(".vetor [role=tablist] [role=tab]")[["aspecto", "camadas", "marca"].indexOf(k)].click(); }, id); await quieto(); },
    /** Um botão de um cartão do painel, aberto se estiver fechado. */
    async carregar(alvo, cartao) {
      await c.js((k) => { const s = document.querySelector(`[data-painel="${k}"] > header > button`); if (s.getAttribute("aria-expanded") === "false") s.click(); }, cartao);
      await ate(() => c.js((a) => { const e = document.querySelector(a); if (!e || e.disabled) return false; e.click(); return true; }, alvo), `não há «${alvo}»`);
      await quieto();
    },
    async cor(hex) {
      // Sem cor nenhuma não há onde a escrever: primeiro «cor lisa».
      await c.js(() => { const s = document.querySelector("select[data-tinta]"); if (!document.querySelector(".vetor-hex")) { s.value = "solid"; s.dispatchEvent(new Event("change", { bubbles: true })); } });
      await quieto();
      await c.js((h) => {
        const i = document.querySelector(".vetor-hex");
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, h);
        i.dispatchEvent(new Event("input", { bubbles: true }));
        i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        i.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      }, hex);
      await quieto();
    },
    /** A caixa do último objecto desenhado. */
    async caixa(i = -1) { const v = await b.caixas(); const n = v.at(i); if (!n) throw new Error("não há objecto nenhum"); return n.bounds; },
    async opcao(id, valor) {
      const r = await c.js((k, v) => {
        const i = document.querySelector(`[data-opcao="${k}"] input, [data-opcao="${k}"] select, input[data-opcao="${k}"], select[data-opcao="${k}"]`);
        if (!i) return false;
        if (i.type === "checkbox") { if (i.checked !== v) i.click(); return true; }
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(i), "value").set.call(i, String(v));
        i.dispatchEvent(new Event(i.tagName === "SELECT" || i.type === "color" ? "change" : "input", { bubbles: true }));
        i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        i.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
        return true;
      }, id, valor);
      if (!r) throw new Error(`não há a opção «${id}»`);
      await quieto();
    },
  };
  return b;
}

const mede = (k, l, a, folga = 1) => perto(k.width, l, folga) && perto(k.height, a, folga);
const em = (k, x, y, folga = 1) => perto(k.x, x, folga) && perto(k.y, y, folga);

/** As ferramentas que já têm prova. Cada passo devolve `true`, ou o que viu em vez do que esperava. */
export const PROVAS = {};
const prova = (id, p) => { PROVAS[id] = p; };

export async function testarFerramentas(c, { so = [], aoAcabar = () => undefined, capturas = true } = {}) {
  const b = bancada(c);
  const saida = [];
  await c.js(() => { window.__hnTeste.tema("claro"); localStorage.setItem("vetor.reguas", "1"); });
  const ids = so.length ? so : Object.keys(PROVAS);
  for (const id of ids) {
    const p = PROVAS[id];
    const feito = { id, ok: false, gesto: false, desfazer: null, reabrir: null, variantes: [], motivo: "" };
    try {
      if (!p) throw new Error("sem prova escrita");
      await c.erros();
      const correr = async (v, nome) => {
        await b.nova();
        await v.antes?.(b);
        const antes = { doc: await b.doc(), nos: await b.nos(), caixas: await b.caixas(), vetor: await b.vetor() };
        await b.usar(id);
        for (const [k, valor] of Object.entries(v.opcoes ?? {})) await b.opcao(k, valor);
        await v.gesto(b, antes);
        const depois = { doc: await b.doc(), nos: await b.nos(), caixas: await b.caixas(), vetor: await b.vetor() };
        if (depois.vetor.erro) throw new Error(`${nome}: ${depois.vetor.erro}`);
        const r = await v.prova(antes, depois, b);
        if (r !== true) throw new Error(`${nome}: ${typeof r === "string" ? r : JSON.stringify(depois.caixas.map((x) => [x.kind, x.bounds])).slice(0, 400)}`);
        return { antes, depois };
      };
      const { antes, depois } = await correr(p, "gesto");
      feito.gesto = true;
      // A janela dos dados de um gráfico tapava o gráfico.
      if (await c.js(() => Boolean(document.querySelector("dialog[open]")))) await b.tecla("Escape");
      if (capturas) await c.tirar(`vetor-${id}.png`);
      if (!p.naoMudaODesenho) {
        await b.tecla("Escape");
        if (iguais(antes.doc, depois.doc)) throw new Error("o documento não mudou");
        const agora = await b.doc();
        let n = 0;
        while (!iguais(await b.doc(), antes.doc) && n < (p.passos ?? 12)) { await b.tecla("Control+z"); n++; }
        feito.desfazer = iguais(await b.doc(), antes.doc);
        if (!feito.desfazer) throw new Error("desfazer não volta ao que estava");
        for (let i = 0; i < n; i++) await b.tecla("Control+Shift+z");
        if (!iguais(await b.doc(), agora)) { feito.desfazer = false; throw new Error("refazer não volta ao que ficou"); }
        await b.ate(async () => (await b.vetor()).guardado === "guardado", "não se guardou sozinho");
        await c.js(() => window.__hnTeste.ir("vetor"));
        await b.ate(() => c.js(() => Boolean(document.querySelector(".foto-recentes button:not(:disabled)"))), "o trabalho não aparece na lista");
        // Abre outro primeiro: o mesmo caminho já aberto não se voltaria a ler do disco.
        await b.nova();
        await c.js(() => window.__hnTeste.ir("vetor"));
        await b.ate(() => c.js(() => document.querySelectorAll(".foto-recentes button:not(:disabled)").length > 1), "faltam trabalhos na lista");
        await c.js(() => document.querySelectorAll(".foto-recentes button")[1].click());
        await b.ate(b.vetor, "não reabriu");
        await b.quieto();
        feito.reabrir = iguais(await b.doc(), agora);
        if (!feito.reabrir) throw new Error("reaberto, não é o mesmo documento");
      }
      for (const v of p.variantes ?? []) { await correr(v, v.nome); feito.variantes.push(v.nome); }
      const erros = await c.erros();
      if (erros.length) throw new Error(`erros na consola: ${erros.join(" | ").slice(0, 300)}`);
      feito.ok = true;
    } catch (e) {
      feito.motivo = String(e?.message ?? e).slice(0, 700);
      await c.tirar(`FALHOU-vetor-${id}.png`).catch(() => undefined);
    }
    saida.push(feito);
    aoAcabar(feito);
  }
  return saida;
}

// ── Formas ──
const novo = (l, a, folga) => (x, y) => y.caixas.length === x.caixas.length + 1 && mede(y.caixas.at(-1).bounds, l, a, folga);
const forma = (id, gesto, p, variantes = []) => prova(id, { gesto, prova: p, variantes });
forma("rectangle", (b) => b.arrastar([[60, 60], [160, 120]]), (x, y) => novo(100, 60)(x, y) && em(y.caixas.at(-1).bounds, 60, 60), [
  { nome: "Shift faz um quadrado", gesto: (b) => b.arrastar([[60, 60], [160, 120]], ["Shift"]), prova: (x, y) => perto(y.caixas.at(-1).bounds.width, y.caixas.at(-1).bounds.height) },
  { nome: "Alt desenha a partir do centro", gesto: (b) => b.arrastar([[90, 200], [120, 220]], ["Alt"]), prova: (x, y) => novo(60, 40)(x, y) && em(y.caixas.at(-1).bounds, 60, 180) },
]);
forma("roundedRectangle", (b) => b.arrastar([[60, 60], [160, 120]]), (x, y) => novo(100, 60)(x, y) && y.nos.at(-1).pontos.length >= 4, [
  { nome: "Shift faz um quadrado", gesto: (b) => b.arrastar([[60, 60], [160, 120]], ["Shift"]), prova: (x, y) => perto(y.caixas.at(-1).bounds.width, y.caixas.at(-1).bounds.height) },
]);
forma("ellipse", (b) => b.arrastar([[60, 60], [160, 120]]), (x, y) => novo(100, 60)(x, y), [
  { nome: "Shift faz um círculo", gesto: (b) => b.arrastar([[60, 60], [160, 120]], ["Shift"]), prova: (x, y) => perto(y.caixas.at(-1).bounds.width, y.caixas.at(-1).bounds.height) },
]);
forma("polygon", (b) => b.arrastar([[140, 140], [140, 90]]), (x, y) => y.caixas.length === 1 && perto(Math.max(y.caixas[0].bounds.height, y.caixas[0].bounds.width), 100, 8), [
  { nome: "a seta para cima junta um lado", gesto: (b) => b.arrastar([[140, 140], [140, 90]], [], { antes: () => b.tecla("ArrowUp") }), prova: (x, y) => y.nos.at(-1).pontos.length === 7 || `${y.nos.at(-1).pontos.length} pontos` },
]);
forma("star", (b) => b.arrastar([[140, 140], [140, 80]]), (x, y) => y.caixas.length === 1 && (y.nos.at(-1).pontos.length === 10 || `${y.nos.at(-1).pontos.length} pontos`));
forma("lineSegment", (b) => b.arrastar([[60, 60], [160, 120]]), (x, y) => novo(100, 60)(x, y) && y.nos.at(-1).pontos.length === 2, [
  { nome: "Shift prende a 45 graus", gesto: (b) => b.arrastar([[60, 60], [160, 150]], ["Shift"]), prova: (x, y) => perto(y.caixas.at(-1).bounds.width, y.caixas.at(-1).bounds.height) },
]);
forma("arc", (b) => b.arrastar([[60, 60], [160, 120]]), (x, y) => novo(100, 60)(x, y) && y.nos.at(-1).pontos.some((p) => p.in || p.out));
forma("threePointArc", async (b) => { await b.clicar([60, 140]); await b.clicar([200, 140]); await b.clicar([130, 80]); }, (x, y) => y.caixas.length === 1 && mede(y.caixas[0].bounds, 140, 60, 6));
forma("spiral", (b) => b.arrastar([[140, 140], [140, 80]]), (x, y) => y.caixas.length === 1 && y.nos.at(-1).pontos.length > 5);
forma("rectangularGrid", (b) => b.arrastar([[60, 60], [160, 160]]), (x, y) => y.caixas.length > 5 && mede(y.caixas[0].bounds, 100, 100, 2));
forma("polarGrid", (b) => b.arrastar([[60, 60], [160, 160]]), (x, y) => y.caixas.length > 5 && mede(y.caixas[0].bounds, 100, 100, 2));
forma("flare", async (b) => { await b.arrastar([[100, 100], [140, 100]]); await b.arrastar([[200, 200], [210, 205]]); }, (x, y) => y.caixas.length >= 1);
forma("circle", async (b) => { await b.arrastar([[140, 140], [190, 140]]); }, (x, y) => y.caixas.length === 1 && perto(y.caixas[0].bounds.width, y.caixas[0].bounds.height));
forma("curvatureCircle", (b) => b.clicar([140, 90]), (x, y) => y.caixas.length === x.caixas.length + 1);
PROVAS.curvatureCircle.antes = (b) => b.elipse(90, 90, 100, 100);

// ── Caneta e pontos ──
forma("pen", async (b) => { await b.clicar([60, 60]); await b.arrastar([[160, 60], [190, 90]]); await b.clicar([160, 200]); await b.tecla("Enter"); }, (x, y) => {
  const p = y.nos.at(-1)?.pontos ?? [];
  return p.length === 3 && perto(p[1].p[0], 160) && perto(p[1].out[0], 190) && perto(p[1].in[0], 130) && perto(p[2].p[1], 200);
}, [
  { nome: "fecha ao clicar no primeiro ponto", gesto: async (b) => { for (const p of [[60, 60], [160, 60], [160, 160], [60, 60]]) await b.clicar(p); }, prova: (x, y) => y.nos.at(-1).pontos.length === 3 && JSON.stringify(y.nos.at(-1).kind).includes('"closed":true') },
  { nome: "Shift prende a direcção", gesto: async (b) => { await b.clicar([60, 60]); await b.clicar([160, 66], ["Shift"]); await b.tecla("Enter"); }, prova: (x, y) => perto(y.nos.at(-1).pontos[1].p[1], 60) },
]);
const comRect = (b) => b.rect(80, 80, 100, 80);
prova("addAnchor", { antes: comRect, gesto: (b) => b.clicar([130, 80]), prova: (x, y) => y.nos.at(-1).pontos.length === 5 || `${y.nos.at(-1).pontos.length} pontos` });
prova("deleteAnchor", { antes: comRect, gesto: (b) => b.clicar([80, 80]), prova: (x, y) => y.nos.at(-1).pontos.length === 3 || `${y.nos.at(-1).pontos.length} pontos` });
prova("anchorPoint", { antes: comRect, gesto: (b) => b.arrastar([[80, 80], [110, 60]]), prova: (x, y) => y.nos.at(-1).pontos.some((p) => p.kind === "Smooth" && perto(p.out?.[0], 110, 1)) || JSON.stringify(y.nos.at(-1).pontos) });
forma("quickPen", async (b) => { await b.clicar([60, 60]); await b.clicar([160, 60]); await b.clicar([160, 160]); await b.tecla("Enter"); }, (x, y) => y.nos.at(-1)?.pontos.length >= 3);
forma("smartPen", async (b) => { await b.clicar([60, 60]); await b.clicar([160, 60]); await b.clicar([160, 160]); await b.tecla("Enter"); }, (x, y) => y.nos.at(-1)?.pontos.length >= 3);
forma("curvature", async (b) => { await b.clicar([60, 160]); await b.clicar([120, 80]); await b.clicar([180, 160]); await b.tecla("Escape"); }, (x, y) => { const p = y.nos.at(-1)?.pontos ?? []; return p.length === 3 && p[1].kind === "Smooth"; });

// ── Escolher ──
const doisRect = async (b) => { await b.rect(50, 50, 60, 60); await b.rect(150, 150, 60, 60); await b.nada(); };
prova("selection", {
  antes: doisRect, gesto: async (b) => { await b.clicar([65, 50]); await b.arrastar([[65, 50], [105, 120]]); },
  prova: (x, y) => y.caixas.some((k) => em(k.bounds, 90, 120) && mede(k.bounds, 60, 60)),
  variantes: [
    { nome: "Shift junta à escolha", antes: doisRect, gesto: async (b) => { await b.clicar([80, 50]); await b.clicar([180, 150], ["Shift"]); }, prova: (x, y) => y.vetor.escolhidos === 2 },
    { nome: "Alt a arrastar faz uma cópia", antes: doisRect, gesto: async (b) => { await b.clicar([65, 50]); await b.arrastar([[65, 50], [65, 180]], ["Alt"]); }, prova: (x, y) => y.caixas.length === 3 },
    { nome: "o rectângulo de escolha apanha os dois", antes: doisRect, gesto: (b) => b.arrastar([[30, 30], [240, 240]]), prova: (x, y) => y.vetor.escolhidos === 2 },
    { nome: "a pega do canto muda o tamanho", antes: comRect, gesto: (b) => b.arrastar([[180, 160], [230, 200]]), prova: (x, y) => mede(y.caixas[0].bounds, 150, 120, 2) },
  ],
});
prova("directSelection", { antes: async (b) => { await comRect(b); await b.nada(); }, gesto: async (b) => { await b.clicar([130, 80]); await b.arrastar([[80, 80], [60, 50]]); }, prova: (x, y) => y.nos.at(-1).pontos.some((p) => perto(p.p[0], 60) && perto(p.p[1], 50)) && y.nos.at(-1).pontos.filter((p) => perto(p.p[0], 180)).length === 2 });
const grupo = async (b) => { await doisRect(b); await b.tudo(); await b.tecla("Control+g"); await b.nada(); };
prova("groupSelection", { antes: grupo, gesto: async (b) => { await b.clicar([65, 50]); await b.arrastar([[65, 50], [65, 70]]); }, prova: (x, y) => y.caixas.filter((k) => k.kind === "Rectangle" && perto(k.bounds.y, 70, 1)).length === 1 && y.caixas.length === 3 || JSON.stringify(y.caixas.map((k) => [k.kind, k.bounds])) });
prova("magicWand", { naoMudaODesenho: true, antes: doisRect, gesto: (b) => b.clicar([80, 80]), prova: (x, y) => y.vetor.escolhidos === 2 || `${y.vetor.escolhidos} escolhidos` });
prova("lasso", { naoMudaODesenho: true, antes: doisRect, gesto: (b) => b.arrastar([[40, 40], [130, 40], [130, 130], [40, 130], [40, 42]]), prova: (x, y) => y.vetor.escolhidos === 1 || `${y.vetor.escolhidos} escolhidos` });
prova("enclosingLasso", { naoMudaODesenho: true, antes: doisRect, gesto: (b) => b.arrastar([[40, 40], [130, 40], [130, 130], [40, 130], [40, 42]]), prova: (x, y) => y.vetor.escolhidos === 1 || `${y.vetor.escolhidos} escolhidos` });
prova("polygonalLasso", { naoMudaODesenho: true, antes: doisRect, gesto: async (b) => { for (const p of [[40, 40], [130, 40], [130, 130], [40, 130]]) await b.clicar(p); await b.tecla("Enter"); }, prova: (x, y) => y.vetor.escolhidos === 1 || `${y.vetor.escolhidos} escolhidos` });
prova("selectByPath", { naoMudaODesenho: true, antes: doisRect, gesto: (b) => b.arrastar([[40, 80], [130, 80]]), prova: (x, y) => y.vetor.escolhidos === 1 || `${y.vetor.escolhidos} escolhidos` });
const encostados = async (b) => { await b.rect(60, 60, 60, 60); await b.nada(); await b.rect(120, 60, 60, 60); };
prova("sharedPoints", { antes: encostados, gesto: (b) => b.arrastar([[120, 60], [120, 40]]), prova: (x, y) => y.nos.filter((n) => n.pontos.some((p) => perto(p.p[0], 120, 1) && perto(p.p[1], 40, 1))).length === 2 || JSON.stringify(y.nos.map((n) => n.pontos)) });

// ── Mão livre ──
const onda = [[60, 140], [80, 100], [110, 90], [140, 140], [170, 180], [200, 140]];
forma("pencil", (b) => b.arrastar(onda), (x, y) => y.caixas.length === 1 && perto(y.caixas[0].bounds.width, 140, 4));
forma("paintbrush", (b) => b.arrastar(onda), (x, y) => y.caixas.length === 1 && perto(y.caixas[0].bounds.width, 140, 12));
forma("blobBrush", (b) => b.arrastar(onda), (x, y) => y.caixas.length === 1 && JSON.stringify(y.nos[0].kind).includes('"closed":true'));
forma("shaper", (b) => b.arrastar([[60, 60], [160, 62], [161, 140], [61, 141], [60, 62]]), (x, y) => y.caixas.length === 1 && mede(y.caixas[0].bounds, 101, 80, 5));
const risco = async (b) => { await b.usar("pencil"); await b.arrastar(onda); };
const zigue = async (b) => { await b.usar("pen"); for (const p of [[60, 200], [80, 192], [100, 200], [120, 192], [140, 200], [160, 192], [180, 200]]) await b.clicar(p); await b.tecla("Enter"); };
prova("smooth", { antes: zigue, gesto: (b) => b.arrastar([[60, 200], [80, 192], [100, 200], [120, 192], [140, 200], [160, 192], [180, 200]]), prova: (x, y) => !iguais(x.nos.at(-1).pontos, y.nos.at(-1).pontos) && y.nos.at(-1).pontos.some((p) => p.in || p.out) });
prova("pathEraser", { antes: (b) => b.linha([60, 200], [200, 200]), gesto: (b) => b.arrastar([[110, 200], [150, 200]], [], { passos: 10 }), prova: (x, y) => y.nos.length === 2 || `${y.nos.length} caminhos` });
prova("join", { antes: async (b) => { await b.linha([60, 60], [130, 60]); await b.linha([134, 64], [134, 160]); await b.tudo(); }, gesto: (b) => b.arrastar([[125, 55], [132, 60], [138, 68]]), prova: (x, y) => y.caixas.length === 1 || `${y.caixas.length} objectos` });

// ── Cortar ──
prova("eraser", { antes: comRect, gesto: (b) => b.arrastar([[130, 60], [130, 180]]), prova: (x, y) => y.caixas.length >= 2 || `${y.caixas.length} objectos` });
prova("scissors", { antes: comRect, gesto: async (b) => { await b.clicar([130, 80]); await b.clicar([130, 160]); }, prova: (x, y) => y.nos.length === 2 || `${y.nos.length} caminhos` });
prova("knife", { antes: comRect, gesto: (b) => b.arrastar([[130, 60], [130, 180]]), prova: (x, y) => y.caixas.length >= 2 });
prova("trimAtCrossings", { antes: async (b) => { await b.linha([60, 100], [200, 100]); await b.linha([130, 50], [130, 180]); }, gesto: (b) => b.clicar([180, 100]), prova: (x, y) => y.caixas.some((k) => perto(k.bounds.width, 70, 1)) || JSON.stringify(y.caixas.map((k) => k.bounds)) });
prova("mirrorCut", { antes: comRect, gesto: (b) => b.arrastar([[110, 60], [110, 180]]), prova: (x, y) => y.caixas.length === 1 && mede(y.caixas[0].bounds, 60, 80) && em(y.caixas[0].bounds, 80, 80) || JSON.stringify(y.caixas.map((k) => k.bounds)) }); // fica a parte da esquerda (30) e o espelho dela
prova("lineCut", { antes: comRect, gesto: (b) => b.arrastar([[130, 60], [130, 180]]), prova: (x, y) => y.caixas.length >= 2 });
prova("rectCut", { antes: comRect, gesto: (b) => b.arrastar([[110, 60], [150, 100]]), prova: (x, y) => y.caixas.length === 1 && mede(y.caixas[0].bounds, 40, 20) && em(y.caixas[0].bounds, 110, 80) || JSON.stringify(y.caixas.map((k) => k.bounds)) }); // fica o que está dentro do rectângulo

// ── Transformar ──
prova("rotate", { antes: comRect, gesto: (b) => b.arrastar([[230, 120], [130, 220]]), prova: (x, y) => mede(y.caixas[0].bounds, 80, 100, 2),
  variantes: [{ nome: "Shift prende a 45 graus", antes: comRect, gesto: (b) => b.arrastar([[230, 120], [136, 220]], ["Shift"]), prova: (x, y) => mede(y.caixas[0].bounds, 80, 100, 0.6) }, { nome: "Alt deixa uma cópia", antes: comRect, gesto: (b) => b.arrastar([[230, 120], [130, 220]], ["Alt"]), prova: (x, y) => y.caixas.length === 2 }] });
prova("reflect", { antes: async (b) => { await b.usar("pen"); for (const p of [[60, 60], [160, 60], [60, 160], [60, 60]]) await b.clicar(p); }, gesto: async (b) => { await b.clicar([170, 40]); await b.clicar([170, 200]); }, prova: (x, y) => perto(y.caixas[0].bounds.x, 180, 1.5) || JSON.stringify(y.caixas[0].bounds) });
prova("scale", { antes: comRect, gesto: (b) => b.arrastar([[180, 160], [230, 200]]), prova: (x, y) => mede(y.caixas[0].bounds, 200, 160, 3),
  variantes: [{ nome: "Shift mantém a proporção", antes: comRect, gesto: (b) => b.arrastar([[180, 160], [230, 205]], ["Shift"]), prova: (x, y) => perto(y.caixas[0].bounds.width / y.caixas[0].bounds.height, 1.25, 0.02) }] });
prova("shear", { antes: comRect, gesto: (b) => b.arrastar([[130, 80], [170, 80]]), prova: (x, y) => y.caixas[0].bounds.width > 120 && perto(y.caixas[0].bounds.height, 80, 1.5) });
prova("reshape", { antes: async (b) => { await b.linha([60, 140], [200, 140]); }, gesto: (b) => b.arrastar([[130, 140], [130, 100]]), prova: (x, y) => y.caixas[0].bounds.height > 20 });
prova("freeTransform", { antes: comRect, gesto: (b) => b.arrastar([[180, 160], [230, 200]]), prova: (x, y) => mede(y.caixas[0].bounds, 150, 120, 2) });
prova("puppetWarp", { antes: (b) => b.rect(60, 120, 160, 40), gesto: async (b) => { await b.clicar([70, 140]); await b.clicar([140, 140]); await b.clicar([210, 140]); await b.arrastar([[210, 140], [210, 90]]); }, prova: (x, y) => y.caixas[0].bounds.height > 60 || JSON.stringify(y.caixas[0].bounds) });
prova("width", { antes: (b) => b.linha([60, 140], [200, 140]), gesto: (b) => b.arrastar([[130, 140], [130, 120]]), prova: (x, y) => !iguais(x.doc, y.doc) && JSON.stringify(y.nos[0].appearance).match(/width_?[pP]rofile|widthPoints|profile/) !== null || JSON.stringify(y.nos[0].appearance).slice(0, 300) });
for (const id of ["warp", "twirl", "pucker", "bloat", "scallop", "crystallize", "wrinkle"]) prova(id, { antes: comRect, gesto: (b) => b.arrastar([[170, 90], [190, 80], [200, 70]], [], { passos: 8 }), prova: (x, y) => !iguais(x.nos.at(-1).pontos, y.nos.at(-1).pontos) });

// ── Construir e pintar ──
const cruzados = async (b) => { await b.rect(60, 60, 80, 80); await b.rect(110, 110, 80, 80); await b.tudo(); };
prova("shapeBuilder", { antes: cruzados, gesto: (b) => b.arrastar([[80, 80], [125, 125], [170, 170]]), prova: (x, y) => y.caixas.length === 1 && mede(y.caixas[0].bounds, 130, 130, 1.5),
  variantes: [{ nome: "Alt tira uma parte", antes: cruzados, gesto: (b) => b.clicar([125, 125], ["Alt"]), prova: (x, y) => y.caixas.length === 2 && !iguais(x.nos, y.nos) }] });
prova("livePaintBucket", { antes: async (b) => { await cruzados(b); await b.cor("#1f55e0"); await b.tudo(); }, gesto: async (b) => { await b.clicar([125, 125]); await b.clicar([80, 80]); }, prova: (x, y) => y.nos.some((n) => n.pontos.length >= 4 && Math.abs(Math.max(...n.pontos.map((p) => p.p[0])) - Math.min(...n.pontos.map((p) => p.p[0])) - 30) < 2 && perto((n.appearance?.items.find((i) => i.kind === "fill")?.paint.color?.b ?? 0) * 255, 224, 1)) });
prova("fillArea", { antes: async (b) => { await cruzados(b); await b.nada(); }, gesto: (b) => b.clicar([125, 125]), prova: (x, y) => y.caixas.length === 3 || `${y.caixas.length} objectos` });
prova("livePaintSelection", { antes: async (b) => { await cruzados(b); await b.usar("livePaintBucket"); await b.clicar([125, 125]); }, gesto: async (b) => { await b.clicar([80, 80]); await b.tecla("Delete"); }, prova: (x, y) => { const cheios = (v) => v.caixas.filter((k) => k.kind === "Path" && k.fill !== "None").length; return cheios(x) === 3 && cheios(y) === 2 || `partes pintadas: ${cheios(x)} e depois ${cheios(y)}`; } });
prova("gradient", { antes: comRect, gesto: (b) => b.arrastar([[80, 120], [180, 120]]), prova: (x, y) => /gradient/i.test(JSON.stringify(y.nos[0].appearance)) });
prova("mesh", { antes: comRect, gesto: (b) => b.clicar([130, 120]), prova: (x, y) => /mesh/i.test(JSON.stringify(y.nos[0].kind)) });
prova("eyedropper", { antes: async (b) => { await b.rect(50, 50, 60, 60); await b.cor("#d92d20"); await b.nada(); await b.tecla("d"); await b.rect(150, 150, 60, 60); }, gesto: (b) => b.clicar([80, 80]), prova: (x, y) => iguais(y.nos[0].appearance, y.nos[1].appearance) && !iguais(x.nos[0].appearance, x.nos[1].appearance) });
prova("blend", { antes: doisRect, gesto: async (b) => { await b.clicar([80, 80]); await b.clicar([180, 180]); }, prova: (x, y) => y.caixas[0].kind === "Blend" || y.caixas.map((k) => k.kind).join() });

// ── Texto ──
const tem = (y, t) => JSON.stringify(y.doc.layers).includes(t);
prova("type", { gesto: async (b) => { await b.clicar([60, 100]); await b.escrever("Olá ção"); await b.tecla("Escape"); }, prova: (x, y) => tem(y, "Olá ção"),
  variantes: [{ nome: "arrastar faz uma caixa de texto", gesto: async (b) => { await b.arrastar([[60, 60], [200, 160]]); await b.escrever("Numa caixa"); await b.tecla("Escape"); }, prova: (x, y) => tem(y, "Numa caixa") }] });
prova("verticalType", { gesto: async (b) => { await b.clicar([140, 60]); await b.escrever("ABC"); await b.tecla("Escape"); }, prova: (x, y) => tem(y, "ABC") && y.caixas[0].bounds.height > y.caixas[0].bounds.width });
prova("areaType", { antes: comRect, gesto: async (b) => { await b.clicar([80, 100]); await b.escrever("Dentro"); await b.tecla("Escape"); }, prova: (x, y) => tem(y, "Dentro") });
prova("verticalAreaType", { antes: comRect, gesto: async (b) => { await b.clicar([80, 100]); await b.escrever("Dentro"); await b.tecla("Escape"); }, prova: (x, y) => tem(y, "Dentro") });
prova("typeOnPath", { antes: (b) => b.linha([60, 140], [200, 140]), gesto: async (b) => { await b.clicar([70, 140]); await b.escrever("No caminho"); await b.tecla("Escape"); }, prova: (x, y) => tem(y, "No caminho") });
prova("verticalTypeOnPath", { antes: (b) => b.linha([60, 140], [200, 140]), gesto: async (b) => { await b.clicar([70, 140]); await b.escrever("ABC"); await b.tecla("Escape"); }, prova: (x, y) => tem(y, "ABC") });
prova("touchType", { antes: async (b) => { await b.usar("type"); await b.clicar([60, 140]); await b.escrever("MMM"); await b.tecla("Escape"); }, gesto: async (b) => { await b.clicar([64, 136]); await b.arrastar([[64, 136], [64, 116]]); }, prova: (x, y) => { const [a, d] = [x, y].map((v) => v.caixas[0].bounds); return tem(y, "M") && perto(a.y - d.y, 16, 6) && perto(a.x, d.x, 1) || JSON.stringify([a, d]); } }); // só uma letra sobe: a caixa cresce para cima

// ── Folhas, medidas e vista ──
prova("artboard", { gesto: (b) => b.arrastar([[300, 20], [380, 120]]), prova: async (x, y, b) => { const v = (await b.ler("document.inspect", {})).artboards; return v.length === 2 && mede(v[1], 80, 100, 2) || JSON.stringify(v); } });
prova("measure", { naoMudaODesenho: true, antes: comRect, gesto: (b) => b.arrastar([[80, 80], [180, 80]]), prova: async (x, y, b) => { const g = await b.guias(); return iguais(x.doc, y.doc) && (/35[.,]2/.test(JSON.stringify(g)) || JSON.stringify(g).slice(0, 300)); } });
prova("hand", { naoMudaODesenho: true, gesto: (b) => b.arrastar([[100, 100], [130, 120]]), prova: (x, y) => perto(x.vetor.vista.x - y.vetor.vista.x, 30, 1.5) && perto(x.vetor.vista.y - y.vetor.vista.y, 20, 1.5) });
prova("zoom", { naoMudaODesenho: true, gesto: (b) => b.clicar([100, 100]), prova: (x, y) => perto(y.vetor.vista.zoom / x.vetor.vista.zoom, 2, 0.01) });
prova("rotateView", { naoMudaODesenho: true, gesto: (b) => b.arrastar([[240, 140], [140, 240]]), prova: (x, y) => Math.abs(y.vetor.vista.rotacao) > 30 || `rotação ${y.vetor.vista.rotacao}` });
prova("printTiling", { gesto: (b) => b.arrastar([[60, 60], [90, 90]]), prova: (x, y) => { const o = y.doc.print_setup?.tileOrigin; return !x.doc.print_setup && o?.placed && perto(o.x, 90) && perto(o.y, 90) || JSON.stringify(o); } });
prova("slice", { gesto: (b) => b.arrastar([[60, 60], [160, 120]]), prova: async (x, y, b) => { const v = (await b.ler("slice.list")).slices ?? []; return v.some((k) => k.source !== "auto" && mede(k, 100, 60) && em(k, 60, 60)) || JSON.stringify(v); } });
prova("sliceSelection", { antes: async (b) => { await b.usar("slice"); await b.arrastar([[60, 60], [160, 120]]); }, gesto: async (b) => { await b.clicar([100, 90]); await b.arrastar([[100, 90], [140, 130]]); }, prova: async (x, y, b) => { const v = (await b.ler("slice.list")).slices.filter((k) => k.source !== "auto"); return v.length === 1 && v[0].selected && mede(v[0], 100, 60) && em(v[0], 100, 100) || JSON.stringify(v); } });

// ── Cotas, ligações e precisão ──
const mudou = (x, y) => !iguais(x.doc, y.doc);
const pontos = (y) => y.nos.at(-1).pontos.length;
prova("dimension", { antes: comRect, gesto: (b) => b.arrastar([[130, 80], [130, 50]]), prova: (x, y) => y.caixas.length > x.caixas.length });
prova("smartConnector", { antes: doisRect, gesto: (b) => b.arrastar([[110, 80], [150, 180]]), prova: (x, y) => y.caixas.length > x.caixas.length });
prova("objectsOnPath", { antes: async (b) => { await b.linha([40, 200], [240, 200]); await b.rect(60, 60, 20, 20); }, gesto: (b) => b.clicar([140, 200]), prova: (x, y) => mudou(x, y) && y.caixas.some((k) => perto(k.bounds.y + k.bounds.height / 2, 200, 2) && perto(k.bounds.width, 20, 2)) || JSON.stringify(y.caixas.map((k) => [k.kind, k.bounds])) });
prova("measureInspect", { naoMudaODesenho: true, antes: comRect, gesto: async (b) => { await b.arrastar([[80, 80], [180, 80]]); }, prova: (x, y) => iguais(x.doc, y.doc) });
const comPontoAMais = async (b) => { await comRect(b); await b.usar("addAnchor"); await b.clicar([130, 80]); };
prova("anchorEraserBrush", { antes: comPontoAMais, gesto: (b) => b.arrastar([[122, 80], [138, 80]]), prova: (x, y) => pontos(y) === 4 || `${pontos(y)} pontos` });
prova("extendPath", { antes: (b) => b.linha([60, 200], [140, 200]), gesto: (b) => b.arrastar([[140, 200], [180, 200]]), prova: (x, y) => perto(y.caixas[0].bounds.width, 120, 1.5) || JSON.stringify(y.caixas[0].bounds) });
prova("parametricShape", { gesto: (b) => b.arrastar([[140, 140], [190, 140]]), prova: (x, y) => y.caixas.length === 1 && y.caixas[0].bounds.width > 60 });
prova("cornerTool", { antes: comRect, gesto: (b) => b.arrastar([[80, 80], [100, 100]]), prova: (x, y) => mudou(x, y) && mede(y.caixas[0].bounds, 100, 80) });
prova("slideAnchor", { antes: comPontoAMais, gesto: (b) => b.arrastar([[130, 80], [155, 80]]), prova: (x, y) => y.nos.at(-1).pontos.some((p) => perto(p.p[0], 155, 1.5) && perto(p.p[1], 80)) || JSON.stringify(y.nos.at(-1).pontos) });
prova("sharedEdge", { antes: async (b) => { await b.usar("pen"); for (const p of [[60, 60], [140, 60], [150, 110], [140, 160], [60, 160], [60, 60]]) await b.clicar(p); await b.nada(); await b.usar("pen"); for (const p of [[140, 60], [220, 60], [220, 160], [140, 160], [130, 110], [140, 60]]) await b.clicar(p); }, gesto: (b) => b.clicar([140, 110]), prova: (x, y) => {
  // A aresta do meio tem de ficar uma só: os pontos dos dois desenhos entre as pontas passam a ser os mesmos.
  const meio = (v) => v.nos.filter((n) => n.pontos.length).map((n) => JSON.stringify(n.pontos.map((q) => (q.p ?? q.point ?? q.anchor ?? [q.x, q.y])).filter(([a, d]) => a > 125 && a < 155 && d > 65 && d < 155).map((q) => q.map(Math.round)).sort()));
  const [a, d] = [meio(x), meio(y)];
  return a[0] !== a[1] && d[0] === d[1] || `antes ${a.join(" / ")}; depois ${d.join(" / ")}`;
} });
prova("tangentCircle", { antes: async (b) => { await b.linha([60, 60], [220, 60]); await b.linha([60, 160], [220, 160]); await b.nada(); }, gesto: async (b) => { await b.clicar([100, 60]); await b.clicar([100, 160]); }, prova: (x, y) => { const k = y.caixas.find((c) => !x.caixas.some((d) => d.id === c.id)); return Boolean(k) && mede(k.bounds, 100, 100, 2) || JSON.stringify(y.caixas.map((c) => c.bounds)); } });
prova("parallelOffset", { antes: (b) => b.linha([60, 140], [200, 140]), gesto: async (b) => { await b.clicar([130, 140]); await b.passar([130, 110]); await b.clicar([130, 110]); }, prova: (x, y) => y.caixas.length === 2 });
prova("contour", { antes: comRect, gesto: (b) => b.arrastar([[180, 120], [200, 120]]), prova: (x, y) => mudou(x, y) && y.caixas.length > x.caixas.length });
prova("box3d", { gesto: (b) => b.arrastar([[80, 80], [180, 180]]), prova: (x, y) => y.caixas.length >= 1 });

// ── Símbolos ──
const comSimbolo = async (b, cor) => { await b.rect(20, 20, 14, 14); if (cor) await b.cor(cor); await b.comando("symbol.new"); await b.tecla("Delete"); await b.nada(); };
const pulverizado = async (b, cor) => { await comSimbolo(b, cor); await b.usar("symbolSprayer"); await b.arrastar([[100, 140], [140, 140], [180, 140]], [], { passos: 8 }); };
prova("symbolSprayer", { antes: comSimbolo, gesto: (b) => b.arrastar([[100, 140], [140, 140], [180, 140]], [], { passos: 8 }), prova: (x, y) => y.caixas.length > x.caixas.length && /symbol/i.test(JSON.stringify(y.doc.layers)) });
// Cada uma tem de fazer aos símbolos o que o nome diz, e não só «mudar alguma coisa».
const simbolos = (v) => v.nos.filter((n) => n.kind?.type === "symbolinstance").map((n) => ({ ...n, onde: n.kind.xf.slice(4), escala: Math.hypot(n.kind.xf[0], n.kind.xf[1]), volta: Math.abs(Math.atan2(n.kind.xf[1], n.kind.xf[0])) }));
const espalhados = (v) => { const s = simbolos(v); const m = [0, 1].map((i) => s.reduce((a, k) => a + k.onde[i], 0) / s.length); return s.reduce((a, k) => a + Math.hypot(k.onde[0] - m[0], k.onde[1] - m[1]), 0); };
const eram = (x, k) => simbolos(x).find((n) => n.id === k.id);
const DOS_SIMBOLOS = {
  symbolShifter: (x, y) => simbolos(y).some((k) => k.onde[0] - eram(x, k).onde[0] > 2),
  symbolScruncher: (x, y) => espalhados(y) < espalhados(x) - 0.5,
  symbolSizer: (x, y) => simbolos(y).some((k) => k.escala > eram(x, k).escala * 1.03) && simbolos(y).every((k) => k.volta < 0.001),
  symbolSpinner: (x, y) => simbolos(y).some((k) => k.volta > 0.03) && simbolos(y).every((k) => Math.abs(k.escala - eram(x, k).escala) < 0.001),
  symbolScreener: (x, y) => simbolos(x).every((k) => (k.opacity ?? 1) === 1) && simbolos(y).some((k) => (k.opacity ?? 1) < 0.98),
};
for (const [id, fez] of Object.entries(DOS_SIMBOLOS)) prova(id, { antes: pulverizado, gesto: (b) => b.arrastar([[120, 140], [150, 150]], [], { passos: 8 }), prova: (x, y) => fez(x, y) || JSON.stringify([simbolos(x), simbolos(y)]).slice(0, 900) });
prova("symbolStainer", { antes: (b) => pulverizado(b, "#cc3333"), opcoes: { cor: "#1f55e0" }, gesto: (b) => b.arrastar([[120, 140], [150, 150]], [], { passos: 8 }), prova: (x, y) => mudou(x, y) && ([...JSON.stringify(y.doc).matchAll(/"color":\{"b":([\d.]+),"g":[\d.]+,"model":"rgb","r":([\d.]+)/g)].some(([, a, v]) => Number(a) > Number(v) + 0.1) || "nenhum símbolo ficou azul") }); // o branco não se tinge
prova("symbolStyler", { antes: pulverizado, gesto: async (b) => { await b.painel("marca"); await b.carregar("[data-estilo=Sunshine]", "estilos"); await b.painel("aspecto"); await b.arrastar([[120, 140], [150, 150]], [], { passos: 8 }); }, prova: (x, y) => simbolos(y).some((k, i) => { const cor = (n) => JSON.stringify(n.appearance ?? n.kind).includes('"g":0.69019'); return cor(k) && !cor(simbolos(x)[i]); }) || JSON.stringify(simbolos(y)).slice(0, 700) });

// ── Gráficos ──
for (const id of ["columnGraph", "stackedColumnGraph", "barGraph", "stackedBarGraph", "lineGraph", "areaGraph", "scatterGraph", "pieGraph", "radarGraph"]) {
  forma(id, (b) => b.arrastar([[60, 60], [220, 200]]), (x, y) => y.caixas.length > x.caixas.length && /graph/i.test(JSON.stringify(y.doc.layers)) && JSON.stringify(y.doc.layers).toLowerCase().includes(id.replace("Graph", "").toLowerCase()) || JSON.stringify(y.nos[0]?.kind).slice(0, 300));
}

// ── Perspectiva ──
prova("perspectiveGrid", { antes: (b) => b.usar("perspectiveGrid"), gesto: async (b) => { const g = (await b.ler("perspective.grid.get")).grid; await b.arrastar([[g.vpLeft, g.horizon], [g.vpLeft + 30, g.horizon]]); }, prova: (x, y) => { const g = (v) => JSON.stringify(v.doc).match(/"vpLeft":(-?[\d.]+)/)?.[1]; return Math.abs(g(y) - g(x) - 30) < 2 || `o ponto de fuga foi de ${g(x)} para ${g(y)}`; } });
prova("perspectiveSelection", { antes: async (b) => { await b.usar("perspectiveGrid"); await b.rect(170, 100, 30, 30); }, gesto: async (b) => { await b.arrastar([[185, 115], [200, 130]]); }, prova: (x, y) => { const [a, d] = [x, y].map((v) => v.caixas.at(-1).bounds); return d.x - a.x > 8 && d.y - a.y > 5 && Math.abs(d.height - a.height) > 0.1 || JSON.stringify([a, d]); } }); // em perspectiva, quem anda muda de tamanho
