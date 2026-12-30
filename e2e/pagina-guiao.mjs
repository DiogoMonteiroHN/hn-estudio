// A Página, função a função: faz-se no ecrã, com o rato e o teclado, e o resultado confere-se no documento que o motor tem ou
// no ficheiro que saiu. O guião não sabe onde corre: `c` é o rato e o teclado, do Playwright (pagina-navegador.mjs) ou do
// WebDriver (pagina.mjs). Cada grupo começa num documento novo e corre sozinho.
import assert from "node:assert/strict";
import { deflateSync, inflateSync } from "node:zlib";

const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const MENUS = { "menu-editar": "Editar", "menu-paginas": "Páginas", "menu-objecto": "Objecto", "menu-texto": "Texto", "menu-tabela": "Tabela", "menu-ver": "Ver" };
export const GRUPOS = ["texto", "ferramentas", "caixas", "objectos", "paginas", "caderno", "tabela", "marca", "colar", "aspecto", "exportar", ...Object.keys(MENUS), "reais"];

function crc(b) { let c = ~0; for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; }
/** Uma imagem de uma cor só, feita aqui: nenhuma prova usa imagens de ninguém. */
export function png(l, a) {
  const bloco = (tipo, d) => { const x = Buffer.concat([Buffer.from(tipo), d]); const s = Buffer.alloc(x.length + 8); s.writeUInt32BE(d.length); x.copy(s, 4); s.writeUInt32BE(crc(x), x.length + 4); return s; };
  const h = Buffer.alloc(13); h.writeUInt32BE(l); h.writeUInt32BE(a, 4); h[8] = 8; h[9] = 2;
  const linha = Buffer.concat([Buffer.from([0]), Buffer.alloc(l * 3, Buffer.from([31, 85, 224]))]);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), bloco("IHDR", h), bloco("IDAT", deflateSync(Buffer.concat(Array(a).fill(linha)))), bloco("IEND", Buffer.alloc(0))]);
}
/** O que o PDF diz, com os blocos comprimidos abertos. */
function dentroDoPdf(b) {
  const t = b.toString("latin1");
  let saida = t;
  for (const m of t.matchAll(/stream\r?\n/g)) { try { saida += inflateSync(b.subarray(m.index + m[0].length)).toString("latin1"); } catch { /* não é destes */ } }
  return saida;
}

export async function testar(c, { so = [], aoAcabar = () => {} } = {}) {
  const feitos = [];
  const ate = async (f, msg, ms = 15_000) => {
    for (const fim = Date.now() + ms; ; await espera(40)) {
      const r = await f();
      if (r) return r;
      if (Date.now() > fim) throw new Error(typeof msg === "function" ? await msg() : msg);
    }
  };
  const feito = async () => { await espera(30); await c.js(() => window.__hnTeste.paginaFeito?.()); };
  const estado = async () => { await feito(); return c.js(() => { const { vista, estado, ferramenta, erro, dados, guardado } = window.__hnTeste.pagina(); return { ...estado, vista, ferramenta, erro: erro && { codigo: erro.codigo, detalhe: erro.detalhe }, dados, guardado }; }); };
  const ler = (id, p = {}) => c.js(async (id, p) => {
    const r = await window.__TAURI_INTERNALS__.invoke("pagina_pedir", { pedido: { pedido: "ler", id, p }, partilhada: false });
    const b = r instanceof ArrayBuffer ? r : new Uint8Array(r).buffer;
    const v = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, new DataView(b).getUint32(0, true))));
    return "resultado" in v ? v.resultado : v;
  }, id, p);
  /** Onde está no ecrã um botão, um campo ou uma opção: pelo que lá está escrito, como quem o procura. */
  const onde = (sel, nome) => c.js((sel, nome) => {
    const limpo = (x) => x?.replace(/\s+/g, " ").trim();
    const v = [...document.querySelectorAll(sel)].filter((x) => x.getClientRects().length && (nome === null || limpo(x.getAttribute("aria-label")) === nome || limpo(x.textContent) === nome || limpo(x.querySelector(":scope > span.cresce, :scope > span:only-of-type")?.textContent) === nome));
    const e = v.at(-1);
    if (!e) return null;
    e.scrollIntoView({ block: "nearest" });
    const r = e.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, parado: !!e.disabled };
  }, sel, nome ?? null);
  const clicarEm = async (x, y) => { await c.mover(x, y); await c.baixo(); await c.cima(); };
  const clicar = async (sel, nome) => {
    const p = await ate(async () => { const r = await onde(sel, nome); return r && !r.parado && r; }, `não encontro para carregar: ${sel} ${nome ?? ""}`);
    await clicarEm(p.x, p.y);
    await feito();
  };
  const botao = (nome) => clicar("button", nome);
  /** Um campo de número: carrega-se, escreve-se por cima e confirma-se. */
  const numero = async (nome, valor, dentro = "") => {
    const sel = `${dentro} label`.trim();
    const p = await ate(() => c.js((sel, nome) => {
      const l = [...document.querySelectorAll(sel)].filter((x) => x.getClientRects().length && x.querySelector("input") && x.textContent.trim().startsWith(nome)).at(-1);
      const e = l?.querySelector("input");
      if (!e) return null;
      e.scrollIntoView({ block: "nearest" });
      const r = e.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, sel, nome), `não há o campo «${nome}»`);
    await clicarEm(p.x, p.y);
    await c.js(() => document.activeElement.select?.());
    await c.escrever(String(valor).replace(".", ","));
    await c.tecla(dentro === "dialog" ? "Tab" : "Enter"); // numa janela, o Enter é o «Aplicar» dela
    await feito();
  };
  /** Uma lista: o valor muda como quem escolhe. A lista aberta é do sistema, e o rato dos testes não lhe chega. */
  const escolher = async (nome, valor, dentro = "") => {
    await ate(() => c.js((dentro, nome, valor) => {
      const s = [...document.querySelectorAll(`${dentro} select`.trim())].filter((x) => x.getClientRects().length && (x.getAttribute("aria-label") === nome || x.closest("label")?.textContent.trim().startsWith(nome))).at(-1);
      if (!s || ![...s.options].some((o) => o.value === valor)) return false;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, valor);
      s.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }, dentro, nome, valor), `não há «${valor}» na lista «${nome}»`);
    await feito();
  };
  const menu = async (...nomes) => {
    await clicar("[data-menu]", nomes[0]);
    for (const n of nomes.slice(1, -1)) { const p = await ate(() => onde("[role=menuitem]", n), `não há o menu ${n}`); if (!(await c.js((n) => [...document.querySelectorAll("[role=menuitem][aria-expanded=true]")].some((x) => x.querySelector(".cresce")?.textContent === n), n))) { await clicarEm(p.x, p.y); await espera(60); } }
    const ultimo = nomes.at(-1);
    const p = await ate(() => c.js((n) => {
      const e = [...document.querySelectorAll("[role=menu] button, [role=menuitem], [role=menuitemcheckbox]")].filter((x) => x.getClientRects().length && (x.querySelector("span.cresce")?.textContent ?? x.textContent).trim() === n).at(-1);
      if (!e) return null;
      const r = e.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, parado: e.disabled || e.getAttribute("aria-disabled") === "true" };
    }, ultimo), `não há «${ultimo}» no menu`);
    if (p.parado) throw new Error(`«${ultimo}» está apagado`);
    await clicarEm(p.x, p.y);
    await feito();
  };
  /** De um ponto da folha que está à frente (em pontos, a contar do canto dela) para o ecrã. */
  const noEcra = async (x, y, folha = 0) => {
    const e = await estado();
    const r = await c.js(() => { const { x, y } = document.querySelector(".vetor-tela").getBoundingClientRect(); return { x, y }; });
    const [a, b] = e.folhas[folha].caixa;
    return [r.x + (a + x - e.vista.x) * e.vista.zoom, r.y + (b + y - e.vista.y) * e.vista.zoom];
  };
  const arrastar = async (x0, y0, x1, y1, folha = 0) => {
    const [a, b] = await noEcra(x0, y0, folha);
    const [d, e] = await noEcra(x1, y1, folha);
    await c.mover(a, b); await c.baixo(); await c.mover((a + d) / 2, (b + e) / 2); await c.mover(d, e); await c.cima();
    await feito();
  };
  const tocar = async (x, y, vezes = 1, folha = 0) => { const [a, b] = await noEcra(x, y, folha); await c.mover(a, b); for (let i = 0; i < vezes; i++) { await c.baixo(); await c.cima(); } await feito(); };
  const ferramenta = async (id) => { await c.js((id) => document.activeElement?.blur?.(), id); await ate(async () => { const p = await onde(`button[data-ferramenta="${id}"]`); if (!p) return false; await clicarEm(p.x, p.y); return (await estado()).ferramenta === id; }, `não há a ferramenta ${id}`); };
  const separador = (s) => clicar(`[data-separador="${s}"]`);
  const escolherTudoFora = async () => { await ferramenta("selection"); };
  const documento = async (id = "folheto") => {
    await c.js(() => window.__hnTeste.ir("pagina"));
    await ate(() => onde(`[data-medida="${id}"]`), "a entrada não abriu");
    const p = await onde(`[data-medida="${id}"]`); await clicarEm(p.x, p.y);
    await ate(() => c.js(() => window.__hnTeste.ecra().includes("paginaEditar") && !!window.__hnTeste.pagina?.().estado && !!window.__hnTeste.paginaFeito && !!document.querySelector(".vetor-tela")), "o documento não abriu");
    await feito();
    await espera(300);
  };
  const caixaDeTexto = async (texto, x = 60, y = 60, x1 = 300, y1 = 200) => {
    await ferramenta("type");
    await arrastar(x, y, x1, y1);
    if (texto) { await c.escrever(texto); await feito(); }
  };
  const caixaDeForma = async (x = 60, y = 60, x1 = 200, y1 = 160) => { await ferramenta("rectangle"); await arrastar(x, y, x1, y1); await ferramenta("selection"); };
  const perto = (a, b, folga = 0.7) => Math.abs(a - b) <= folga;
  const MM = 72 / 25.4;
  const achar = async (find) => ler("find.find", { find });
  const exportarComo = async (formato) => {
    await botao("Exportar");
    await ate(() => onde("[data-formato]"), "a janela de exportar não abriu");
    await c.js((v) => { const s = document.querySelector("[data-formato]"); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, v); s.dispatchEvent(new Event("change", { bubbles: true })); }, formato);
    await feito();
  };
  const saiu = async () => {
    await clicar("dialog footer button.botao-principal, dialog .foto-fim button.botao-principal");
    await ate(() => c.js(() => !!document.querySelector("dialog .foto-feito, dialog .aviso-erro[role=alert]:not(:has(ul)), dialog .foto-pergunta")), "a exportação não acabou", 60_000);
    const por = await c.js(() => !!document.querySelector("dialog .foto-pergunta"));
    if (por) { await botao("Gravar por cima"); await ate(() => c.js(() => !!document.querySelector("dialog .foto-feito")), "não gravou por cima", 60_000); }
    return c.js(() => { const f = document.querySelector("dialog .foto-feito"); if (!f) throw new Error(document.querySelector("dialog [role=alert]")?.textContent); return [...f.querySelectorAll(".foto-caminho")].map((x) => x.textContent); });
  };

  /** Cada entrada de um menu carrega-se uma vez, com o que ela pede à mão. O que se confere é que se faz e não dá erro. */
  const menuInteiro = async (m) => {
    const maus = [];
    const nomesDe = () => c.js(() => [...document.querySelectorAll("[role=menu] [role=menuitem], [role=menu] [role=menuitemcheckbox]")].filter((x) => x.getClientRects().length).map((x) => ({ nome: x.querySelector("span.cresce").textContent.trim(), sub: x.hasAttribute("aria-expanded"), dentro: !!x.closest("[role=group]") })));
    const preparar = async (nome) => {
      if (m === "Ver") return;
      if (m === "Tabela") {
        await caixaDeTexto(nome === "Passar texto a tabela…" ? "um dois" : "", 60, 60, 460, 400);
        if (nome === "Passar texto a tabela…") return c.tecla("Control+A");
        if (nome && nome !== "Tabela nova…") { await menu("Tabela", "Tabela nova…"); await botao("Aplicar"); }
        if (nome === "Juntar células" || nome === "Separar células") await menu("Tabela", "Seleccionar", "Linha");
        if (nome === "Separar células") await menu("Tabela", "Juntar células");
        return;
      }
      if (m === "Texto") {
        const deCaixa = ["Desligar as caixas", "Encher com texto de exemplo", "Converter em contornos"].includes(nome);
        await caixaDeTexto(nome === "Encher com texto de exemplo" ? "" : "Uma frase para mudar");
        if (nome === "Desligar as caixas") return ligar();
        if (deCaixa) return ferramenta("selection");
        if (!["Número da página", "Nota de rodapé", "Mudar de coluna", "Mudar de caixa", "Mudar de página"].includes(nome)) await c.tecla("Control+A");
        return;
      }
      if (m === "Páginas" && nome === "Fazer o índice…") { await caixaDeTexto("Vernizes"); await separador("estilos"); await clicar(ESTILO_NOVO); return; }
      if (nome === "Colar sem formatação") { await caixaDeTexto("Copiado"); await c.tecla("Control+A"); await feito(); await c.tecla("Control+C"); return; }
      if (["Encher a moldura", "Caber inteira", "Esticar até à moldura", "Centrar na moldura", "Ajustar a moldura ao conteúdo"].includes(nome)) return colarImagem();
      await caixaDeForma(210, 60, 300, 120); await caixaDeForma(60, 60, 160, 120); await menu("Editar", "Seleccionar tudo");
      if (m === "Editar") { await c.tecla("Control+C"); await feito(); }
      if (nome === "Desagrupar" || nome === "O que está dentro" ) await menu("Objecto", "Agrupar");
      if (nome === "Transformar outra vez") { await menu("Objecto", "Transformar", "Rodar…"); await botao("Aplicar"); }
      if (nome === "Refazer") await botao("Desfazer");
      if (nome === "Colar dentro") { await c.tecla("Control+Shift+A"); await caixaDeForma(60, 200, 200, 300); }
    };
    await documento();
    if (m === "Tabela") { await caixaDeTexto("", 60, 60, 460, 400); await menu("Tabela", "Tabela nova…"); await botao("Aplicar"); }
    await clicar("[data-menu]", m);
    const caminhos = [];
    for (const { nome, sub } of await nomesDe()) {
      if (!sub) { caminhos.push([m, nome]); continue; }
      const p = await onde("[role=menuitem]", nome); await clicarEm(p.x, p.y); await espera(60);
      caminhos.push(...(await nomesDe()).filter((x) => x.dentro).map((x) => [m, nome, x.nome]));
      const q = await onde("[role=menuitem]", nome); await clicarEm(q.x, q.y); await espera(60);
    }
    await c.tecla("Escape");
    for (const caminho of caminhos) {
      try {
        await documento(); await preparar(caminho.at(-1)); await feito();
        await menu(...caminho);
        if (await c.js(() => !!document.querySelector("dialog[open] .vetor-valores"))) await botao("Aplicar");
        const e = await estado();
        const falha = e.erro ? `${e.erro.codigo} ${e.erro.detalhe}` : await c.js(() => document.querySelector("dialog[open] [role=alert], .foto-recado")?.textContent ?? null);
        if (falha) maus.push(`${caminho.join(" › ")}: ${falha}`);
      } catch (e) { maus.push(`${caminho.join(" › ")}: ${e.message}`); }
      await c.js(() => { for (const b of document.querySelectorAll("dialog[open] button")) if (/Cancelar|Fechar/.test(b.textContent)) return b.click(); });
    }
    console.log(`  ${m}: ${caminhos.length} entradas`);
    if (maus.length) throw new Error(maus.join(" | "));
  };
  /** Uma caixa com texto a mais, ligada a outra por baixo: é a segunda que fica escolhida. */
  const ligar = async () => {
    await caixaDeTexto("Uma frase comprida que não cabe nesta caixa tão pequena. ".repeat(6), 60, 60, 220, 110);
    await escolherTudoFora(); await tocar(100, 80);
    const { objecto } = await estado();
    assert.ok(objecto?.caixaDeTexto, "a caixa não ficou escolhida");
    const [, , x1, y1] = objecto.caixa;
    // O quadrado de saída da caixa fica no canto de baixo, à direita; o do texto a mais é vermelho.
    // Está a 12 pontos do ecrã do canto, seja qual for o zoom.
    await tocar(x1, y1 - 12 / (await estado()).vista.zoom); await arrastar(60, 200, 300, 500);
  };
  const quantos = async () => { await ferramenta("selection"); await c.tecla("Control+Shift+A"); await menu("Editar", "Seleccionar tudo"); return (await estado()).quantos; };
  const colarImagem = async () => {
    await ferramenta("selection"); await c.tecla("Control+Shift+A");
    await c.js((b) => { const d = new DataTransfer(); d.items.add(new File([new Uint8Array(b)], "a.png", { type: "image/png" })); window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }, [...png(60, 40)]);
    return ate(async () => { const e = await estado(); return e.objecto?.imagem && e; }, async () => `a imagem não ficou: ${JSON.stringify((await estado()).erro)}`);
  };
  let ultimo = null, vistaAntes = null, outra = null;
  const forma = async () => { await caixaDeForma(60, 60, 160, 120); ultimo = (await estado()).desfazer; };
  const passo = (e) => !!e.desfazer && e.desfazer !== ultimo;
  const criou = (e) => passo(e) && e.quantos === 1;
  const risco = async () => { const p = []; for (let i = 0; i <= 12; i++) p.push(await noEcra(60 + i * 8, 95 + (i % 2 ? 12 : 0))); await c.mover(...p[0]); await c.baixo(); for (const x of p) await c.mover(...x); await c.cima(); await feito(); };
  /** Uma ferramenta que está num grupo escolhe-se como quem a procura: botão direito no grupo, e o nome dela. */
  const pegar = async (id) => {
    if (await onde(`button[data-ferramenta="${id}"]`)) return ferramenta(id);
    const grupos = await c.js(() => [...document.querySelectorAll(".vetor-grupo > .vetor-seta")].map((x) => { const r = x.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }));
    for (const g of grupos) {
      await clicarEm(g.x, g.y); await espera(60);
      if (await onde(`[role=menuitemradio][data-ferramenta="${id}"]`)) { await clicar(`[role=menuitemradio][data-ferramenta="${id}"]`); assert.equal((await estado()).ferramenta, id); return; }
      await c.tecla("Escape"); await espera(40);
    }
    throw new Error(`não há a ferramenta ${id} na barra`);
  };
  const ESTILO_NOVO = '[data-painel="pg.estilos.paragraph"] header .foto-ic';
  const PROVAS = {
    texto: {
      "Caixa de texto com o rato, e escrever": async () => {
        await caixaDeTexto("Catálogo de Primavera");
        assert.equal((await achar("Catálogo de Primavera")).length, 1);
        await c.tirar("pagina-texto.png");
      },
      "Enter faz um parágrafo novo e Backspace volta atrás": async () => {
        await c.tecla("Enter"); await c.escrever("Preços"); await c.tecla("Backspace"); await feito();
        assert.equal((await achar("Preço")).length, 1);
        assert.equal((await achar("Preços")).length, 0);
      },
      "Corpo, entrelinha e alinhamento na barra": async () => {
        await numero("Corpo", 20, ".foto-opcoes"); await numero("Entrelinha", 26, ".foto-opcoes");
        await clicar('.foto-opcoes [data-alinhar="center"]');
        const { texto: t } = await estado();
        assert.equal(t.letra.size, 20); assert.deepEqual(t.letra.leading, { kind: "points", value: 26 }); assert.equal(t.paragrafo.align, "center");
        assert.equal(t.letra.language, "Portuguese");
      },
      "Escolher a letra na lista": async () => {
        await c.tecla("Control+A"); await feito(); outra = await c.js(() => { const v = [...document.querySelectorAll(".foto-opcoes select option")].map((o) => o.value); return ["Inter", "Arial", "Segoe UI"].find((x) => v.includes(x)); });
        assert.ok(outra, "não há outra letra na lista"); await escolher("Letra", outra, ".foto-opcoes");
        assert.equal((await estado()).texto.letra.fontFamily, outra);
      },
      "Desfazer e refazer": async () => {
        await botao("Desfazer"); assert.equal((await estado()).texto.letra.fontFamily, "Montserrat");
        await botao("Refazer"); assert.equal((await estado()).texto.letra.fontFamily, outra);
      },
      "Recuos, espaços, capitular e lista no painel": async () => {
        await numero("Espaço antes", 3, ".vetor-painel"); await numero("Capitular", 3, ".vetor-painel"); await escolher("Lista", "bullets", ".vetor-painel");
        const { paragrafo: p } = (await estado()).texto;
        assert.ok(perto(p.spaceBefore, 3 * MM, 0.05)); assert.equal(p.dropCapLines, 3); assert.equal(p.listType, "bullets");
        await escolher("Lista", "none", ".vetor-painel");
        assert.equal((await estado()).texto.paragrafo.listType, "none");
      },
      "Estilo de parágrafo: criar, mudar o nome e voltar a aplicar": async () => {
        await separador("estilos");
        await clicar(ESTILO_NOVO);
        const e = await estado();
        assert.ok(e.estilos.paragraph.length > 2, `estilos: ${e.estilos.paragraph}`);
        await c.tirar("pagina-estilos.png");
      },
      "Passar as mudanças para o estilo": async () => {
        const nome = (await estado()).texto.estilo;
        await separador("propriedades"); await numero("Corpo", 14, ".foto-opcoes"); await separador("estilos");
        await botao("Passar as mudanças para o estilo");
        assert.equal((await estado()).texto.estilo, nome); assert.equal((await estado()).texto.letra.size, 14);
      },
      "Procurar e trocar": async () => {
        await menu("Editar", "Procurar");
        await clicar(".pagina-procurar > label:nth-of-type(1) input"); await c.escrever("Primavera"); await c.tecla("Enter"); await feito();
        await clicar(".pagina-procurar label", "Palavra inteira"); await c.escrever("x"); await feito();
        assert.equal((await achar("Primavera")).length, 1, "uma tecla no painel escreveu por cima do que se achou");
        await clicar(".pagina-procurar > label:nth-of-type(2) input"); await c.escrever("Outono"); await botao("Trocar todas");
        assert.equal((await achar("Outono")).length, 1); assert.equal((await achar("Primavera")).length, 0);
        await c.tirar("pagina-procurar.png");
        await botao("Fechar");
      },
      "Guarda sozinho e reabre igual": async () => {
        await ate(async () => (await estado()).guardado === "guardado", "não guardou");
        const antes = await estado();
        await c.js(() => window.__hnTeste.ir("pagina"));
        await clicar(".foto-recentes button:first-child");
        await ate(() => c.js(() => window.__hnTeste.ecra().includes("paginaEditar")), "não reabriu"); await feito();
        assert.equal((await achar("Outono")).length, 1); assert.deepEqual((await estado()).estilos.paragraph, antes.estilos.paragraph);
      },
    },
    // Cada ferramenta da barra usa-se com o rato, e o que mudou confere-se no documento.
    ferramentas: Object.fromEntries(Object.entries({
      directSelection: ["puxa um canto da forma", async () => { await forma(); await pegar("directSelection"); await tocar(100, 60); await arrastar(160, 120, 200, 170); }, (e) => e.objecto && e.objecto.caixa[2] > 185],
      type: ["faz uma caixa de texto", async () => { await pegar("type"); await arrastar(60, 60, 200, 120); }, (e) => !!e.texto],
      typeOnPath: ["escreve ao longo de uma linha", async () => { await forma(); await pegar("typeOnPath"); await tocar(110, 60); await c.escrever("à volta"); }, async () => (await achar("à volta")).length === 1],
      line: ["faz uma linha", async () => { await pegar("line"); await arrastar(60, 60, 200, 60); }, criou],
      pen: ["faz um traçado ponto a ponto", async () => { await pegar("pen"); await tocar(60, 60); await tocar(160, 60); await tocar(160, 140); await tocar(60, 60); }, criou],
      addAnchor: ["põe um ponto no traçado", async () => { await forma(); await pegar("addAnchor"); await tocar(110, 60); }, passo],
      deleteAnchor: ["tira um ponto do traçado", async () => { await forma(); await pegar("deleteAnchor"); await tocar(160, 60); }, passo],
      convertDirection: ["faz de um canto uma curva", async () => { await forma(); await pegar("convertDirection"); await arrastar(160, 60, 190, 90); }, passo],
      pencil: ["desenha à mão", async () => { await pegar("pencil"); await risco(); }, criou],
      smooth: ["alisa o traço", async () => { await pegar("pencil"); await risco(); const a = (await estado()).desfazer; await pegar("smooth"); await risco(); ultimo = a; }, passo],
      erase: ["apaga parte do traço", async () => { await pegar("pencil"); await risco(); ultimo = (await estado()).desfazer; await pegar("erase"); await arrastar(95, 80, 125, 110); }, passo],
      rectangleFrame: ["faz uma moldura", async () => { await pegar("rectangleFrame"); await arrastar(60, 60, 200, 160); }, criou],
      ellipseFrame: ["faz uma moldura redonda", async () => { await pegar("ellipseFrame"); await arrastar(60, 60, 200, 160); }, criou],
      polygonFrame: ["faz uma moldura de vários lados", async () => { await pegar("polygonFrame"); await arrastar(60, 60, 200, 160); }, criou],
      rectangle: ["faz um rectângulo", async () => { await pegar("rectangle"); await arrastar(60, 60, 200, 160); }, criou],
      ellipse: ["faz uma elipse", async () => { await pegar("ellipse"); await arrastar(60, 60, 200, 160); }, criou],
      polygon: ["faz um polígono", async () => { await pegar("polygon"); await arrastar(60, 60, 200, 160); }, criou],
      scissors: ["corta o contorno", async () => { await forma(); await pegar("scissors"); await tocar(110, 60); }, passo],
      freeTransform: ["puxa e roda na mesma ferramenta", async () => { await forma(); await pegar("freeTransform"); await arrastar(160, 120, 200, 150); }, (e) => e.objecto && e.objecto.caixa[2] > 190],
      rotate: ["roda", async () => { await forma(); await pegar("rotate"); await arrastar(200, 90, 180, 150); }, passo],
      scale: ["aumenta", async () => { await forma(); await pegar("scale"); await arrastar(160, 120, 220, 160); }, passo],
      shear: ["inclina", async () => { await forma(); await pegar("shear"); await arrastar(160, 120, 200, 120); }, passo],
      gradientSwatch: ["põe um degradê", async () => { await forma(); await pegar("gradientSwatch"); await arrastar(60, 90, 160, 90); }, passo],
      eyedropper: ["leva o aspecto de um objecto para outro", async () => { await forma(); await caixaDeForma(220, 60, 320, 120); await numero("Espessura", 6, ".vetor-painel"); await ferramenta("selection"); await tocar(60, 90); await pegar("eyedropper"); await tocar(220, 90); }, async () => { await ferramenta("selection"); await c.tecla("Control+Shift+A"); await tocar(60, 90); const { objecto } = await estado(); assert.equal(objecto?.traco?.weight, 6, `o traço ficou ${JSON.stringify(objecto?.traco)}`); return true; }],
      measure: ["mede sem mexer em nada", async () => { await forma(); await pegar("measure"); await arrastar(60, 200, 200, 200); }, (e) => e.desfazer === ultimo],
      hand: ["arrasta a página", async () => { vistaAntes = (await estado()).vista; await pegar("hand"); await arrastar(100, 100, 150, 150); }, (e) => e.vista.x !== vistaAntes.x],
      zoom: ["aproxima", async () => { vistaAntes = (await estado()).vista; await pegar("zoom"); await tocar(100, 100); }, (e) => e.vista.zoom > vistaAntes.zoom],
      // Só com o teclado: a lista de um grupo abre com a seta, anda-se com as setas e o Enter escolhe.
      "ellipse, pelo teclado": ["escolhe-se só com o teclado", async () => {
        await c.js(() => document.querySelector('.vetor-grupo > [data-ferramenta="rectangle"], .vetor-grupo > [data-ferramenta="ellipse"], .vetor-grupo > [data-ferramenta="polygon"]').focus());
        await c.tecla("ArrowRight"); await espera(60); await c.tecla("Home"); await c.tecla("ArrowDown"); await c.tecla("Enter"); await feito();
      }, (e) => e.ferramenta === "ellipse"],
    }).map(([id, [que, usar, conferir]]) => [`${id}: ${que}`, async () => {
      await documento(); ultimo = (await estado()).desfazer; await usar(); const e = await estado();
      assert.equal(e.erro, null); assert.ok(await conferir(e), JSON.stringify({ desfazer: e.desfazer, antes: ultimo, caixa: e.objecto?.caixa, quantos: e.quantos, vista: [e.vista.x, e.vista.zoom] }));
      if (e.ferramenta === id) await c.tirar(`ferramenta-${id}.png`);
    }])),
    caixas: {
      "Ligar duas caixas: o texto que não cabe passa para a segunda": async () => {
        await ligar();
        const e = await estado();
        await c.tirar("pagina-ligadas.png");
        assert.equal(e.objecto?.ligadas, 2, `ligadas: ${e.objecto?.ligadas}`);
      },
      "Colunas e folga por dentro": async () => {
        await numero("Colunas", 2, ".vetor-painel"); await numero("Entre colunas", 6, ".vetor-painel"); await numero("Em cima", 2, ".vetor-painel");
        const { caixaDeTexto: x } = (await estado()).objecto;
        assert.equal(x.columns, 2); assert.ok(perto(x.gutter, 6 * MM, 0.05)); assert.ok(perto(x.inset[0], 2 * MM, 0.05));
      },
      "Texto na vertical e crescer com o texto": async () => {
        await escolher("Texto na vertical", "center", ".vetor-painel"); assert.equal((await estado()).objecto.caixaDeTexto.verticalJustification, "center");
        await escolher("Crescer com o texto", "heightOnly", ".vetor-painel"); assert.equal((await estado()).objecto.caixaDeTexto.autoSize, "heightOnly");
      },
      "Desligar as caixas": async () => { await menu("Texto", "Desligar as caixas"); assert.ok(((await estado()).objecto?.ligadas ?? 1) < 2); },
    },
    objectos: {
      "Desenhar um rectângulo e pô-lo no sítio em milímetros": async () => {
        await caixaDeForma();
        await numero("X", 30, ".vetor-painel"); await numero("Y", 40, ".vetor-painel"); await numero("Largura", 50, ".vetor-painel"); await numero("Altura", 20, ".vetor-painel");
        const { lugar: l } = await estado();
        [30, 40, 80, 60].forEach((v, i) => assert.ok(perto(l.caixa[i], v * MM, 0.3), `${i}: ${l.caixa[i] / MM} mm em vez de ${v}`));
      },
      "Arrastar com o rato": async () => { const a = (await estado()).lugar.caixa; await escolher("Preenchimento", "[Black]", ".vetor-painel"); await arrastar(a[0] + 40, a[1] + 20, a[0] + 100, a[1] + 60); const b = (await estado()).lugar.caixa; assert.ok(b[0] - a[0] > 40, `${a} → ${b}`); },
      "Puxar por um canto": async () => { const a = (await estado()).lugar.caixa; await arrastar(a[2], a[3], a[2] + 40, a[3] + 40); const b = (await estado()).lugar.caixa; assert.ok(b[2] - a[2] > 25 && perto(b[0], a[0], 1), `${a} → ${b}`); },
      "Preenchimento, traço e intensidade": async () => {
        await escolher("Traço", "[Black]", ".vetor-painel"); await numero("Espessura", 3, ".vetor-painel"); await numero("Intensidade", 40, ".vetor-painel"); await escolher("Tipo de traço", "dashed", ".vetor-painel");
        const { objecto: o } = await estado();
        assert.equal(o.traco.swatch, "[Black]"); assert.equal(o.traco.weight, 3); assert.ok(perto(o.cheio.tint, 0.4, 0.001)); assert.equal(o.traco.type.kind, "dashed");
      },
      "Cantos redondos": async () => { await escolher("Cantos", "rounded", ".vetor-painel"); assert.equal((await estado()).objecto.cantos.corners[0].shape, "rounded"); },
      "Opacidade, sombra e texto à volta": async () => {
        await clicar('[data-painel="pg.efeitos"] header button');
        await numero("Opacidade", 60, ".vetor-painel"); await clicar(".vetor-painel label", "Sombra"); await escolher("O texto à volta", "boundingBox", ".vetor-painel");
        const { objecto: o } = await estado();
        assert.ok(perto(o.opacidade, 0.6, 0.001)); assert.equal(o.sombra.on, true); assert.equal(o.contorno.mode, "boundingBox");
        await c.tirar("pagina-objecto.png");
      },
      "Alinhar ao centro da página": async () => { await escolher("Alinhar a", "page", ".vetor-painel"); await clicar('[data-accao="hcenter"]'); const e = await estado(); const m = (e.lugar.caixa[0] + e.lugar.caixa[2]) / 2; assert.ok(perto(m, e.medida.pageWidth / 2, 0.5), `meio em ${m}`); },
      "Pôr uma imagem e encaixá-la": async () => {
        assert.equal((await colarImagem()).quantos, 1);
        await clicar('[data-accao="fillProportionally"]');
        assert.equal((await estado()).erro, null);
      },
      "Guia tirada da régua": async () => {
        const antes = (await ler("guide.list").catch(() => null)) ?? null;
        const r = await c.js(() => { const x = document.querySelector(".vetor-tela").getBoundingClientRect(); return { x: x.x, y: x.y, l: x.width, a: x.height }; });
        await c.mover(r.x + r.l / 2, r.y - 8); await c.baixo(); await c.mover(r.x + r.l / 2, r.y + 100); await c.mover(r.x + r.l / 2, r.y + r.a / 2); await c.cima();
        const e = await estado();
        assert.equal(e.erro, null); assert.match(String(e.desfazer), /guide/i, `${antes} último passo: ${e.desfazer}`);
      },
      "Camadas: nova, esconder e apagar": async () => {
        await separador("camadas"); await botao("Camada nova");
        let e = await estado(); assert.equal(e.camadas.length, 2);
        await clicar(".pagina-camadas li:first-child .foto-ic[aria-pressed]:has(+ .foto-ic[aria-pressed])"); e = await estado(); assert.equal(e.camadas[0].visible, false);
        await clicar(".pagina-camadas li:first-child .foto-ic:last-child"); assert.equal((await estado()).camadas.length, 1);
      },
    },
    paginas: {
      "Inserir páginas pela janela": async () => {
        await menu("Páginas", "Inserir páginas…"); await numero("Quantas", 4, "dialog"); await botao("Aplicar");
        const e = await estado(); assert.equal(e.paginas, 6);
        await ate(() => c.js(() => document.querySelectorAll(".pagina-folhas img").length > 0), "as miniaturas não aparecem");
      },
      "Clicar numa página da coluna leva lá": async () => {
        await clicar('.pagina-folhas [data-folha="3"] button');
        await ate(() => c.js(() => document.querySelector('.pagina-folhas [data-folha="3"] button').getAttribute("aria-current") === "true"), "não foi para a página 4");
        await c.tirar("pagina-paginas.png");
      },
      "Página-mestra com número de página": async () => {
        await menu("Páginas", "Editar páginas-mestras");
        assert.equal((await estado()).aEditarMestras, true);
        await ferramenta("type"); await arrastar(250, 780, 340, 810);
        await menu("Texto", "Inserir", "Número da página");
        await c.tirar("pagina-mestra.png");
        await clicar(".foto-opcoes button", "Voltar às páginas");
        const e = await estado();
        assert.equal(e.aEditarMestras, false); assert.equal(e.mestras[0].items, 1);
      },
      "Numeração que recomeça": async () => {
        await clicar('.pagina-folhas [data-folha="2"] button');
        await menu("Páginas", "Numeração a partir desta página…"); await numero("Começar em", 10, "dialog"); await botao("Aplicar");
        assert.deepEqual((await estado()).folhas.flatMap((f) => f.paginas.map((p) => p.nome)), ["1", "2", "10", "11", "12", "13"]);
      },
      "Mover e apagar páginas": async () => {
        await menu("Páginas", "Mover páginas…"); await escolher("Pôr depois da página", "inicio", "dialog"); await botao("Aplicar");
        assert.equal((await estado()).paginas, 6);
        await menu("Páginas", "Apagar páginas…"); await botao("Aplicar"); assert.equal((await estado()).paginas, 5);
      },
      "Margens e colunas": async () => {
        await menu("Páginas", "Margens e colunas…"); await escolher("Aplicar a", "todas", "dialog"); await numero("Em cima", 25, "dialog"); await numero("Colunas", 3, "dialog"); await botao("Aplicar");
        for (const p of (await estado()).folhas.flatMap((f) => f.paginas)) { assert.equal(p.colunas, 3); assert.ok(perto(p.margens.top, 25 * MM, 0.1)); }
      },
      "Índice pelos títulos": async () => {
        await clicar('.pagina-folhas [data-folha="1"] button'); await espera(200);
        await ferramenta("type"); await arrastar(60, 100, 300, 160, 1); await c.escrever("Vernizes"); await feito();
        await separador("estilos"); await clicar(ESTILO_NOVO);
        const estilo = (await estado()).estilos.paragraph.at(-1); assert.ok(!estilo.startsWith("["), "o estilo não ficou"); await clicar(`[data-estilos="paragraph"] li:last-child > button:first-child`);
        await clicar('.pagina-folhas [data-folha="0"] button');
        await menu("Páginas", "Fazer o índice…"); await escolher("Estilo dos títulos que entram", estilo, "dialog"); await botao("Aplicar");
        assert.equal((await estado()).erro, null);
        assert.equal((await achar("Vernizes")).length, 2);
      },
    },
    // Fora da primeira página: o que se faz fica na página que se está a ver.
    caderno: {
      "As miniaturas aparecem ao descer a coluna": async () => {
        await menu("Páginas", "Inserir páginas…"); await numero("Quantas", 14, "dialog"); await botao("Aplicar"); await espera(1200);
        assert.ok(!(await c.js(() => !!document.querySelector('.pagina-folhas [data-folha="15"] img'))), "a última já estava desenhada: a prova não prova nada");
        await c.js(() => { const x = document.querySelector(".pagina-folhas"); x.scrollTop = x.scrollHeight; });
        await ate(() => c.js(() => !!document.querySelector('.pagina-folhas [data-folha="15"] img')), "a miniatura da última página ficou em branco");
      },
      "Copiar numa página e colar noutra": async () => {
        await c.js(() => document.querySelector('.pagina-folhas [data-folha="0"]').scrollIntoView()); await clicar('.pagina-folhas [data-folha="0"] button'); await feito(); await caixaDeForma(); await c.tecla("Control+C"); await feito();
        await clicar('.pagina-folhas [data-folha="2"] button'); await feito(); await c.tecla("Control+V"); await feito();
        assert.equal((await estado()).lugar.indice, 2);
        await menu("Editar", "Colar no mesmo sítio"); assert.equal((await estado()).lugar.indice, 2);
      },
      "Seleccionar tudo e apagar só mexe na página à vista": async () => {
        await c.tecla("Control+A"); await feito(); assert.equal((await estado()).quantos, 2); await c.tecla("Delete"); await feito();
        await clicar('.pagina-folhas [data-folha="0"] button'); await feito(); await c.tecla("Control+A"); await feito(); assert.equal((await estado()).quantos, 1);
      },
      "Sangria diferente em cada lado não se perde": async () => {
        await c.js(() => window.__hnTeste.paginaFazer("layout.documentSetup", { bleed: [9, 9, 0, 9] })); await feito();
        await menu("Páginas", "Medida do documento…"); await botao("Aplicar"); const e = await estado();
        assert.ok(e.sangria.every((x, i) => perto(x, [9, 9, 0, 9][i], 0.02)), JSON.stringify(e.sangria));
      },
      "Número de página que não cabe na mestra: trava, e «Ver onde» leva à mestra": async () => {
        await c.js(() => window.__hnTeste.paginaFazer("frame.create", { spread: { kind: "parent", index: 0 }, rect: [40, 780, 80, 784], content: "text", text: "\ue000" })); await feito();
        await botao("Exportar"); await ate(() => onde("[data-graves]"), "não avisou");
        assert.match(await c.js(() => document.querySelector("[data-graves]").innerText), /O número de página não cabe na caixa e não sai\. \(página-mestra /); await c.tirar("pagina-numero-nao-cabe.png");
        await botao("Ver onde"); await ate(async () => (await estado()).aEditarMestras && (await estado()).quantos === 1, "não foi à mestra");
        await c.tecla("Delete"); await feito(); await menu("Páginas", "Editar páginas-mestras"); await feito(); assert.equal((await estado()).aEditarMestras, false);
      },
      "Várias imagens seguidas ficam todas": async () => {
        await c.tecla("Control+A"); await c.tecla("Delete"); await feito(); await colarImagem();
        for (let i = 0; i < 2; i++) { const a = (await estado()).objecto.id; await c.js((b) => { const d = new DataTransfer(); d.items.add(new File([new Uint8Array(b)], "a.png", { type: "image/png" })); window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }, [...png(60, 40)]); await ate(async () => (await estado()).objecto?.id !== a, "a imagem tomou o lugar da outra"); }
        await c.tecla("Control+A"); await feito(); assert.equal((await estado()).quantos, 3);
      },
      "Colocar do disco junta, e «Trocar imagem» troca": async () => {
        const quantas = async () => { await c.tecla("Control+A"); await feito(); return (await estado()).quantos; };
        await c.tecla("Control+A"); await c.tecla("Delete"); await feito(); const primeira = (await colarImagem()).objecto.id;
        await c.tecla("ArrowRight"); await feito(); await menu("Ficheiro", "Colocar imagem…");
        await ate(async () => { const o = (await estado()).objecto; return o && o.id !== primeira; }, "a segunda imagem não entrou");
        const segunda = (await estado()).objecto.id; await menu("Ficheiro", "Trocar imagem…"); await feito(); await feito();
        assert.equal((await estado()).objecto.id, segunda); assert.equal(await quantas(), 2);
        // Com as duas escolhidas não se sabe qual trocar: a entrada fica apagada.
        await clicar("[data-menu=ficheiro]"); assert.equal(await c.js(() => document.querySelector('[data-comando="pg.trocar_imagem"]').disabled), true); await c.tecla("Escape");
      },
    },
    tabela: {
      "Tabela nova, escrever e saltar de célula": async () => {
        await caixaDeTexto("", 60, 60, 460, 400);
        await menu("Tabela", "Tabela nova…"); await botao("Aplicar");
        assert.ok((await estado()).texto?.tabela, "o cursor não ficou na tabela");
        await c.escrever("Verniz"); await c.tecla("Tab"); await c.escrever("Preço"); await feito();
        assert.equal((await achar("Verniz")).length, 1); assert.equal((await achar("Preço")).length, 1);
      },
      "Juntar linha e coluna, fundo da célula": async () => {
        await botao("Linha por baixo"); await botao("Coluna à direita"); await escolher("Fundo da célula", "[Black]", ".vetor-painel");
        assert.equal((await estado()).celula.fundo, "[Black]"); await c.tirar("pagina-tabela.png");
        await escolher("Fundo da célula", "[None]", ".vetor-painel"); assert.equal((await estado()).celula.fundo, "[None]");
      },
      "Escolher a linha e juntar as células": async () => { await menu("Tabela", "Seleccionar", "Linha"); await botao("Juntar células"); assert.equal((await estado()).erro, null); await botao("Separar células"); assert.equal((await estado()).erro, null); },
    },
    marca: {
      "Apagar uma cor: sem uso vai-se logo, em uso pergunta por qual se troca": async () => {
        const criar = async (nome, cor) => { await c.js((nome, cor) => window.__hnTeste.paginaFazer("swatch.create", { name: nome, color: cor }), nome, cor); await feito(); };
        const ha = async (n) => (await estado()).amostras.some((a) => a.nome === n);
        await criar("Coral", "#e8604c"); await criar("Areia", "#d8c8a0"); await caixaDeForma(); await c.js(() => window.__hnTeste.paginaFazer("object.fill", { swatch: "Coral" })); await feito();
        await separador("marca"); await clicar("button", "Apagar: Coral"); await ate(() => onde("[data-trocar-cor]"), "não perguntou por qual se troca");
        await c.tirar("pagina-cor-em-uso.png"); assert.equal(await ha("Coral"), true); assert.equal((await estado()).objecto.cheio.swatch, "Coral");
        await escolher("Trocar por", "Areia", "[data-trocar-cor]"); await botao("Trocar e apagar"); await feito();
        assert.equal(await ha("Coral"), false); assert.equal((await estado()).objecto.cheio.swatch, "Areia");
        await botao("Desfazer"); assert.equal((await estado()).objecto.cheio.swatch, "Coral");
        await criar("Livre", "#112233"); await clicar("button", "Apagar: Livre"); await ate(async () => !(await ha("Livre")), "não apagou a cor sem uso");
        await c.tecla("Delete"); await feito();
      },
      ...(c.hub && {
        "Cor da marca no preenchimento": async () => {
          await caixaDeForma(); await separador("marca"); await clicar(".foto-amostras button", "Azul");
          const e = await estado(); assert.equal(e.objecto.cheio.swatch, "Azul"); await c.tirar("pagina-marca.png");
        },
        "Logótipo da marca na página": async () => { await c.tecla("Control+Shift+A"); await clicar('[aria-label="Logótipos da marca"] button'); await ate(async () => (await estado()).quantos === 1, async () => `o logótipo não ficou: ${JSON.stringify((await estado()).erro)}`); },
      }),
      "Cor nova em tintas, com nome": async () => {
        await separador("marca"); await clicar(".vetor-painel button", "Cor nova"); await botao("CMYK"); await numero("M", 100, ".pagina-cor-nova"); await numero("K", 0, ".pagina-cor-nova");
        await clicar(".pagina-cor-nova label:has(.vetor-hex) input"); await c.escrever("Magenta puro"); await botao("Criar");
        const a = (await estado()).amostras.find((x) => x.nome === "Magenta puro"); assert.ok(a, "a cor não ficou");
      },
    },
    // A área de transferência verdadeira, com o que outro programa lá pôs e o que outro programa de lá tira.
    colar: {
      "Texto vindo de outro programa": async () => {
        await caixaDeTexto("Antes: "); await c.porNaArea("Verniz gel, 12 cores — 9,90 €"); await c.tecla("Control+V");
        await ate(async () => (await estado()) && (await achar("12 cores — 9,90 €")).length === 1, "o texto não chegou à caixa");
      },
      "O que se copiou noutro módulo avisa, e não escreve o nome dele": async () => {
        await ferramenta("selection"); await c.tecla("Control+Shift+A"); await feito(); const antes = await quantos();
        await c.tecla("Control+Shift+A"); await c.porNaArea("\u2063HN Estúdio Vetor"); await c.tecla("Control+V");
        await ate(() => c.js(() => document.body.innerText.includes("O que se copiou noutro módulo não se cola aqui")), "não avisou");
        assert.equal(await quantos(), antes);
      },
      "O nome da casa, copiado de um texto, cola-se como texto": async () => {
        await caixaDeTexto("Da "); await c.porNaArea("HN Estúdio"); await c.tecla("Control+V");
        await ate(async () => (await estado()) && (await achar("Da HN Estúdio")).length === 1, "não se colou");
      },
      "Texto para outro programa": async () => {
        await caixaDeTexto("Acção de formação à tarde"); await c.tecla("Control+A"); await feito(); await c.tecla("Control+C"); await feito();
        await ate(async () => (await c.lerDaArea()).trim() === "Acção de formação à tarde", async () => `na área de transferência ficou «${await c.lerDaArea()}»`);
      },
      "Desenhar por cima do texto em que se estava a escrever": async () => {
        await caixaDeTexto("Fundo para isto"); await c.tecla("Control+A"); await feito();
        await ferramenta("rectangle"); await arrastar(60, 60, 160, 120); const a = await estado();
        await ferramenta("selection"); const e = await estado();
        assert.deepEqual([a.quantos, e.quantos], [1, 1], JSON.stringify([a.desfazer, !!a.texto, e.desfazer, !!e.texto, e.erro]));
      },
      "Desenhar, copiar e colar logo a seguir, sem esperar pelos painéis": async () => {
        const antes = await quantos(); await caixaDeTexto("Fundo"); await c.tecla("Control+A"); await feito();
        await ferramenta("rectangle");
        const [x, y] = await noEcra(60, 200), [x1, y1] = await noEcra(160, 260);
        await c.mover(x, y); await c.baixo(); await c.mover((x + x1) / 2, (y + y1) / 2); await c.mover(x1, y1); await c.cima();
        await c.tecla("Control+C"); await feito(); await c.tecla("Control+V"); await feito();
        assert.equal(await quantos(), antes + 3);
      },
    },
    // O mesmo ecrã em claro e escuro e nas cinco línguas: nada por traduzir, nada cortado nos botões e nas janelas.
    aspecto: {
      "Claro e escuro, nas cinco línguas": async () => {
        await caixaDeTexto("Isto não cabe de maneira nenhuma nesta caixa. ".repeat(4), 60, 300, 140, 330); await ferramenta("selection");
        const maus = [];
        const cortados = () => c.js(() => [...document.querySelectorAll(".pagina button, .pagina label, dialog button, dialog label, dialog p, dialog li")].filter((x) => x.getClientRects().length && x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).display !== "inline" && getComputedStyle(x).overflow !== "visible" && x.textContent.trim()).map((x) => x.textContent.trim().slice(0, 40)));
        const porTraduzir = () => c.js(() => (document.body.innerText.match(/\b(pg|vt|f|m|v)\.[a-z_]+(\.[a-z_]+)*\b/g) ?? []));
        const lingua = (l) => c.js((l) => { const x = [...document.querySelectorAll("select")].find((x) => [...x.options].some((o) => o.value === "fr") && x.options.length === 5); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(x, l); x.dispatchEvent(new Event("change", { bubbles: true })); }, l);
        try {
        for (const l of ["pt", "en", "fr", "it", "es"]) {
          await lingua(l); await feito();
          for (const tema of l === "pt" || l === "fr" ? ["claro", "escuro"] : ["claro"]) {
            await c.js((x) => window.__hnTeste.tema(x), tema); await feito();
            for (const x of ["propriedades", "estilos", "camadas", "marca"]) { await separador(x); maus.push(...(await cortados()).map((y) => `${l} ${x}: ${y}`), ...(await porTraduzir()).map((y) => `${l} ${x}: ${y}`)); if (tema === "escuro" || x === "estilos") await c.tirar(`pagina-${l}-${tema}-${x}.png`); }
            await clicar(".vetor .botao-principal, .pagina .botao-principal"); await ate(() => onde("[data-formato]"), "a janela de exportar não abriu"); await espera(300);
            maus.push(...(await cortados()).map((y) => `${l} exportar: ${y}`), ...(await porTraduzir()).map((y) => `${l} exportar: ${y}`)); await c.tirar(`pagina-${l}-${tema}-exportar.png`); await c.tecla("Escape");
          }
        }
        // Os grupos seguintes procuram as coisas pelo nome em português.
        } finally { await lingua("pt"); await feito(); }
        await c.js(() => window.__hnTeste.tema("claro"));
        assert.deepEqual([...new Set(maus)], []);
      },
    },
    exportar: {
      "PDF para ver no ecrã": async () => {
        await caixaDeTexto("Texto do folheto"); await exportarComo("pdf_ecra");
        const [f] = await saiu(); assert.equal(c.ler(f).subarray(0, 5).toString(), "%PDF-"); await botao("Fechar");
      },
      "PDF para a gráfica, com sangria e marcas": async () => {
        await exportarComo("pdf_grafica"); const [f] = await saiu(); await botao("Fechar");
        const t = dentroDoPdf(c.ler(f)); assert.match(t, /TrimBox/); assert.match(t, /BleedBox/); assert.match(t, /PDF\/X-4/);
      },
      "Com texto cortado não deixa exportar, e só sai depois de aceite": async () => {
        await caixaDeTexto("Isto não cabe de maneira nenhuma nesta caixa. ".repeat(4), 60, 300, 140, 330);
        await exportarComo("pdf_ecra");
        await ate(() => c.js(() => document.querySelector("[data-graves]")?.dataset.graves === "1"), "não avisou do texto cortado");
        await c.tirar("pagina-bloqueio.png");
        const p = await onde("dialog button.botao-principal"); assert.equal(p.parado, true, "deixava exportar");
        await clicar("[data-graves] input"); const [f] = await saiu(); assert.ok(f); await botao("Fechar");
      },
      "«Ver onde» leva à caixa cortada": async () => { await exportarComo("pdf_ecra"); await botao("Ver onde"); await feito(); assert.equal((await estado()).objecto?.caixaDeTexto !== undefined, true); },
      "IDML, e voltar a trazê-lo: avisa primeiro e só abre com um sim": async () => {
        await c.tecla("Escape"); await ferramenta("selection"); await exportarComo("idml"); await clicar("[data-graves] input"); const [f] = await saiu(); await botao("Fechar");
        await c.js(() => window.__hnTeste.ir("pagina")); await c.js((f) => { window.__hnTeste.paginaAbrir = f; }, f);
        await botao("Trazer do InDesign"); await ate(() => onde("dialog"), "não perguntou antes de abrir");
        await c.tirar("pagina-antes.png");
        await botao("Cancelar"); assert.match(await c.js(() => window.__hnTeste.ecra()), /pagina$/);
        await botao("Trazer do InDesign"); await clicar("dialog button.botao-principal");
        await ate(() => c.js(() => window.__hnTeste.ecra().includes("paginaEditar")), "não abriu"); assert.equal((await achar("Texto do folheto")).length, 1);
        await c.js(() => { window.__hnTeste.paginaAbrir = null; });
      },
      "PNG de cada página": async () => { await exportarComo("png"); await ate(() => onde("[data-graves] input"), "não avisou"); await clicar("[data-graves] input"); const v = await saiu(); assert.equal(v.length, 2); assert.equal(c.ler(v[0]).subarray(1, 4).toString(), "PNG"); await botao("Fechar"); },
    },
    ...Object.fromEntries(Object.entries(MENUS).map(([g, m]) => [g, { [`Todas as entradas do menu ${m}`]: () => menuInteiro(m) }])),
  };
  // Ficheiros verdadeiros do InDesign, que não estão no repositório: só corre se quem prova os der.
  PROVAS.reais = Object.fromEntries((c.reais ?? []).map((f, i) => [`Abrir, mexer e exportar ${i + 1}: ${f.split(/[\\/]/).pop()}`, async () => {
    await c.js(() => window.__hnTeste.ir("pagina")); await c.js((f) => { window.__hnTeste.paginaAbrir = f; }, f);
    const t0 = Date.now(); await botao("Trazer do InDesign"); await ate(() => onde("dialog"), "não perguntou antes de abrir", 60_000); const lido = Date.now() - t0;
    await c.tirar(`pagina-real-${i + 1}-antes.png`);
    const t1 = Date.now(); await clicar("dialog button.botao-principal"); await ate(() => c.js(() => window.__hnTeste.ecra().includes("paginaEditar") && !!window.__hnTeste.pagina().estado), "não abriu", 60_000); await feito(); const aberto = Date.now() - t1;
    await c.tirar(`pagina-real-${i + 1}.png`);
    const e = await estado(); const paginas = e.folhas.flatMap((x) => x.paginas).length;
    await menu("Editar", "Seleccionar tudo");
    const [x, y] = await noEcra(200, 200); await ferramenta("selection"); const tempos = [];
    await c.mover(x, y); await c.baixo();
    for (let k = 1; k <= 30; k++) { const t = Date.now(); await c.mover(x + k * 2, y + k); await c.js(() => window.__hnTeste.paginaFeito()); tempos.push(Date.now() - t); }
    await c.cima(); await feito(); await botao("Desfazer").catch(() => undefined);
    await exportarComo("pdf_ecra"); await espera(200); await espera(1500); await c.js(() => document.querySelectorAll("[data-graves] input").forEach((x) => x.click())); await feito();
    const t2 = Date.now(); const [saida] = await saiu(); const exportado = Date.now() - t2;
    console.log(`  ${paginas} páginas; ler ${lido} ms, abrir ${aberto} ms, um movimento ${tempos.sort((a, b) => a - b)[15]} ms, PDF ${exportado} ms, ${c.ler(saida).length} bytes`);
    await botao("Fechar"); assert.equal((await estado()).erro, null);
  }]));
  for (const g of GRUPOS.filter((x) => !so.length || so.includes(x))) {
    if (!MENUS[g]) { const x = { id: `${g} · Começar um documento`, ok: true }; await documento().catch((e) => { x.ok = false; x.motivo = e.message; }); feitos.push(x); aoAcabar(x); }
    for (const [nome, prova] of Object.entries(PROVAS[g])) {
      const x = { id: `${g} · ${nome}`, ok: true };
      try {
        await prova();
        const erros = (await c.erros()).filter((e) => !/ResizeObserver/.test(e));
        if (erros.length) throw new Error(`erros na consola: ${erros.join(" | ")}`);
      } catch (e) {
        x.ok = false; x.motivo = e.message.split("\n").slice(0, 12).join(" ");
        await c.tirar(`falhou-${g}-${nome.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 40)}.png`).catch(() => undefined);
        await c.js(() => { for (const b of document.querySelectorAll("dialog[open] button")) if (/Cancelar|Fechar/.test(b.textContent)) return b.click(); }).catch(() => undefined);
      }
      feitos.push(x); aoAcabar(x);
    }
  }
  return feitos;
}
