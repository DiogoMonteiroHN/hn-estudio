// A Foto como uma pessoa a usa, no mesmo molde de foto-ferramentas.mjs: com uma imagem importada por cima, um texto, uma máscara
// ou a máscara rápida ligada, e não só com uma fotografia limpa. O que não se pode fazer tem de o dizer, e o botão tem de resolver.
import { menu } from "./foto-menus.mjs";

const MENUS = ["editar", "imagem", "camada", "seleccionar", "filtro"];

const estado = async (k) => { const d = await k.doc(); return [d.largura, d.altura, d.mascaraRapida, d.camadas.map((c) => [c.id, c.tipo, c.limites, c.mascara, (c.filhas ?? []).map((x) => x.id)])]; };
const recado = (k) => k.js(() => [...document.querySelectorAll(".foto-recado")].map((x) => x.innerText).join(" "));
/** Cola uma imagem, como quem a copia do navegador: entra protegida, por cima. */
async function importar(k) {
  const n = (await k.doc()).camadas.length;
  await k.js(async () => {
    const c = document.createElement("canvas"); c.width = 400; c.height = 300;
    const x = c.getContext("2d"); x.fillStyle = "#d8c8b0"; x.fillRect(0, 0, 400, 300); x.fillStyle = "#205080"; x.fillRect(120, 80, 160, 140);
    const b = await new Promise((r) => c.toBlob(r, "image/png")); const d = new DataTransfer(); d.items.add(new File([b], "x.png", { type: "image/png" }));
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true }));
  });
  await k.espera(async () => (await k.doc()).camadas.length > n, "a imagem não entrou"); await k.sossego();
}
const rapida = async (k) => { await importar(k); await k.escolher("mao"); await k.tecla("q"); await k.sossego(); k.certo((await k.doc()).mascaraRapida, "a máscara rápida não ligou"); };
const activa = async (k) => { const d = await k.doc(); return d.camadas.find((c) => c.id === d.activa); };
const caso = (preparar, gesto, confere, mais) => ({ doMenu: true, soEstado: estado, preparar, gesto, confere, ...mais });
const SO_NA_IMAGEM = ["borracha_fundo", "borracha_magica", "olhos_vermelhos", "substituir_cor", "pincel_historico", "pincel_artistico"];
const RISCO = [[180, 140], [240, 180]];

export const DO_USO = Object.fromEntries(Object.entries({
  /** Na máscara rápida, o que se pinta vê-se, a vermelho. */
  pintar_na_rapida: { doMenu: true, preparar: async (k) => { await rapida(k); await k.escolher("pincel"); }, gesto: (k) => k.arrastar(RISCO),
    confere: async (k) => { k.certo((await k.dif("antes", "depois")).n > 0.1, "pintou-se e não se viu nada"); k.certo((await k.doc()).camadas.length === 2, "criou uma camada"); } },
  /** As que só trabalham na imagem dizem-no, e o botão sai da máscara. */
  ...Object.fromEntries(SO_NA_IMAGEM.map((f) => [`${f}_na_rapida`, caso(async (k) => { await rapida(k); await k.escolher(f); }, async (k) => {
    k.p = (await k.doc()).historico.agora; await k.arrastar(RISCO);
    k.certo(await k.ha(".foto-recado button"), `não disse nada que ajude: «${await recado(k)}»`); k.certo((await k.doc()).historico.agora === k.p, "mexeu no trabalho");
    await k.carregarEm(".foto-recado button"); await k.sossego();
  }, async (k) => k.certo(!(await k.doc()).mascaraRapida, "o botão não saiu da máscara"))])),
  /** Numa imagem importada, o botão do recado torna-a retocável e a borracha já apaga. */
  borracha_na_importada: caso(async (k) => { await importar(k); await k.escolher("borracha"); }, async (k) => {
    await k.arrastar(RISCO); await k.carregarEm(".foto-recado button"); await k.sossego();
  }, async (k) => k.certo((await activa(k)).tipo === "pixeis", "continua por retocar")),
  /** Um comando do menu que a imagem importada não aceita: passa-a e abre a janela que se pediu. */
  menu_na_importada: caso(importar, async (k) => {
    await menu(k, "edit.contentAwareScale"); await k.carregarEm(".foto-recado button"); await k.espera(() => k.ha(".foto-accao"), "não continuou com o que se pediu"); await k.tecla("Escape"); await k.sossego();
  }, async (k) => k.certo((await activa(k)).tipo === "pixeis", "não passou a imagem")),
  /** Criada a máscara, o pincel pinta nela e não numa camada nova. */
  pintar_na_mascara: { doMenu: true, preparar: async (k) => { await importar(k); await menu(k, "layer.layerMask.revealAll"); await k.escolher("borracha"); }, gesto: (k) => k.arrastar(RISCO),
    confere: async (k) => { k.certo((await k.doc()).camadas.length === 2 && (await activa(k)).tipo === "objecto", "não pintou na máscara"); k.certo((await k.dif("antes", "depois")).n > 0.1, "a máscara não escondeu nada"); } },
  /** Clicar fora do texto acaba-o; não faz outro. */
  clicar_fora_do_texto: caso(async (k) => { await k.escolher("texto"); }, async (k) => {
    await k.clicar(150, 300); k.n = (await k.doc()).camadas.length; await k.clicar(450, 380);
  }, async (k) => k.certo((await k.doc()).camadas.length <= k.n, "fez outro texto")),
  /** Ctrl+G e Ctrl+Shift+G, com o fundo de fora. */
  agrupar: caso((k) => k.forma(60, 60, 200, 100), async (k) => { await k.tecla("g", ["Control"]); await k.sossego(); }, async (k) => k.certo((await activa(k)).tipo === "grupo", "não agrupou")),
  /** Só com um grupo à vista, «Fundir visíveis» funde o que ele tem. */
  fundir_um_grupo: caso(async (k) => { await k.forma(60, 60, 200, 100); await k.tecla("g", ["Control"]); await k.sossego(); await k.carregarEm('.foto-camadas button[aria-label^="Esconder Fotografia"]'); await k.sossego(); },
    (k) => menu(k, "layer.mergeVisible"), async (k) => k.certo((await k.doc()).camadas.every((c) => c.tipo !== "grupo"), "não fundiu")),
  /** O texto que não cabe avisa, e «Aumentar a caixa» mostra-o todo. */
  aumentar_a_caixa: caso((k) => k.escolher("texto"), async (k) => {
    await k.arrastar([[100, 100], [260, 140]]);
    await k.js(() => { const a = document.querySelector("textarea.foto-texto"); a.focus(); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(a, "um texto comprido que tem de dar várias linhas e não cabe nesta caixa"); a.dispatchEvent(new Event("input", { bubbles: true })); });
    await k.sossego(); await k.espera(() => k.ha(".foto-nao-cabe button"), "não avisou de que o texto não cabe");
    k.antes = (await k.doc()).camadas[0].texto.caixa.Box.height; await k.carregarEm(".foto-nao-cabe button"); await k.sossego();
  }, async (k) => { const x = (await k.doc()).camadas[0].texto; k.certo(!x.naoCabe && x.caixa.Box.height > k.antes, `ficou com ${x.caixa.Box.height} de altura e naoCabe ${x.naoCabe}`); k.certo(!(await k.ha(".foto-nao-cabe")), "o aviso ficou"); }),
  /** Mover a vista com a caixa do texto vazia não leva a camada. */
  vista_com_texto_vazio: caso((k) => k.escolher("texto"), async (k) => {
    await k.clicar(150, 200); k.n = (await k.doc()).camadas.length;
    await k.js(() => { const a = document.querySelector("textarea.foto-texto"); a.focus(); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(a, ""); a.dispatchEvent(new Event("input", { bubbles: true })); });
    await k.sossego();
    await k.js(() => document.querySelector(".foto-folha").parentElement.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 1, pointerId: 1 })));
    await k.js(() => document.querySelector(".foto-folha").parentElement.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 1, pointerId: 1 })));
    await k.sossego();
  }, async (k) => k.certo((await k.doc()).camadas.length === k.n, "a camada desapareceu")),
  /** O recado de uma acção sai quando se faz outra. */
  recado_velho: caso(async () => {}, async (k) => { await menu(k, "select.sky"); k.certo(await recado(k), "sem céu, não disse nada"); await menu(k, "layer.new.group"); }, async (k) => k.certo(!(await recado(k)), `ficou lá: «${await recado(k)}»`)),
  /** Cada linha acesa dos menus tem de se poder fazer: sem respostas do motor em bruto. */
  ...Object.fromEntries([["importada", importar], ["rapida", rapida]].flatMap(([nome, preparar]) => MENUS.map((m) => [`menu_${m}_${nome}`, {
    doMenu: true, soVista: true, preparar, gesto: async (k) => { k.maus = await percorrer(k, m); }, confere: async (k) => k.certo(!k.maus.length, k.maus.join(" | ").slice(0, 900)),
  }]))),
}).map(([n, c]) => [`uso:${n}`, c]));

/** Carrega em todas as linhas acesas de um menu e desfaz. Devolve as que o motor recusou. */
async function percorrer(k, m) {
  const maus = [];
  const abrir = async (sub) => { await k.carregarEm(`[data-menu="${m}"]`); if (sub) await k.carregarEm(`[data-sub="${sub}"]`); await k.espera(() => k.ha(".foto-menus[aria-busy=false]"), "o motor não disse o que apagar no menu"); await k.sossego(); };
  const fechar = async () => { for (let i = 0; i < 3 && (await k.ha(".foto-fora-menus")); i++) await k.tecla("Escape"); };
  const linhas = (sub) => k.js((sub) => [...document.querySelectorAll(".foto-menu [data-accao]")].filter((x) => !x.disabled).map((x) => ({ id: x.dataset.accao, sub })), sub);
  await abrir(); const lista = await linhas(null); const subs = await k.js(() => [...document.querySelectorAll(".foto-menu [data-sub]")].map((x) => x.dataset.sub)); await fechar();
  for (const s of subs) { await abrir(s); const de = await linhas(s); lista.push(...de.filter((x) => !lista.some((y) => y.id === x.id))); await fechar(); }
  for (const x of lista) {
    const p = (await k.doc()).historico.agora;
    await abrir(x.sub); await k.carregarEm(`.foto-menu [data-accao="${x.id}"]`); await k.sossego();
    if (await k.ha(".foto-recado[role=alert]")) { maus.push(`${x.id}: ${await recado(k)}`); await k.carregarEm(".foto-recado[role=alert] button[aria-label]").catch(() => undefined); }
    const mesa = await k.mesa(); if (mesa.accao || mesa.transformar || mesa.recorte) { await k.tecla("Escape"); await k.sossego(); }
    for (let i = 0; i < 6 && (await k.doc()).historico.agora > p; i++) await k.desfazer();
  }
  return maus;
}
