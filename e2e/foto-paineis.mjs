// Os painéis do lado direito, as opções do Mover e as teclas dos menus, no mesmo molde de foto-ferramentas.mjs: com o rato e o
// teclado, conferido na imagem ou no que ficou no trabalho, desfeito, refeito, gravado e aberto outra vez.
import { corDaAmostra, escreverNoPainel, luz, perto } from "./foto-ferramentas.mjs";
import { aplicar, menu, PREPARAR, regular, texto } from "./foto-menus.mjs";

const P = ".foto-painel";
const separador = async (k, x) => { await k.carregarEm(`[data-painel="${x}"]`); await k.sossego(); };
/** Mexe num campo do painel: uma barra pelo número, uma lista, um visto. */
async function campo(k, nome, valor) {
  const s = `${P} [data-opcao="${nome}"]`;
  k.certo(await k.ha(s), `o painel não tem ${nome}`);
  const que = await k.js((s) => { const e = document.querySelector(s); return e.matches(".foto-barra") ? "barra" : e.matches("select") ? "lista" : "sim"; }, s);
  if (que === "barra") {
    await k.carregarEm(`${s} .foto-numero-op`);
    await k.tecla("a", ["Control"]);
    await k.mao.escrever(String(valor));
    await k.tecla("Enter");
  } else if (que === "lista") {
    await k.js((s, v) => { const e = document.querySelector(s); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("change", { bubbles: true })); }, s, valor);
  } else await k.carregarEm(s);
  await k.sossego();
}
const abrirSeccao = async (k, i) => { await k.js((i) => document.querySelectorAll(".foto-painel details")[i].querySelector("summary").setAttribute("data-alvo", String(i)), i); await k.carregarEm(`[data-alvo="${i}"]`); };
const activa = async (k) => { const d = await k.doc(); return d.camadas.find((c) => c.id === d.activa); };
const mudou = (min = 0.3) => async (k) => { const d = await k.dif("antes", "depois", 3); k.certo(d.medida || d.n > min, `a imagem não mudou (${d.n.toFixed(2)}%)`); };
const preparar = (...quais) => async (k) => { for (const q of quais) await (typeof q === "function" ? q : PREPARAR[q])(k); };
const caso = (c) => ({ doMenu: true, soEstado: c.soVista ? undefined : texto, ...c });
const doPainel = (prep, faz, confere) => caso({ preparar: preparar(...prep), gesto: faz, confere: async (k) => { await confere(k, await activa(k)); } });
const px = (k, x, y) => k.px("depois", x, y);
const degrade = (k) => menu(k, "layer.newFillLayer.gradient");

export const DOS_PAINEIS = Object.fromEntries(Object.entries({
  opacidade: doPainel(["forma"], (k) => campo(k, "opacidade", 50), async (k) => { const c = await px(k, 260, 110); k.certo(!perto(c, corDaAmostra(260, 110), 20) && !perto(c, [230, 15, 125], 20), `não ficou a meio: ${c}`); }),
  enchimento: doPainel(["forma", "efeito"], (k) => campo(k, "enchimento", 0), async (k) => { k.certo(perto(await px(k, 290, 130), corDaAmostra(290, 130), 6), "a forma não desapareceu"); await mudou()(k); }),
  mistura: doPainel(["forma"], (k) => campo(k, "mistura", "Multiply"), async (k, c) => { k.certo(c.mistura === "Multiply", c.mistura); }),
  trancas: doPainel(["forma"], async (k) => { await k.js(() => document.querySelectorAll(".foto-trancas button")[2].setAttribute("data-alvo", "t")); await k.carregarEm('[data-alvo="t"]'); await k.sossego(); }, async (k, c) => {
    k.certo(c.trancas.posicao, `trancas: ${JSON.stringify(c.trancas)}`);
    await k.escolher("mover"); await k.opcao("sozinho", false); await k.arrastar([[260, 110], [330, 170]]); await k.opcao("sozinho", true);
    k.certo((await activa(k)).limites.join() === c.limites.join(), "trancada na posição, mexeu-se na mesma");
    if (await k.ha(".foto-recado")) await k.tecla("Escape");
  }),
  mascara: doPainel(["seleccao", "mascara"], async (k) => { await campo(k, "mascara_densidade", 50); await campo(k, "mascara_esbater", 20); }, async (k, c) => { k.certo(Math.abs(c.mascaraDensidade - 0.5) < 0.01 && c.mascaraEsbater === 20, `${c.mascaraDensidade} ${c.mascaraEsbater}`); await mudou()(k); }),
  degrade: doPainel([degrade], async (k) => {
    k.certo(await k.ha(`${P} [data-opcao="angle"]`), "os campos do degradê não apareceram ao criar a camada");
    await campo(k, "angle", 0);
  }, async (k) => {
    k.certo(Math.abs(luz(await px(k, 20, 20)) - luz(await px(k, 20, 430))) < 6 && Math.abs(luz(await px(k, 20, 220)) - luz(await px(k, 580, 220))) > 60, "não ficou deitado");
    await k.desfazer();
    const v = await k.js(() => document.querySelector('.foto-painel [data-opcao="angle"] .foto-numero-op').value);
    k.certo(/^90/.test(v), `depois de desfazer, o painel diz ${v}`);
    await k.refazer();
  }),
  forma: doPainel(["forma"], async (k) => { await campo(k, "forma_traco", true); await campo(k, "traco_largura", 12); }, async (k, c) => { k.certo(c.forma.traco?.largura === 12, JSON.stringify(c.forma.traco)); await mudou()(k); }),
  caracter: doPainel(["texto"], async (k) => { await abrirSeccao(k, 0); await campo(k, "caps", true); await campo(k, "underline", true); await campo(k, "larguraDaLetra", 60); }, async (k, c) => { k.certo(c.texto.maiusculas === "AllCaps" && c.texto.sublinhado && Math.round(c.texto.larguraDaLetra * 100) === 60, JSON.stringify(c.texto)); await mudou()(k);
    k.certo(await k.js(() => document.querySelector('.foto-painel [data-opcao="caps"]').checked && /^60/.test(document.querySelector('.foto-painel [data-opcao="larguraDaLetra"] .foto-numero-op').value)), "o painel não mostra o que ficou"); }),
  paragrafo: doPainel(["caixa"], async (k) => { await k.carregarEm(`${P} [data-valor="right"]`); await k.sossego(); await abrirSeccao(k, 1); await campo(k, "endIndent", 40); }, async (k, c) => { k.certo(c.texto.alinhar === "right" && Math.abs(c.texto.paragrafo.direita - 40) < 1, JSON.stringify(c.texto.paragrafo)); await mudou()(k); }),
  camadas_ajuste: doPainel([], async (k) => { await menu(k, "layer.newAdjustmentLayer.posterize"); await campo(k, "levels", 2); }, async (k, c) => { k.certo(c.tipo === "ajuste", c.tipo); await mudou()(k); }),
  editar_efeito: doPainel(["forma", "efeito"], async (k) => { await k.carregarEm('[data-extra="e0"] .foto-extra-nome'); await k.sossego(); await regular(k, { size: 14 }); await aplicar(k); }, async (k, c) => { k.certo(JSON.stringify(c.efeitos.lista[0]).includes("14"), JSON.stringify(c.efeitos.lista[0]).slice(0, 200)); await mudou()(k); }),
  editar_filtro: doPainel(["objecto", "filtrado"], async (k) => { await k.carregarEm('[data-extra="f0"] .foto-extra-nome'); await k.sossego(); await k.carregarEm('.foto-accao .foto-barra .foto-numero-op'); await k.tecla("a", ["Control"]); await k.mao.escrever("40"); await k.tecla("Tab"); await k.sossego(); await aplicar(k); }, async (k, c) => { k.certo(c.filtros.length === 1 && JSON.stringify(c.filtros[0].params).includes("40"), JSON.stringify(c.filtros)); await mudou()(k); }),
  esconder_efeito: doPainel(["forma", "efeito"], async (k) => { await k.carregarEm('[data-extra="e0"] .foto-ic'); await k.sossego(); }, async (k) => { await mudou()(k); await k.carregarEm('[data-extra="e0"] .foto-ic'); await k.tirar("outra"); k.certo((await k.dif("antes", "outra", 3)).n < 0.02, "voltar a mostrar não deu o mesmo"); await k.desfazer(); }),
  cores: caso({ soVista: true, gesto: async (k) => {
    await separador(k, "amostras");
    await k.escolher("pincel"); await k.corDaFrente("#00A060");
    k.quantas = await k.js(() => document.querySelectorAll(".foto-painel [data-cor]").length);
    await k.carregarEm(`${P} .foto-linha .botao`); await k.sossego();
  }, confere: async (k) => {
    k.certo(await k.ha(`${P} [data-cor="#00A060"]`) && (await k.js(() => document.querySelectorAll(".foto-painel [data-cor]").length)) === k.quantas + 1, "a cor não ficou guardada");
    await k.corDaFrente("#123456"); await k.carregarEm(`${P} [data-cor="#00A060"]`);
    k.certo((await k.mesa()).frente === "#00A060", "a amostra não pôs a cor");
    await k.js(() => document.querySelectorAll(".foto-painel .foto-linha .botao")[1].setAttribute("data-alvo", "a")); await k.carregarEm('[data-alvo="a"]'); await k.sossego();
    k.certo(!(await k.ha(`${P} [data-cor="#00A060"]`)), "«Apagar» não tirou a amostra");
  } }),
  histograma: caso({ soVista: true, gesto: async (k) => { await separador(k, "histograma"); k.h = await k.js(() => document.querySelector(".foto-histograma svg")?.innerHTML); await menu(k, "image.adjustments.invert"); await k.pausa?.(300); await k.espera(async () => (await k.js(() => document.querySelector(".foto-histograma svg")?.innerHTML)) !== k.h, "o histograma não seguiu a imagem"); }, confere: async (k) => { k.certo(k.h?.length > 200, "o histograma está vazio"); } }),
  canais_esconder: caso({ soEstado: undefined, soVista: true, gesto: async (k) => { await separador(k, "canais"); await k.carregarEm('[data-canal="red"] .foto-ic'); await k.sossego(); }, confere: async (k) => { k.certo(!(await k.doc()).canais.colors[0].visible, "o vermelho continua à vista"); await mudou()(k); } }),
  canais_guardar: caso({ preparar: preparar("seleccao"), gesto: async (k) => {
    await separador(k, "canais");
    const guardar = async () => { await k.carregarEm('.foto-lado [data-painel="canais"]'); await k.js(() => [...document.querySelectorAll(".foto-camadas footer button")].at(-1).setAttribute("data-alvo", "g")); await k.carregarEm('[data-alvo="g"]'); await k.sossego(); };
    await guardar(); await guardar();
    await k.js(() => document.querySelector('[data-canal="0"]').querySelectorAll(".foto-ic")[2].setAttribute("data-alvo", "l")); await k.carregarEm('[data-alvo="l"]'); await k.sossego();
    await guardar();
  }, confere: async (k) => { const n = (await k.doc()).canais.alpha.map((c) => c.name); k.certo(n.length === 2 && new Set(n).size === 2, `os nomes repetem-se: ${n}`); } }),
  caminhos_guardar: caso({ gesto: async (k) => {
    for (let i = 0; i < 3; i++) {
      await k.escolher("f_rect"); await k.opcao("fazer", "caminho"); await k.arrastar([[220, 60], [340, 200]]);
      await separador(k, "caminhos"); await k.carregarEm('[data-caminho="work"]');
      await k.js(() => [...document.querySelectorAll(".foto-accoes-do-caminho button")].at(-1).setAttribute("data-alvo", "p")); await k.carregarEm('[data-alvo="p"]'); await k.sossego();
      if (i === 1) { await k.js(() => [...document.querySelectorAll("[data-caminho]")].find((x) => x.dataset.caminho !== "work").querySelector(".foto-ic").setAttribute("data-alvo", "x")); await k.carregarEm('[data-alvo="x"]'); await k.sossego(); }
    }
  }, confere: async (k) => { const d = await k.doc(); k.certo(d.caminhos.length === 2 && new Set(d.caminhos).size === 2 && !d.caminhoDeTrabalho, `ficaram ${d.caminhos}, em curso: ${d.caminhoDeTrabalho}`); } }),
  historico: caso({ soVista: true, preparar: preparar("forma", "forma2"), gesto: async (k) => {
    await separador(k, "historico"); const n = (await k.doc()).historico.agora; await k.tirar("tudo");
    await k.carregarEm('[data-passo="0"]'); await k.sossego(); k.certo((await k.doc()).camadas.length === 1, "não voltou ao princípio");
    await k.carregarEm(`[data-passo="${n}"]`); await k.sossego();
  }, confere: async (k) => { await k.tirar("fim"); k.certo((await k.dif("tudo", "fim", 3)).n < 0.02, "voltar ao último passo não deu o mesmo"); } }),
  alinhar: doPainel(["forma", "forma3", "duas"], async (k) => { await k.escolher("mover"); await k.js(() => document.querySelectorAll(".foto-alinhar button")[3].setAttribute("data-alvo", "c")); await k.carregarEm('[data-alvo="c"]'); await k.sossego(); }, async (k) => { const [a, b] = (await k.doc()).camadas; k.certo(a.limites[1] === b.limites[1], `${a.limites} / ${b.limites}`); k.certo(await k.js(() => document.querySelectorAll(".foto-alinhar button")[6].disabled), "distribuir duas devia estar apagado"); }),
  teclas: caso({ preparar: preparar("seleccao"), gesto: async (k) => { await k.tecla("j", ["Control"]); await k.tecla("i", ["Control"]); }, confere: async (k) => { k.certo((await k.doc()).camadas.length === 2, "Ctrl+J não fez a camada"); await mudou()(k); } }),
  copiar_colar: caso({ preparar: preparar("seleccao"), gesto: async (k) => { await k.tecla("c", ["Control"]); await k.sossego(); await k.tecla("v", ["Control"]); }, confere: async (k) => { k.certo((await k.doc()).camadas.length === 2, "Ctrl+C e Ctrl+V não deram uma camada"); } }),
  /** Cortar a meio de uma transformação: ela fica feita, e Esc já não tem nada para cancelar. */
  cortar_a_meio: caso({ preparar: preparar("imagem", "miudo"), gesto: async (k) => {
    await k.escolher("mover"); await menu(k, "layer.new.layerViaCopy").catch(() => undefined);
    await PREPARAR.seleccao(k); await k.escolher("mover"); await k.tecla("t", ["Control"]); await k.tecla("x", ["Control"]); await k.sossego();
  }, confere: async (k) => { const m = await k.mesa(); k.certo(!m.transformar, "a transformação ficou aberta"); } }),
  /** Uma janela aberta e esquecida: passado o tempo de gravar sozinho, o trabalho no disco continua sem o filtro. */
  janela_por_decidir: caso({ soVista: true, gesto: async (k) => {
    await menu(k, "filter.pixelate.mosaic"); await k.espera(() => k.ha(".foto-accao"), "a janela não abriu"); await k.sossego();
    await k.mao.pausa(2200);
    k.estava = await k.js(() => window.__hnFoto().guardado);
    await k.tecla("Escape"); await k.sossego();
    await menu(k, "filter.pixelate.mosaic"); await k.sossego(); await aplicar(k);
    await k.espera(() => k.js(() => window.__hnFoto().guardado === "guardado"), "depois de aplicar não gravou", 8000);
  }, confere: async (k) => { k.certo(k.estava !== "guardado", "gravou o que só se estava a ver"); } }),
  /** Escrever um número numa opção não pode prender o teclado: a seguir, copiar, cortar e colar são da imagem, pelas teclas e pelo menu. */
  copiar_depois_de_um_numero: caso({ soVista: true, gesto: async (k) => {
    const quantas = async () => (await k.doc()).camadas.length;
    // Pelo menu primeiro: depois de uma cópia pelas teclas, «Colar» colava essa e o defeito não se via.
    await k.escolher("sel_rect"); await k.opcao("esbater", 0); await k.arrastar([[60, 60], [160, 160]]);
    await menu(k, "edit.copy"); await menu(k, "edit.paste");
    k.certo((await quantas()) === 2, `Copiar e Colar do menu deixaram ${await quantas()} camadas`);
    await k.escolher("mover"); await k.escolher("sel_rect"); await k.opcao("esbater", 0); await k.arrastar([[40, 40], [240, 200]]);
    await k.tecla("c", ["Control"]); await k.sossego(); await k.tecla("v", ["Control"]); await k.sossego();
    k.certo((await quantas()) === 3, `Ctrl+C e Ctrl+V deixaram ${await quantas()} camadas`);
    await k.escolher("mover"); await k.escolher("sel_rect"); await k.opcao("esbater", 0); await k.arrastar([[60, 60], [160, 160]]);
    await k.tecla("x", ["Control"]); await k.sossego();
    await k.tecla("v", ["Control"]); await k.sossego();
    k.certo((await quantas()) === 4, `Ctrl+X e Ctrl+V deixaram ${await quantas()} camadas`);
    // Uma barra fica com o cursor depois de se mexer nela, e não é um campo de escrita.
    await k.js(() => document.querySelector(".foto-painel input[type=range]").focus());
    await k.tecla("v", ["Control"]); await k.sossego();
    k.certo((await quantas()) === 5, "depois de mexer numa barra, Ctrl+V não colou");
    // Dentro do campo, continua a ser do campo.
    await k.carregarEm('[data-opcao="esbater"] .foto-numero-op'); await k.tecla("a", ["Control"]); await k.tecla("c", ["Control"]); await k.tecla("v", ["Control"]); await k.tecla("Escape"); await k.sossego();
    k.certo((await quantas()) === 5, "colar no campo mexeu na imagem");
  }, confere: async () => {} }),
  /** Com a imagem reduzida, o arrasto mostra uma versão rápida; ao parar fica a certa, igual à de quem não arrastou. */
  arrastar_reduzida: caso({ soVista: true, preparar: preparar("forma"), gesto: async (k) => {
    for (let i = 0; i < 5; i++) await menu(k, "afastar");
    const tela = () => k.js(() => { const c = document.querySelector("canvas.foto-imagem"); return { l: c.width, p: [...c.getContext("2d").getImageData(0, 0, c.width, c.height).data] }; });
    await k.escolher("mover"); await k.arrastar([[260, 110], [330, 260]], { passos: 20 }); await k.sossego();
    k.depoisDoGesto = await tela();
    // Aproximar logo depois de arrastar, com quadrados rápidos já fora da vista: não pode ficar a desenhar para sempre.
    await k.arrastar([[330, 260], [260, 110]], { passos: 8 }); await k.arrastar([[260, 110], [330, 260]], { passos: 8 });
    await menu(k, "igual"); await k.sossego();
    for (let i = 0; i < 5; i++) await menu(k, "afastar");
    await k.sossego();
    k.deNovo = await tela();
  }, confere: async (k) => {
    k.certo(k.deNovo.l < 600 && k.deNovo.l === k.depoisDoGesto.l, `a tela tem ${k.deNovo.l} píxeis de largura`);
    const d = k.deNovo.p.filter((v, i) => v !== k.depoisDoGesto.p[i]).length;
    k.certo(d === 0, `ficou a versão rápida: ${d} valores diferentes`);
    await menu(k, "igual");
  } }),
  /** Quantas vezes por segundo a camada anda na imagem enquanto se arrasta, a 27 MP. Mede e diz; não tem um mínimo. */
  velocidade: caso({ soVista: true, gesto: async (k) => {
    await menu(k, "image.imageSize"); await regular(k, { width: 6000 }); await aplicar(k); await k.sossego();
    const d = await k.doc();
    k.certo(d.largura === 6000, `ficou com ${d.largura} de largura`);
    await k.escolher("f_rect"); await k.arrastar([[2000, 600], [3200, 1600]]); await k.escolher("mover"); await k.sossego();
    const [x, y] = await k.ecra(2600, 1100);
    await k.mao.ir(x, y); await k.mao.baixar();
    await k.js(() => { const v = (window.__voltas = { n: 0, de: performance.now(), r: 0 }); const ver = () => { if (!window.__voltas) return; const r = window.__hnFoto().doc.revisao; if (r !== v.r) { v.r = r; v.n++; } requestAnimationFrame(ver); }; ver(); });
    for (let i = 1; i <= 12; i++) await k.mao.ir(x + 90 * Math.sin(i / 2), y + 50 * Math.cos(i / 2), 12);
    const v = await k.js(() => { const { n, de } = window.__voltas; delete window.__voltas; return { n, ms: performance.now() - de, via: window.__hnFoto().via }; });
    await k.mao.largar(); await k.sossego();
    k.voltas = v;
    // Ainda em reduzido mas maior do que a janela: arrasta-se e desloca-se logo a vista, com quadrados rápidos a ficarem de fora.
    while ((await k.js(() => document.querySelector(".foto-folha").getBoundingClientRect().width)) < 2400) await menu(k, "aproximar");
    const [x2, y2] = await k.js(() => { const r = document.querySelector(".foto-janela").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    await k.mao.ir(x2, y2); await k.mao.baixar(); await k.mao.ir(x2 + 60, y2 + 40, 6); await k.mao.largar();
    k.rolou = await k.js(() => { const j = document.querySelector(".foto-janela"); const de = j.scrollLeft; j.scrollLeft = 0; j.scrollTop = 0; return { de, reducao: window.__hnFoto().doc.largura / document.querySelector("canvas.foto-imagem").width }; });
    await k.sossego(); // falha se ficar a desenhar para sempre
    k.nota = `${((v.n * 1000) / v.ms).toFixed(1)} imagens por segundo a ${d.largura} × ${d.altura}, por ${v.via}`;
  }, confere: async (k) => { k.certo(k.voltas.n > 3, `a camada só andou ${k.voltas.n} vezes`); k.certo(k.rolou.de > 0 && k.rolou.reducao >= 2, `a vista não se deslocou em reduzido: ${JSON.stringify(k.rolou)}`); } }),
  /** Aproximar e pôr réguas com um recorte a meio não corta a imagem. */
  ver_a_meio: caso({ soVista: true, gesto: async (k) => {
    await k.escolher("recortar"); await k.arrastar([[0, 0], [60, 60]]); await menu(k, "reguas"); await k.tecla("0", ["Control"]); await k.sossego();
  }, confere: async (k) => { k.certo((await k.doc()).largura === 600 && (await k.mesa()).recorte, "o recorte fechou-se"); await k.tecla("Escape"); await menu(k, "reguas"); } }),
  /** Um menu com um recorte por aplicar: primeiro recorta, e a janela já abre com a medida nova. */
  recorte_e_menu: caso({ gesto: async (k) => {
    await k.escolher("recortar"); await k.opcao("proporcao", "1:1"); await k.sossego();
    await menu(k, "image.imageSize"); await k.espera(() => k.ha(".foto-accao"), "a janela não abriu");
    k.lida = await k.js(() => document.querySelector('.foto-accao [data-opcao="width"] .foto-numero-op').value);
    await k.tecla("Escape"); await k.sossego();
  }, confere: async (k) => { const d = await k.doc(); k.certo(d.largura === d.altura, `ficou ${d.largura} × ${d.altura}`); k.certo(parseInt(k.lida, 10) === d.largura, `a janela dizia ${k.lida} e a imagem tem ${d.largura}`); } }),
}).map(([n, c]) => [`painel:${n}`, c]));
