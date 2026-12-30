// Os comandos dos menus, os efeitos, as opções de cada ferramenta e os botões dos painéis: cada um se usa no ecrã e tem de
// mudar alguma coisa, sem erro. O que não muda nada é um botão morto. Corre com vetor-navegador.mjs («comandos», «efeitos»…).
import { modeloDaPlaca } from "../src/ecras/vetor/placa.ts";
import { bancada } from "./vetor-ferramentas.mjs";

const j = JSON.stringify;
/** O que tem de estar no desenho e escolhido antes de cada comando; o resto usa dois rectângulos sobrepostos. */
const CENAS = {
  dois: async (b) => { await b.rect(50, 50, 80, 80); await b.cor("#d92d20"); await b.nada(); await b.rect(100, 100, 80, 70); await b.tudo(); },
  aberto: async (b) => { await b.linha([60, 60], [120, 60]); await b.linha([130, 70], [200, 120]); await b.tudo(); },
  texto: async (b) => { await b.usar("type"); await b.clicar([60, 100]); await b.escrever("Olá \"mundo\" outra vez"); await b.tecla("Escape"); await b.usar("selection"); await b.tudo(); },
  area: async (b) => { await b.usar("type"); await b.arrastar([[60, 60], [200, 160]]); await b.escrever("Numa caixa"); await b.tecla("Escape"); await b.usar("selection"); await b.tudo(); },
  nada: async (b) => { await CENAS.dois(b); await b.nada(); },
  de_cima: async (b) => { await CENAS.dois(b); await b.nada(); await b.usar("selection"); await b.clicar([170, 160]); },
  de_baixo: async (b) => { await CENAS.dois(b); await b.nada(); await b.usar("selection"); await b.clicar([60, 60]); },
};
const depoisDe = (cena, ...ids) => async (b) => { await CENAS[cena](b); for (const i of ids) { await b.comando(i); await b.aceitar(); } };
const ANTES = {
  "edit.paste": depoisDe("dois", "edit.copy"), "edit.pasteInFront": depoisDe("dois", "edit.copy"), "edit.pasteInBack": depoisDe("dois", "edit.copy"), "edit.pasteInPlace": depoisDe("dois", "edit.copy"), "edit.pasteOnAllArtboards": depoisDe("dois", "edit.copy"),
  "edit.redo": async (b) => { await CENAS.dois(b); await b.comando("object.group"); await b.tecla("Control+z"); },
  "object.transformAgain": async (b) => { await CENAS.dois(b); await b.usar("selection"); await b.arrastar([[110, 110], [120, 120]]); },
  "object.ungroup": depoisDe("dois", "object.group"), "object.isolate": depoisDe("dois", "object.group"), "object.exitIsolation": depoisDe("dois", "object.group", "object.isolate"),
  "object.unlockAll": depoisDe("dois", "object.lock"), "object.showAll": depoisDe("dois", "object.hide"),
  "object.arrange.bringToFront": CENAS.de_baixo, "object.arrange.bringForward": CENAS.de_baixo, "object.arrange.sendToBack": CENAS.de_cima, "object.arrange.sendBackward": CENAS.de_cima,
  "object.arrange.sendToCurrentLayer": async (b) => { await CENAS.dois(b); await b.painel("camadas"); await b.carregar("[data-painel=camadas] header .foto-linha button", "camadas"); await b.tudo(); },
  "object.lock.above": CENAS.de_baixo, "object.hide.above": CENAS.de_baixo,
  "object.lock.otherLayers": async (b) => { await CENAS.dois(b); await b.painel("camadas"); await b.carregar("[data-painel=camadas] header .foto-linha button", "camadas"); await b.tudo(); },
  "object.resetBoundingBox": async (b) => { await CENAS.de_cima(b); await b.usar("rotate"); await b.arrastar([[180, 135], [160, 170]]); await b.usar("selection"); },
  "object.expandBrush": async (b) => { await b.linha([60, 60], [180, 60]); await b.painel("marca"); await b.carregar("[data-painel=pinceis] li button", "pinceis"); await b.painel("aspecto"); await b.tudo(); },
  "edit.colors.toRGB": depoisDe("dois", "edit.colors.toCMYK"),
  "imageTrace.make": depoisDe("dois", "object.rasterize:transparent"), "imageTrace.makeAndExpand": depoisDe("dois", "object.rasterize:transparent"),
  "type.changeCase": async (b) => { await b.usar("type"); await b.clicar([60, 100]); await b.escrever("OLÁ mundo. oUTRA vez"); await b.tecla("Escape"); await b.usar("selection"); await b.tudo(); },
  "type.smartPunctuation": async (b) => { await b.usar("type"); await b.clicar([60, 100]); await b.escrever("Olá... 1 -- 2"); await b.tecla("Escape"); await b.usar("selection"); await b.tudo(); },
  "vt.ver.repor_rotacao": async (b) => { await CENAS.dois(b); await b.usar("rotateView"); await b.arrastar([[240, 140], [140, 240]]); },
  "vt.ver.ajustar": async (b) => { await CENAS.dois(b); await b.comando("vt.ver.mais"); },
  "path.join": CENAS.aberto, "path.average": CENAS.aberto,
  "object.path.divideObjectsBelow": CENAS.de_cima, "object.path.cleanUp": async (b) => { await b.usar("pen"); await b.clicar([60, 60]); await b.tecla("Escape"); await b.usar("selection"); },
  "object.path.simplify": async (b) => { await b.usar("pencil"); await b.arrastar([[60, 60], [90, 80], [120, 55], [150, 95], [190, 60]], [], { passos: 10 }); await b.tudo(); },
  "object.path.smooth": async (b) => { await b.usar("pen"); for (const p of [[60, 60], [90, 100], [120, 55], [150, 105], [190, 60]]) await b.clicar(p); await b.tecla("Escape"); await b.tudo(); },
  "object.clippingMask.release": depoisDe("dois", "object.clippingMask.make"), "object.clippingMask.editContents": depoisDe("dois", "object.clippingMask.make"),
  "object.compoundPath.release": depoisDe("dois", "object.compoundPath.make"), "object.compoundShape.release": depoisDe("dois", "object.compoundShape.make"), "object.compoundShape.expand": depoisDe("dois", "object.compoundShape.make"),
  ...Object.fromEntries(["options", "reverseFrontToBack", "reverseSpine", "replaceSpine", "release", "expand"].map((k) => [`object.blend.${k}`, depoisDe("dois", "object.blend.make")])),
  ...Object.fromEntries(["release", "expand", "editContents"].map((k) => [`object.envelope.${k}`, async (b) => { await CENAS.dois(b); await b.comando("object.envelope.makeWithTopObject"); }])),
  ...Object.fromEntries(["release", "expand"].map((k) => [`object.repeat.${k}`, depoisDe("dois", "object.repeat.grid")])),
  "symbol.breakLink": async (b) => { await CENAS.dois(b); await b.comando("symbol.new"); await b.tudo(); },
  "type.convertToPointType": CENAS.area, "type.fitHeadline": CENAS.area,
  "type.orientation.horizontal": async (b) => { await CENAS.texto(b); await b.comando("type.orientation.vertical"); },
  "select.all": CENAS.nada, "select.allOnArtboard": CENAS.nada, "select.inverse": CENAS.de_cima, "select.nextBelow": CENAS.de_cima, "select.nextAbove": CENAS.de_baixo,
  "select.reselect": async (b) => { await CENAS.nada(b); await b.usar("selection"); await b.clicar([60, 60]); await b.comando("select.same.appearance"); await b.nada(); },
  "select.object.openPaths": async (b) => { await b.linha([60, 60], [120, 60]); await b.nada(); }, "select.object.textObjects": async (b) => { await CENAS.texto(b); await b.nada(); },
  "select.object.strayPoints": async (b) => { await b.usar("pen"); await b.clicar([60, 60]); await b.tecla("Escape"); await b.nada(); },
  "select.object.clippingMasks": async (b) => { await CENAS.dois(b); await b.comando("object.clippingMask.make"); await b.nada(); },
  "view.guides.release": depoisDe("dois", "view.guides.make"), "view.guides.clear": depoisDe("dois", "view.guides.make"), "view.guides.lock": depoisDe("dois", "view.guides.make"),
};
const SAME = async (b, id) => {
  if (id.endsWith("fontFamily")) { for (const y of [80, 140]) { await b.usar("type"); await b.clicar([60, y]); await b.escrever("Olá"); await b.tecla("Escape"); } await b.usar("selection"); await b.clicar([64, 76]); return; }
  if (id.endsWith("symbolInstance")) { await b.rect(20, 20, 20, 20); await b.comando("symbol.new"); await b.tudo(); await b.comando("edit.copy"); await b.comando("edit.pasteInFront"); await b.usar("selection"); await b.nada(); await b.clicar([30, 30]); return; }
  await b.rect(50, 50, 30, 30); await b.rect(100, 50, 30, 30); await b.nada(); await b.usar("selection"); await b.clicar([65, 65]);
};
/** Fazem o que dizem sem mudar o desenho nem a selecção: aqui basta não darem erro. */
const SO_SEM_ERRO = new Set(["edit.copy", "object.path.cleanUp"]);
/** Os valores de origem não mexem em nada (mover 0, escalar a 100%): escreve-se outro no primeiro número. */
const COM_VALOR = new Set(["object.move", "object.scale", "object.transformEach"]);

export async function testarComandos(c, { so = "comandos", aoAcabar = () => undefined, parte = [0, 1], nomes = [] } = {}) {
  const b = bancada(c);
  const saida = [];
  const dizer = (id, ok, motivo = "") => { const x = { id, ok, motivo: String(motivo).slice(0, 400) }; saida.push(x); aoAcabar(x); };
  const nossos = (v) => v.filter((x, i) => (nomes.length ? nomes.includes(x) : i % parte[1] === parte[0]));
  await c.js(() => { window.__hnTeste.tema("claro"); localStorage.setItem("vetor.reguas", "1"); });
  const foto = async () => { const v = await b.vetor(); const e = await c.js(() => { const x = window.__hnTeste.vetor(); return { s: x.estado.documento.selection, v: x.vista, iso: x.estado.documento.isolation ?? null, g: x.estado.guiasTrancadas }; }); return { d: j(await b.doc()), e: j(e), erro: v.erro, n: v.escolhidos }; };
  const semErros = async () => { const e = await c.erros(); if (e.length) throw new Error(`consola: ${e.join(" | ")}`); };
  /** Se abriu uma janela de valores, aceita-os. */
  const aceitar = async (cru) => {
    const abriu = await c.js(() => Boolean(document.querySelector("dialog[open] .vetor-valores")));
    if (abriu) {
      await b.espera(150);
      if (COM_VALOR.has(cru)) await c.js(() => { const x = document.querySelector("dialog[open] .vetor-numero input"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(x, "20"); x.dispatchEvent(new Event("input", { bubbles: true })); x.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
      await b.espera(50);
      await c.js(() => document.querySelector("dialog[open] .vetor-valores [type=submit]").click()); }
    await b.quieto();
    if (abriu) await b.ate(() => c.js(() => !document.querySelector("dialog[open]")), `a janela não fechou: ${await c.js(() => document.querySelector("dialog[open]")?.innerText ?? "")}`, 15_000).catch(async (e) => { await c.js(() => document.querySelector("dialog[open]")?.querySelector("button")?.click()); throw e; });
    return abriu;
  };
  b.aceitar = aceitar;

  if (so === "comandos") {
    await b.nova();
    const ids = await c.js(async () => {
      const um = () => new Promise((ok) => setTimeout(ok, 20));
      const v = [];
      for (const topo of document.querySelectorAll(".vetor-menu-topo > button")) {
        if (["ficheiro", "efeito"].includes(topo.dataset.menu)) continue;
        topo.click(); await um();
        const ver = () => document.querySelectorAll(".vetor-menus [role=menu] [data-comando]").forEach((x) => v.push(x.dataset.comando));
        ver();
        const n = document.querySelectorAll(".vetor-menus [role=menu] > div > [aria-expanded]").length;
        for (let i = 0; i < n; i++) { document.querySelectorAll(".vetor-menus [role=menu] > div > [aria-expanded]")[i].click(); await um(); ver(); }
        topo.click(); await um();
      }
      return [...new Set(v)];
    });
    for (const id of nossos(ids)) {
      const cru = id.split(":")[0];
      try {
        await b.nova();
        await (ANTES[cru] ?? (cru.startsWith("select.same.") ? (x) => SAME(x, cru) : cru.startsWith("type.") ? CENAS.texto : CENAS.dois))(b);
        const antes = await foto();
        const visto = await c.js(() => document.querySelector(".foto-recado")?.innerText ?? "");
        await b.comando(id);
        await aceitar(cru);
        const depois = await foto();
        if (depois.erro) throw new Error(depois.erro);
        const recado = await c.js(() => document.querySelector(".foto-recado")?.innerText ?? "");
        if (antes.d === depois.d && antes.e === depois.e && !SO_SEM_ERRO.has(cru) && id !== "ver.reguas") throw new Error(`não mudou nada${recado && recado !== visto ? ` — ${recado}` : ""}`);
        await semErros();
        dizer(id, true);
      } catch (e) { await c.tirar(`FALHOU-comando-${id.replace(/[^\w.]/g, "_")}.png`).catch(() => undefined); dizer(id, false, e.message); }
    }
  }

  if (so === "efeitos") {
    await b.nova(); await CENAS.dois(b);
    const abrirPainel = () => c.js(() => { const x = document.querySelector("[data-painel=efeitos] > header > button"); if (x.getAttribute("aria-expanded") === "false") x.click(); });
    await abrirPainel(); await b.quieto();
    const ids = await c.js(() => [...document.querySelectorAll("[data-painel=efeitos] select option")].map((o) => o.value).filter(Boolean));
    if (ids.length !== 30) dizer("lista", false, `só ${ids.length} efeitos`);
    for (const id of nossos(ids)) {
      try {
        await b.nova(); await CENAS.dois(b);
        const antes = await foto();
        await c.js((x) => { const s = document.querySelector("[data-painel=efeitos] select"); s.value = x; s.dispatchEvent(new Event("change", { bubbles: true })); }, id);
        await b.quieto(); await b.espera(120);
        let agora = await foto();
        if (agora.erro) throw new Error(agora.erro);
        if (antes.d === agora.d) throw new Error("não mudou nada");
        const campos = await c.js(() => [...document.querySelectorAll("[data-painel=efeitos] fieldset label")].map((x) => x.innerText.trim().split("\n")[0]));
        const cru = campos.filter((x) => !x || x.startsWith("vt."));
        if (cru.length) throw new Error(`sem nome: ${campos.join(", ")}`);
        // Cada campo muda o que o efeito faz.
        for (let i = 0; i < campos.length; i++) {
          const antesDele = agora.d;
          await c.js((k) => {
            const x = document.querySelectorAll("[data-painel=efeitos] fieldset label")[k]?.querySelector("input, select");
            if (x.type === "checkbox") return x.click();
            const por = (v) => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(x), "value").set.call(x, v); };
            if (x.tagName === "SELECT") { por([...x.options].find((o) => o.value !== x.value).value); return void x.dispatchEvent(new Event("change", { bubbles: true })); }
            if (x.type === "color") { por("#1f55e0"); return void x.dispatchEvent(new Event("change", { bubbles: true })); }
            else { const n = parseFloat(x.value.replace(",", ".")) || 0; por(String(n > 0 ? n * 0.5 : n + 1).replace(".", ",")); }
            x.dispatchEvent(new Event("input", { bubbles: true }));
            x.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
          }, i);
          await b.quieto(); await b.espera(80);
          agora = await foto();
          if (agora.erro) throw new Error(`«${campos[i]}»: ${agora.erro}`);
          if (agora.d === antesDele) throw new Error(`«${campos[i]}» não muda nada (campos: ${campos.join(", ")})`);
        }
        await c.tirar(`efeito-${id}.png`);
        await semErros();
        dizer(id, true, campos.join(", "));
      } catch (e) { await c.tirar(`FALHOU-efeito-${id}.png`).catch(() => undefined); dizer(id, false, e.message); }
    }
  }

  if (so === "opcoes") {
    await b.nova();
    const ids = await c.js(async () => {
      const um = () => new Promise((ok) => setTimeout(ok, 20));
      const v = new Set();
      const ver = () => document.querySelectorAll(".vetor-ferramentas [data-ferramenta], .vetor-menu [data-ferramenta]").forEach((x) => v.add(x.dataset.ferramenta));
      ver();
      for (const s of document.querySelectorAll(".vetor-grupo .vetor-seta")) { s.click(); await um(); ver(); document.querySelector(".foto-fora")?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); await um(); }
      return [...v];
    });
    for (const id of nossos(ids)) {
      try {
        await b.usar(id);
        // A cor de tingir os símbolos não é opção da ferramenta: é a de preencher.
        const lerOpcoes = () => c.js(() => { const e = window.__hnTeste.vetor().estado; return JSON.stringify([e.opcoes ?? {}, e.tintas.fill]); });
        const n = await c.js(() => document.querySelectorAll(".foto-opcoes [data-opcao]").length);
        const nomes = [];
        for (let i = 0; i < n; i++) {
          const antes = await lerOpcoes();
          const nome = await c.js((k) => {
            const e = document.querySelectorAll(".foto-opcoes [data-opcao]")[k];
            if (!e) return null;
            const x = e.matches("input, select, button") ? e : e.querySelector("input, select, button");
            const nome = `${e.dataset.opcao}=${(e.innerText || x.getAttribute("aria-label") || "").trim().split("\n")[0]}`;
            if (x.disabled) return `${nome} (apagada)`;
            if (x.type === "checkbox" || x.tagName === "BUTTON") return x.click(), nome;
            const por = (v) => Object.getOwnPropertyDescriptor(Object.getPrototypeOf(x), "value").set.call(x, v);
            if (x.tagName === "SELECT") { const o = [...x.options].find((y) => y.value !== x.value); if (!o) return `${nome} (só uma)`; por(o.value); return x.dispatchEvent(new Event("change", { bubbles: true })), nome; }
            if (x.type === "color") { por("#1f55e0"); return x.dispatchEvent(new Event("change", { bubbles: true })), nome; }
            else { const n = parseFloat(x.value.replace(",", ".")); por(String(Number.isFinite(n) && n > 1 ? Math.max(1, Math.round(n * 0.6)) : 1.5).replace(".", ",")); }
            x.dispatchEvent(new Event("input", { bubbles: true })); x.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
            return nome;
          }, i);
          await b.quieto(); await b.espera(60);
          const v = await b.vetor();
          if (v.erro) throw new Error(`${nome}: ${v.erro}`);
          if (nome === null || /\((apagada|só uma)\)$/.test(nome)) { if (nome) nomes.push(nome); continue; }
          if ((await lerOpcoes()) === antes) throw new Error(`${nome} não muda nada`);
          nomes.push(nome);
        }
        await semErros();
        dizer(id, true, nomes.join("; "));
      } catch (e) { dizer(id, false, e.message); await c.js(() => document.querySelector(".foto-recado .foto-ic")?.click()).catch(() => undefined); }
    }
  }

  if (so === "paineis") {
    for (const [tema, lingua] of nossos([["claro", "pt"], ["escuro", "pt"], ["escuro", "en"], ["claro", "fr"], ["escuro", "it"], ["claro", "es"]])) {
      try {
        await c.js((a, l) => { window.__hnTeste.tema(a); localStorage.setItem("hn-estudio.lingua-escolhida", l); }, tema, lingua);
        // A língua lê-se ao arrancar.
        await c.recarregar?.();
        await c.js((a) => window.__hnTeste.tema(a), tema);
        for (const [cena, painel] of [["dois", "aspecto"], ["texto", "aspecto"], ["dois", "camadas"], ["dois", "marca"]]) {
          await b.nova(); await CENAS[cena](b); await b.painel(painel);
          await c.js(() => document.querySelectorAll(".vetor-seccao > header > button[aria-expanded=false]").forEach((x) => x.click()));
          await b.espera(200);
          const mal = await c.js(() => {
            const v = [];
            const p = document.querySelector(".vetor-painel");
            if (p.scrollWidth > p.clientWidth + 1) v.push(`painel mais largo: ${p.scrollWidth} > ${p.clientWidth}`);
            for (const x of document.querySelectorAll(".vetor button, .vetor label, .vetor span, .vetor option")) if (/^(vt|f)\.[a-z_.]+$/i.test(x.textContent.trim())) v.push(`por traduzir: ${x.textContent}`);
            for (const x of document.querySelectorAll(".vetor button")) if (!x.textContent.trim() && !x.getAttribute("aria-label")) v.push(`botão sem nome: ${x.outerHTML.slice(0, 120)}`);
            return v;
          });
          await c.tirar(`painel-${painel}-${cena}-${tema}-${lingua}.png`);
          if (mal.length) throw new Error(`${painel}: ${mal.join(" | ")}`);
        }
        await semErros();
        dizer(`paineis ${tema} ${lingua}`, true);
      } catch (e) { dizer(`paineis ${tema} ${lingua}`, false, e.message); }
    }
  }

  // Quanto demora uma tela a chegar do motor ao ecrã, a arrastar um objecto entre trezentos, pelos dois caminhos.
  if (so === "arrasto") {
    try {
      await b.nova();
      // Trezentos à mão demoravam minutos: aqui mede-se o arrasto, não o desenhar.
      await c.js(async () => { for (let i = 0; i < 300; i++) await window.__TAURI_INTERNALS__.invoke("vetor_pedir", { pedido: { pedido: "fazer", id: "shape.rectangle", p: { x: 10 + (i % 20) * 12, y: 10 + Math.floor(i / 20) * 12, width: 9, height: 9 } }, partilhada: false }); });
      await b.usar("selection"); await b.situar();
      const v = await b.vetor();
      const medir = (partilhada) => c.js(async (vista, partilhada) => {
        const mandar = async (t, x, y) => {
          const de = performance.now();
          const r = await window.__TAURI_INTERNALS__.invoke("vetor_pedir", { pedido: { pedido: "ponteiro", vista, eventos: [{ t, x, y, m: "" }] }, partilhada });
          const b = r instanceof ArrayBuffer ? r : new Uint8Array(r).buffer;
          const q = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, new DataView(b).getUint32(0, true))));
          return { ms: performance.now() - de, motor: q.ms[1], tela: q.tela, veio: Boolean(q.partilhada) };
        };
        const no = (x, y) => [(x - vista.x) * vista.zoom, (y - vista.y) * vista.zoom];
        await mandar("baixo", ...no(14, 14));
        const v = [];
        for (let i = 1; i <= 60; i++) v.push(await mandar("arrasta", ...no(14 + i, 14 + i)));
        await mandar("cima", ...no(14, 14));
        const meio = (k) => v.map((x) => x[k]).sort((a, b) => a - b)[30].toFixed(1);
        return { tudo: meio("ms"), motor: meio("motor"), tela: v[30].tela, veio: v[30].veio };
      }, v.vista, partilhada);
      const a = await medir(false);
      // O rectângulo volta ao sítio: sem isso a segunda passagem arrastava em falso e não havia tela para medir.
      await c.js(async () => { for (const id of ["edit.undo", "select.none"]) await window.__TAURI_INTERNALS__.invoke("vetor_pedir", { pedido: { pedido: "fazer", id, p: {} }, partilhada: false }); });
      const p = await medir(true);
      if (!a.tela || !p.tela) throw new Error(`falta a tela de uma das passagens e não se mediu nada: ${JSON.stringify([a, p])}`);
      if (c.partilha && !p.veio) throw new Error(`a memória partilhada não ligou: ${await c.js(() => window.__hnTeste.vetorSemMemoria ?? "sem razão dita")}; tela ${a.tela.join(" × ")}, por resposta ${a.tudo} ms (motor ${a.motor})`);
      dizer("arrasto", true, `tela ${a.tela.join(" × ")}; por resposta ${a.tudo} ms (motor ${a.motor}); ${p.veio ? `memória partilhada ${p.tudo} ms (motor ${p.motor})` : "sem memória partilhada aqui"}`);
    } catch (e) { dizer("arrasto", false, e.message); }
  }

  // O que uma pessoa faz sem pensar, e que já esteve errado.
  if (so === "mao") {
    const passo = async (id, f) => { try { await b.nova(); await f(); await semErros(); dizer(id, true); } catch (e) { await c.tirar(`FALHOU-${id.replace(/\W+/g, "_")}.png`).catch(() => undefined); dizer(id, false, e.message); } };
    const verdade = (x, porque) => { if (!x) throw new Error(porque); };
    const larguras = async () => (await b.caixas()).sort((x, y) => x.bounds.x - y.bounds.x).map((k) => Math.round(k.bounds.width)); // da esquerda para a direita
    const noCampo = (f) => c.js(f);
    const prancheta = (id) => c.js((k) => { const s = document.querySelector(`[data-painel="${k}"] > header > button`); if (s?.getAttribute("aria-expanded") === "false") s.click(); }, id);
    await passo("um número no painel é para o objecto que estava escolhido", async () => {
      await b.rect(30, 30, 40, 40); await b.rect(150, 150, 40, 40); await b.usar("selection"); await b.clicar([50, 50]); await b.painel("aspecto"); await prancheta("transformar");
      const antes = await larguras();
      await noCampo(() => { const i = [...document.querySelectorAll(".vetor-lado .vetor-numero")].find((x) => x.innerText.startsWith("Largura")).querySelector("input"); i.focus(); i.select(); });
      await b.escrever("30");
      await b.clicar([170, 170]);
      const depois = await larguras();
      verdade(depois[0] === Math.round(30 * 72 / 25.4) && depois[1] === antes[1], `antes ${antes}, depois ${depois}`);
    });
    await passo("cortar uma palavra não corta o título", async () => {
      await b.usar("type"); await b.clicar([60, 100]); await b.escrever("Um dois");
      for (let i = 0; i < 4; i++) await b.tecla("Shift+ArrowLeft");
      await b.tecla("Control+x"); await b.quieto();
      verdade((await c.js(() => navigator.clipboard.readText())) === "dois", "a palavra não foi para a área de transferência");
      await b.tecla("Home"); await b.tecla("Control+v"); await b.quieto(); await b.tecla("Escape");
      verdade(j(await b.doc()).includes("doisUm "), "a palavra não se colou onde estava o cursor");
    });
    await passo("«Colar» do menu traz o que se copiou noutro programa", async () => {
      await c.js(() => navigator.clipboard.writeText("Vim de fora"));
      await b.comando("edit.paste"); await b.quieto();
      await b.ate(async () => j(await b.doc()).includes("Vim de fora"), "não colou");
    });
    await passo("os atalhos respondem depois de mexer numa lista ou num número", async () => {
      await b.rect(30, 30, 60, 60); await b.usar("selection"); await b.clicar([60, 60]);
      await c.js(() => document.querySelector(".vetor-lado select").focus());
      await b.tecla("Delete"); await b.quieto();
      verdade((await b.caixas()).length === 0, "o apagar não chegou ao desenho");
      await b.tecla("Control+z"); await b.quieto();
      verdade((await b.caixas()).length === 1, "o Ctrl+Z não chegou ao desenho");
    });
    await passo("um arrasto que acaba em cima do painel conclui-se", async () => {
      // Sem prender o rato, que é o que se viu no Windows.
      await c.js(() => { window.__prender = Element.prototype.setPointerCapture; Element.prototype.setPointerCapture = () => undefined; });
      try { await b.usar("rectangle"); await b.arrastar([[200, 100], [500, 200]]); } finally { await c.js(() => { Element.prototype.setPointerCapture = window.__prender; }); }
      const k = await larguras();
      verdade(k.length === 1 && Math.abs(k[0] - 300) <= 2, `larguras ${k}`);
    });
    await passo("uma guia puxa-se de cada régua", async () => {
      const v = await b.vetor(); const antes = await b.doc();
      const puxar = async (de, ate) => { await c.mover(...de); await c.baixo(); for (const k of [0.3, 0.7, 1]) await c.mover(de[0] + (ate[0] - de[0]) * k, de[1] + (ate[1] - de[1]) * k); await c.cima(); await b.quieto(); };
      const [x, y] = [v.x + (100 - v.vista.x) * v.vista.zoom, v.y + (100 - v.vista.y) * v.vista.zoom];
      await puxar([x, v.y - 8], [x, y]); await puxar([v.x - 8, y], [x, y]);
      const depois = j(await b.doc());
      const n = (depois.match(/"vertical":/g) ?? []).length - (j(antes).match(/"vertical":/g) ?? []).length;
      verdade(n === 2, `ficaram ${n} guias`); await c.tirar("mao-guias.png");
    });
    await passo("passar pela ferramenta de tingir não muda a cor base", async () => {
      const base = () => c.js(() => window.__hnTeste.vetor().estado.tintas.fill?.color?.hex);
      await b.nada(); await b.cor("#d92d20"); await b.quieto();
      await b.usar("symbolStainer"); await b.quieto();
      const amostra = await c.js(() => document.querySelector("[data-opcao=cor] input").value);
      await b.usar("selection"); await b.quieto(); const hex = await base();
      verdade(amostra === "#d92d20" && hex === "#d92d20", `a amostra diz ${amostra} e a base ficou ${hex}`);
    });
    await passo("a grelha vê-se", async () => {
      const riscos = () => c.js(() => { const k = document.querySelectorAll(".vetor-tela canvas")[1]; const d = k.getContext("2d").getImageData(0, 0, k.width, k.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; });
      const sem = await riscos(); await c.js(() => document.querySelector(".vetor-tela").focus()); await b.tecla("Control+'"); await b.quieto();
      verdade((await riscos()) > sem + 5000, "não se desenhou"); await c.tirar("mao-grelha.png"); await b.tecla("Control+'"); await b.quieto();
      verdade((await riscos()) <= sem, "não se apagou");
    });
    await passo("uma prancheta nova fica à vista", async () => {
      await b.painel("camadas"); await b.carregar("[data-painel=pranchetas] header .foto-linha button", "pranchetas"); await b.espera(200);
      const v = await b.vetor(); const d = await b.ler("document.inspect", {}); const p = d.artboards[1];
      verdade((p.x + p.width - v.vista.x) * v.vista.zoom < (await c.js(() => document.querySelector(".vetor-tela").clientWidth)), "ficou fora do ecrã");
    });
    await passo("carregar duas vezes numa medida cria um só desenho", async () => {
      await b.rect(30, 30, 60, 60); await c.js(() => window.__hnTeste.ir("vetor")); await b.ate(() => c.js(() => Boolean(document.querySelector("[data-medida=a4]:not(:disabled)"))), "a página não abriu");
      const n = () => c.js(async () => (await window.__TAURI_INTERNALS__.invoke("vetor_trabalhos")).length);
      const antes = await n(); await c.js(() => { const x = document.querySelector("[data-medida=a4]"); x.click(); x.click(); }); await b.ate(b.vetor, "não abriu"); await b.espera(500);
      verdade((await n()) === antes + 1, `criou ${(await n()) - antes}`);
    });
  }
  if (so === "ficheiros") {
    const aSeguir = (x) => c.js((y) => { window.__hnTeste.vetorAbrir = y; }, x);
    const passo = async (id, f) => { try { const r = await f(); await semErros(); dizer(id, true, typeof r === "string" ? r : ""); } catch (e) { await c.tirar(`FALHOU-${id.replace(/\W+/g, "_")}.png`).catch(() => undefined); dizer(id, false, e.message); } };
    const inicio = async () => { await c.js(() => window.__hnTeste.ir("vetor")); await b.ate(() => c.js(() => Boolean(document.querySelector("[data-medida=a4]:not(:disabled)"))), "a página não abriu"); };
    const aberto = async () => { await b.ate(b.vetor, `não abriu: ${await c.js(() => document.querySelector("[role=alert]")?.innerText ?? "")}`, 20_000); await b.situar(); };
    const carregarEm = (alvo) => b.ate(() => c.js((a) => { const x = [...document.querySelectorAll(a.s)].find((y) => !y.disabled && (!a.t || y.innerText.includes(a.t))); x?.click(); return Boolean(x); }, alvo), `não há ${j(alvo)}`);
    const exportar = async (formato, mexer) => {
      await c.js(() => document.querySelector(".foto-topo .botao-principal").click());
      await b.espera(100);
      await carregarEm({ s: "dialog[open] .segmentos button", t: formato });
      await mexer?.();
      await b.espera(80);
      await carregarEm({ s: "dialog[open] .foto-fim .botao-principal" });
      for (;;) {
        const r = await b.ate(() => c.js(() => { const f = document.querySelector("dialog[open] .foto-feito"); if (f) return { feito: [...f.querySelectorAll(".foto-caminho")].map((x) => x.innerText), avisos: f.innerText }; const e = document.querySelector("dialog[open] .aviso-erro"); if (e) return { erro: e.innerText }; return document.querySelector("dialog[open] .foto-pergunta") ? { pergunta: true } : null; }), "não exportou", 30_000);
        if (r.erro) throw new Error(r.erro);
        if (r.pergunta) { await carregarEm({ s: "dialog[open] .foto-pergunta .botao-secundario" }); await b.espera(300); continue; }
        await carregarEm({ s: "dialog[open] .foto-fim button" });
        return r;
      }
    };
    const abrirCaminho = async (x) => { await inicio(); await aSeguir(x); await carregarEm({ s: ".botao-principal" }); await aberto(); await aSeguir(null); };
    const saidas = {};
    await inicio();
    await passo("abrir o pedido de placa", async () => {
      // Sem conta do Hub não há pedidos: abre-se o mesmo modelo como ficheiro, e diz-se.
      if (c.hub) { await carregarEm({ s: "[data-placa=p1]" }); await aberto(); }
      else { const x = `${c.pasta}/placa.svg`; c.escreverFicheiro(x, modeloDaPlaca({ parceiro: "Loja Exemplo & Filhos", escalao: "Ouro 50K", ano: 2026 }, { parceiro: "", escalao: "", ano: "", aviso: "EXEMPLO" })); await abrirCaminho(x); }
      const d = j(await b.doc());
      for (const x of ["Loja Exemplo & Filhos", "Ouro 50K", "2026"]) if (!d.includes(x)) throw new Error(`falta «${x}» no desenho`);
      const p = (await b.ler("document.inspect", {})).artboards[0];
      if (Math.abs(p.width - 300 * 72 / 25.4) > 1 || Math.abs(p.height - 200 * 72 / 25.4) > 1) throw new Error(`a folha não mede 300 × 200 mm: ${j(p)}`);
      await c.tirar("ficheiros-placa.png");
      if (!c.hub) return "sem conta do Hub: o modelo abriu-se como ficheiro, a lista dos pedidos não foi testada";
    });
    await passo("acertar o nome na placa com o rato e o teclado", async () => {
      const n = (await b.caixas()).find((x) => /parceiro/i.test(x.name) || x.name.includes("Loja Exemplo"));
      if (!n) throw new Error(`não achei o texto: ${j((await b.caixas()).map((x) => x.name))}`);
      await b.usar("selection");
      // Onde não há Arial (este ensaio também corre em Linux), o editor recusa e manda trocar a letra: é o que se faz.
      await b.clicar([n.bounds.x + n.bounds.width / 2, n.bounds.y + n.bounds.height / 2]);
      if (c.letraDoEnsaio) {
        const mudou = await b.ate(() => c.js((f) => {
          const cartao = document.querySelector("[data-painel=letra]");
          const abre = cartao?.querySelector("header > button");
          if (abre?.getAttribute("aria-expanded") === "false") abre.click();
          const x = [...(cartao?.querySelectorAll("select") ?? [])].find((k) => [...k.options].some((o) => o.value === f));
          if (!x) return false;
          Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(x, f);
          return x.dispatchEvent(new Event("change", { bubbles: true }));
        }, c.letraDoEnsaio), "o painel não deixa trocar a letra");
        if (mudou) await b.quieto();
      }
      await b.duploClique([n.bounds.x + n.bounds.width / 2, n.bounds.y + n.bounds.height / 2]);
      if ((await b.vetor()).ferramenta !== "type") throw new Error(`o duplo clique não passou à escrita: ${(await b.vetor()).ferramenta}`);
      await b.quieto(); await b.tecla("Control+a"); await b.escrever("Casa Inventada"); await b.tecla("Escape");
      const d = j(await b.doc());
      if (!d.includes("Casa Inventada") || d.includes("Loja Exemplo & Filhos")) throw new Error("o nome não mudou");
    });
    for (const f of ["PDF", "SVG", "AI", "EPS", "PNG"]) await passo(`exportar ${f}`, async () => { const r = await exportar(f); saidas[f] = r.feito[0]; if (c.ler(r.feito[0]).length < 200) throw new Error("ficheiro vazio"); return r.avisos.split("\n").slice(2).join(" · "); });
    await passo("PDF com sangria, marcas e CMYK", async () => {
      const r = await exportar("PDF", async () => { await c.js(() => { const x = [...document.querySelectorAll("dialog[open] .foto-visto input")]; for (const i of [1, 2, 3]) x[i].click(); const n = document.querySelector("dialog[open] .vetor-numero input"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(n, "3"); n.dispatchEvent(new Event("input", { bubbles: true })); n.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); }); });
      const t = c.ler(r.feito[0]).toString("latin1");
      const caixa = (n) => t.match(new RegExp(`/${n}\\s*\\[([^\\]]+)`))?.[1].trim().split(/\s+/).map(Number);
      const [corte, sangria] = [caixa("TrimBox"), caixa("BleedBox")];
      if (!corte || !sangria) throw new Error("sem caixas de corte e de sangria");
      const mm = ((sangria[2] - sangria[0] - (corte[2] - corte[0])) / 2) * 25.4 / 72;
      if (Math.abs(mm - 3) > 0.05) throw new Error(`sangria de ${mm} mm`);
      return `corte ${((corte[2] - corte[0]) * 25.4 / 72).toFixed(1)} mm, sangria ${mm.toFixed(2)} mm`;
    });
    for (const f of ["PDF", "SVG", "AI", "EPS", "PNG"]) await passo(`reabrir ${f}`, async () => {
      const antes = c.ler(saidas[f]);
      await abrirCaminho(saidas[f]);
      const k = await b.caixas();
      if (!k.length) throw new Error("abriu sem objectos");
      await b.rect(20, 20, 30, 30);
      await b.ate(async () => (await b.vetor()).guardado === "guardado", "não se guardou sozinho");
      if (!antes.equals(c.ler(saidas[f]))) throw new Error("mexeu no original");
      const aviso = await c.js(() => document.querySelector(".foto-recado-avisos")?.innerText.replace(/\s+/g, " ") ?? "");
      await c.tirar(`ficheiros-reaberto-${f}.png`);
      return `${k.length} objectos; original igual${aviso ? `; aviso: ${aviso.slice(0, 160)}` : ""}`;
    });
    if (c.hub) await passo("logótipo da marca: abrir, mudar, exportar", async () => {
      await inicio(); await carregarEm({ s: ".vetor-logotipos button" }); await aberto();
      if ((await b.caixas()).filter((x) => x.kind !== "Group").length < 2) throw new Error("faltam formas");
      await b.painel("marca"); await b.tudo(); await b.carregar("[data-painel=marca] .foto-amostras button:nth-child(2)", "marca");
      if (!/2e9e5b|46.*158.*91/i.test(j(await b.ler("paint.proxies", {}).catch(() => "")) + j(await b.doc()))) throw new Error("a cor da marca não entrou");
      await c.tirar("ficheiros-logotipo.png");
      const r = await exportar("SVG"); const s = c.ler(r.feito[0]).toString();
      if (/#1f55e0/i.test(s) || !/#2e9e5b/i.test(s)) throw new Error("o SVG não leva a cor nova");
    });
    await passo("três pranchetas, três ficheiros", async () => {
      await b.nova(); await b.rect(30, 30, 50, 50); await b.painel("camadas");
      for (let i = 0; i < 2; i++) { await b.carregar("[data-painel=pranchetas] header .foto-linha button", "pranchetas"); await b.espera(200); }
      const n = {};
      for (const f of ["SVG", "PNG", "EPS", "PDF", "AI"]) n[f] = (await exportar(f)).feito.length;
      if (n.SVG !== 3 || n.PNG !== 3 || n.EPS !== 3 || n.PDF !== 1 || n.AI !== 1) throw new Error(j(n));
      return j(n);
    });
    await passo("um ficheiro estragado diz porquê e não leva o trabalho", async () => {
      const x = `${c.pasta}/estragado.pdf`; c.escreverFicheiro(x, "isto não é um PDF");
      await inicio(); await aSeguir(x); await carregarEm({ s: ".botao-principal" });
      const r = await b.ate(() => c.js(() => document.querySelector("[role=alert]")?.innerText), "não disse nada"); await aSeguir(null); return r;
    });
  }
  return saida;
}
