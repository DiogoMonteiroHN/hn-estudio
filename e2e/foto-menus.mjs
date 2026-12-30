// Os menus da Foto, linha a linha, no mesmo molde de foto-ferramentas.mjs: abre-se o menu com o rato, escolhe-se, mexe-se na
// janela que abrir, cancela-se (tem de ficar como estava), aplica-se, desfaz-se, refaz-se, grava-se e abre-se outra vez.
// «menus:todos» obriga a haver aqui um caso por cada linha dos menus: uma linha nova sem ensaio falha.
import { corDaAmostra, escreverNoPainel, luz, perto } from "./foto-ferramentas.mjs";

const AJUSTES = `
  brightnessContrast levels curves exposure vibrance hueSaturation colorBalance blackWhite photoFilter channelMixer colorLookup selectiveColor
  gradientMap posterize threshold invert shadowsHighlights replaceColor hdrToning equalize desaturate
`.trim().split(/\s+/);
const CAMADAS_DE_AJUSTE = `
  light brightnessContrast levels curves exposure vibrance hueSaturation colorBalance blackWhite photoFilter channelMixer colorLookup selectiveColor
  gradientMap posterize threshold invert clarityDehaze grain rawDevelop
`.trim().split(/\s+/);
const CAMADAS_DE_FILTRO = `
  blur.gaussianBlur blur.boxBlur blur.motionBlur blur.surfaceBlur sharpen.unsharpMask sharpen.smartSharpen noise.addNoise noise.median
  noise.dustAndScratches pixelate.mosaic stylize.emboss stylize.findEdges other.highPass other.maximum other.minimum
`.trim().split(/\s+/);
const FILTROS = `
  blur.average blur.blur blur.blurMore blur.boxBlur blur.gaussianBlur blur.lensBlur blur.motionBlur blur.radialBlur blur.shapeBlur blur.smartBlur
  blur.surfaceBlur blurGallery.fieldBlur blurGallery.irisBlur blurGallery.tiltShift blurGallery.pathBlur blurGallery.spinBlur distort.pinch
  distort.polarCoordinates distort.ripple distort.shear distort.spherize distort.twirl distort.wave distort.zigZag noise.addNoise noise.despeckle
  noise.dustAndScratches noise.median noise.reduceNoise pixelate.colorHalftone pixelate.crystallize pixelate.facet pixelate.fragment pixelate.mezzotint
  pixelate.mosaic pixelate.pointillize render.clouds render.differenceClouds render.fibers render.lensFlare render.relight sharpen.sharpen
  sharpen.sharpenEdges sharpen.sharpenMore sharpen.smartSharpen sharpen.unsharpMask stylize.diffuse stylize.emboss stylize.extrude stylize.findEdges
  stylize.oilPaint stylize.solarize stylize.tiles stylize.traceContour stylize.wind other.highPass other.maximum other.minimum other.offset
  other.colorToAlpha gallery.coloredPencil gallery.cutout gallery.dryBrush gallery.filmGrain gallery.fresco gallery.neonGlow gallery.paintDaubs
  gallery.paletteKnife gallery.plasticWrap gallery.posterEdges gallery.roughPastels gallery.smudgeStick gallery.sponge gallery.underpainting
  gallery.watercolor gallery.accentedEdges gallery.angledStrokes gallery.crosshatch gallery.darkStrokes gallery.inkOutlines gallery.spatter
  gallery.sprayedStrokes gallery.sumiE gallery.basRelief gallery.chalkCharcoal gallery.charcoal gallery.chrome gallery.conteCrayon gallery.graphicPen
  gallery.halftonePattern gallery.notePaper gallery.photocopy gallery.plaster gallery.reticulation gallery.stamp gallery.tornEdges gallery.waterPaper
  gallery.craquelure gallery.grain gallery.mosaicTiles gallery.patchwork gallery.stainedGlass gallery.texturizer gallery.glass gallery.oceanRipple
  gallery.diffuseGlow gallery.glowingEdges lensCorrection
`.trim().split(/\s+/);

/** O que há no trabalho, sem o que muda sempre; a selecção vai com a forma dela, não só a caixa. */
const estado = (k) => k.js(async () => {
  const { doc } = window.__hnFoto();
  // Onde se está a pintar (camada ou máscara) é do ecrã, não do trabalho: desfazer não mexe nisso.
  const { revisao, abertura, historico, podeDesfazer, podeRefazer, alvoMascara, ...resto } = doc;
  if (resto.canais) resto.canais = { ...resto.canais, target: null };
  let mapa = 0;
  if (doc.seleccao) {
    const r = await window.__TAURI_INTERNALS__.invoke("foto_pixeis", { pedido: { pedido: "seleccao", f: 2 } });
    for (const x of new Uint8Array(r)) mapa = (Math.imul(mapa, 31) + x) | 0;
  }
  return { ...resto, mapa };
});
const texto = async (k) => JSON.stringify(await estado(k));

/** Abre o menu com o rato e carrega na linha. */
async function menu(k, id) {
  const onde = await k.js((id) => {
    const ms = [...document.querySelectorAll("[data-menu]")].map((x) => x.dataset.menu);
    return (window.__ondeEsta ??= {})[id] ?? ms;
  }, id);
  const tentar = async (m, sub) => {
    await k.carregarEm(`[data-menu="${m}"]`);
    if (sub) await k.carregarEm(`[data-sub="${sub}"]`);
    if (!(await k.ha(`[data-accao="${id}"]`))) return false;
    if (await k.js((s) => document.querySelector(s).disabled, `[data-accao="${id}"]`)) throw new Error(`«${id}» está apagado no menu`);
    await k.js((id, x) => { window.__ondeEsta[id] = x; }, id, [m, sub]);
    await k.carregarEm(`[data-accao="${id}"]`);
    return true;
  };
  if (!Array.isArray(onde) || onde.length !== 2 || onde.includes("editar")) {
    for (const m of onde) {
      await k.carregarEm(`[data-menu="${m}"]`);
      const subs = await k.js(() => [...document.querySelectorAll("[data-sub]")].map((x) => x.dataset.sub));
      await k.tecla("Escape");
      for (const s of [null, ...subs]) {
        if (await tentar(m, s)) return void (await k.sossego());
        await k.tecla("Escape");
        if (await k.ha(".foto-fora-menus")) await k.tecla("Escape");
      }
    }
    throw new Error(`«${id}» não está nos menus`);
  }
  k.certo(await tentar(...onde), `«${id}» não abriu`);
  await k.sossego();
}

const NA_JANELA = ".foto-accao";
/** Mexe num campo da janela aberta. */
async function regular(k, valores) {
  for (const [nome, valor] of Object.entries(valores)) {
    const s = `${NA_JANELA} [data-opcao="${nome}"]`;
    k.certo(await k.ha(s), `a janela não tem ${nome}`);
    const que = await k.js((s) => { const e = document.querySelector(s); return e.matches(".foto-barra") ? "barra" : e.matches("select") ? "lista" : e.matches("input") ? "texto" : e.querySelector(".foto-hex") ? "cor" : "sim"; }, s);
    if (que === "barra" || que === "cor" || que === "texto") {
      await k.carregarEm(que === "barra" ? `${s} .foto-numero-op` : que === "cor" ? `${s} .foto-hex` : s);
      await k.tecla("a", ["Control"]);
      await k.mao.escrever(String(valor));
      await k.tecla("Tab");
    } else if (que === "lista") {
      k.certo(await k.js((s, v) => { const e = document.querySelector(s); if (![...e.options].some((o) => o.value === v)) return false; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("change", { bubbles: true })); return true; }, s, valor), `${nome} não tem ${valor}`);
    } else if ((await k.js((s) => document.querySelector(`${s} input`).checked, s)) !== valor) await k.carregarEm(`${s} input`);
    await k.sossego();
  }
}
const mexeu = async (k) => { await k.tirar("agora"); return (await k.dif("antes", "agora", 3)).n > 0.3; };
/** Sem valores dados: se a janela abre sem mudar nada, puxa as barras uma a uma até se ver. */
async function atePegar(k) {
  if (await mexeu(k)) return;
  const barras = await k.js(() => [...document.querySelectorAll(".foto-accao .foto-barra")].map((b) => { const r = b.querySelector("[type=range]"); return [b.dataset.opcao, r.max === "1000" && r.step === "1" ? null : Number(r.min) + (r.max - r.min) * 0.8]; }));
  for (const [nome, v] of barras) { await regular(k, { [nome]: v ?? 30 }); if (await mexeu(k)) return; }
  throw new Error("nenhuma barra da janela mudou a imagem");
}
const aplicar = async (k) => { await k.carregarEm(`${NA_JANELA} .botao-principal`); await k.espera(async () => !(await k.ha(NA_JANELA)), "a janela não fechou"); await k.sossego(); };
const cancelar = async (k) => { await k.tecla("Escape"); await k.espera(async () => !(await k.ha(NA_JANELA)), "Esc não fechou a janela"); await k.sossego(); };

export { menu, regular, aplicar, texto, folha };
export const PREPARAR = {
  // A app lembra-se das opções de cada ferramenta: o «Esbater» de um ensaio anterior mudava esta selecção.
  seleccao: async (k) => { await k.escolher("sel_rect"); await k.opcao("esbater", 0); await k.arrastar([[40, 40], [240, 200]]); },
  elipse: async (k) => { await k.escolher("sel_elipse"); await k.opcao("esbater", 0); await k.arrastar([[40, 40], [240, 200]]); },
  forma: (k) => k.forma(200, 60, 120, 100),
  forma2: (k) => k.forma(260, 120, 140, 120),
  forma3: (k) => k.forma(430, 32, 60, 60),
  duas: (k) => camadas(k, 0, 1),
  tres: (k) => camadas(k, 0, 1, 2),
  imagem: async (k) => { await menu(k, "layer.new.layer"); await k.escolher("pincel"); await k.opcoes({ tamanho: 60 }); await k.arrastar([[220, 60], [340, 160]]); },
  texto: async (k) => { await k.escolher("texto"); await k.opcoes({ tamanhoLetra: 60 }); await k.clicar(200, 220); await escreverNoPainel(k, "Olá mundo"); },
  caixa: async (k) => { await k.escolher("texto"); await k.arrastar([[200, 40], [500, 200]]); await escreverNoPainel(k, "um texto que dobra dentro da caixa dele"); },
  caminho: async (k) => { await k.escolher("f_rect"); await k.opcao("fazer", "caminho"); await k.arrastar([[220, 60], [340, 200]]); },
  mover: (k) => k.escolher("mover"),
  grupo: async (k) => { await k.forma(200, 60, 120, 100); await menu(k, "layer.groupLayers"); },
  baixo: (k) => camadas(k, 1),
  objecto: (k) => menu(k, "layer.smartObjects.convertToSmartObject"),
  filtrado: async (k) => { await menu(k, "filter.pixelate.mosaic"); await aplicar(k); },
  efeito: async (k) => { await menu(k, "efeitos"); await k.carregarEm(`${NA_JANELA} [data-efeito="stroke"]`); await k.sossego(); await aplicar(k); },
  copiarEfeito: async (k) => { await menu(k, "layer.layerStyle.copyLayerStyle"); },
  mascara: (k) => menu(k, "layer.layerMask.revealSelection"),
  vectorial: (k) => menu(k, "layer.vectorMask.currentPath"),
  copiar: (k) => menu(k, "edit.copy"),
  tirarSeleccao: (k) => menu(k, "select.deselect"),
  vertical: (k) => menu(k, "type.orientation.vertical"),
  guardada: async (k) => { await menu(k, "select.saveSelection"); await aplicar(k); await menu(k, "select.deselect"); },
  semGuias: async (k) => { if ((await k.mesa()).guias) await menu(k, "guias"); },
  guia: async (k) => { await menu(k, "view.newGuide"); await aplicar(k); },
  rodada: async (k) => { await k.escolher("rodar_vista"); await k.opcao("angulo", 30); },
  transformada: async (k) => { await k.escolher("mover"); await menu(k, "transformar"); await k.arrastar([[240, 120], [280, 150]]); await k.tecla("Enter"); await k.sossego(); },
};
async function camadas(k, ...quais) {
  for (const [n, i] of quais.entries()) {
    await k.js((i) => { document.querySelectorAll("[data-alvo]").forEach((x) => x.removeAttribute("data-alvo")); document.querySelectorAll(".foto-camada .foto-camada-nome")[i].setAttribute("data-alvo", ""); }, i);
    if (n) await k.mao.carregar("Control");
    await k.carregarEm("[data-alvo]");
    if (n) await k.mao.soltar("Control");
    await k.sossego();
  }
}

/**
 * Um caso. `prep`: o que fazer antes, pela ordem. `valores`: o que regular na janela (`"auto"`: o que for preciso até se ver).
 * `ver`: além de mudar, o que tem de ter acontecido. `so: "estado"`: não se vê na imagem, vê-se no trabalho.
 */
function caso(id, { prep = [], janela = false, valores, ver, so, depois, vista, pouco = 0.3, ...resto } = {}) {
  return {
    doMenu: true, soEstado: so === "sempre" || vista ? undefined : texto, soVista: !!vista,
    preparar: async (k) => { for (const p of prep) await PREPARAR[p](k); },
    gesto: async (k) => {
      k.antesDeTudo = await estado(k);
      [k.mesaAntes, k.folhaAntes] = [await k.mesa(), await folha(k)];
      const mexer = async () => {
        await menu(k, id);
        if (!janela) return;
        k.certo(await k.ha(`${NA_JANELA}[data-janela="${id}"]`), "a janela não abriu");
        if (typeof valores === "function") await valores(k);
        else if (valores === "auto") await atePegar(k);
        else if (valores) await regular(k, valores);
      };
      if (janela) {
        const antes = await texto(k);
        await mexer();
        await cancelar(k);
        await k.tirar("cancelado");
        k.certo((await k.dif("antes", "cancelado", 3)).n < 0.02 && (await texto(k)) === antes, "cancelar não deixou como estava");
        k.certo(!(await k.doc()).podeRefazer, "o que se cancelou voltava com «Refazer»");
      }
      await mexer();
      if (janela) await aplicar(k);
      await depois?.(k);
      await k.tirar("depois");
    },
    confere: async (k) => {
      const d = await k.dif("antes", "depois", 3);
      if (!vista) k.certo(so === "estado" ? JSON.stringify(k.antesDeTudo) !== (await texto(k)) : d.medida || d.n > pouco, `não mudou nada (${d.n.toFixed(2)}% da imagem)`);
      await ver?.(k, d);
    },
    ...resto,
  };
}
const px = (k, x, y) => k.px("depois", x, y);
const era = (k, x, y) => k.px("antes", x, y);
const igualA = async (k, x, y, cor, folga = 8) => { const c = await px(k, x, y); k.certo(perto(c, cor, folga), `em ${x},${y} está ${c}, devia estar ${cor}`); };
const medida = (l, a) => async (k) => { const d = await k.doc(); k.certo(d.largura === l && d.altura === a, `ficou ${d.largura} × ${d.altura}, devia ficar ${l} × ${a}`); };
const quantas = (n) => async (k) => { const d = await k.doc(); k.certo(d.camadas.length === n, `ficaram ${d.camadas.length} camadas, deviam ficar ${n}`); };
const primeira = (tipo) => async (k) => { const c = (await k.doc()).camadas[0]; k.certo(c.tipo === tipo, `a camada ficou ${c.tipo}, devia ser ${tipo}`); };
const subiu = (i) => async (k) => { const d = await k.doc(); k.certo(d.camadas[i].id === d.activa, `a camada ficou no lugar ${d.camadas.findIndex((c) => c.id === d.activa)}`); };
const activa = async (k) => { const d = await k.doc(); const ir = (l) => l.flatMap((c) => [c, ...ir(c.filhos ?? [])]); return ir(d.camadas).find((c) => c.id === d.activa); };
const caixaDa = async (k, i) => (await k.doc()).camadas[i].limites;
const sel = (f) => async (k) => { const s = (await k.doc()).seleccao; k.certo(f(s), `a selecção ficou ${JSON.stringify(s)}`); };
const curva = async (k) => {
  const r = await k.js(() => { const r = [...document.querySelectorAll(".foto-accao svg")].map((x) => x.getBoundingClientRect()).find((r) => r.width > 100); return [r.left, r.top, r.width, r.height]; });
  await k.arrastarNoEcra([r[0] + r[2] / 2, r[1] + r[3] / 2], [r[0] + r[2] / 2, r[1] + r[3] / 4]);
};

const VER_AJUSTE = {
  invert: async (k) => { const a = await era(k, 120, 120); await igualA(k, 120, 120, [255 - a[0], 255 - a[1], 255 - a[2]], 3); },
  desaturate: async (k) => { const c = await px(k, 120, 120); k.certo(Math.max(...c.slice(0, 3)) - Math.min(...c.slice(0, 3)) < 3, `não ficou cinzento: ${c}`); },
  threshold: async (k) => { for (const p of [[120, 120], [20, 20], [290, 300]]) { const c = await px(k, ...p); k.certo(c.slice(0, 3).every((x) => x < 3 || x > 252), `não é preto nem branco: ${c}`); } },
  blackWhite: async (k) => { const c = await px(k, 290, 300); k.certo(Math.max(...c.slice(0, 3)) - Math.min(...c.slice(0, 3)) < 3, `não ficou cinzento: ${c}`); },
  curves: async (k) => { k.certo(luz(await px(k, 290, 300)) > luz(await era(k, 290, 300)) + 15, "puxar a curva para cima não clareou"); },
  replaceColor: async (k) => { k.certo(!perto(await px(k, 120, 120), await era(k, 120, 120), 20) && perto(await px(k, 290, 300), await era(k, 290, 300), 6), "devia mudar o rosa e deixar o azul"); },
};
const VALORES_AJUSTE = {
  curves: curva, replaceColor: async (k) => { await k.clicar(120, 120); await regular(k, { hue: 120 }); },
  brightnessContrast: { brightness: 60 }, hueSaturation: "auto", threshold: {}, posterize: {}, hdrToning: {}, photoFilter: {}, colorLookup: {}, gradientMap: {}, blackWhite: {},
};
const SEM_JANELA = ["invert", "equalize", "desaturate"];
const FILTROS_SEM_JANELA = ["blur.average", "blur.blur", "blur.blurMore", "noise.despeckle", "pixelate.facet", "pixelate.fragment", "render.clouds", "render.differenceClouds", "sharpen.sharpen", "sharpen.sharpenEdges", "sharpen.sharpenMore", "stylize.findEdges", "stylize.solarize"];

const TABELA = {
  // ── Editar ──
  "edit.cut": { prep: ["seleccao"], ver: async (k) => { k.certo((await px(k, 100, 100))[3] < 5, "não ficou o buraco"); await igualA(k, 400, 400, await era(k, 400, 400), 2); } },
  "edit.copy": { prep: ["seleccao"], depois: (k) => menu(k, "edit.paste"), so: "estado", ver: quantas(2) },
  "edit.copyMerged": { prep: ["forma", "seleccao"], depois: (k) => menu(k, "edit.paste"), so: "estado", ver: quantas(3) },
  "edit.paste": { prep: ["seleccao", "copiar", "tirarSeleccao"], so: "estado", ver: async (k) => { const c = await caixaDa(k, 0); k.certo(Math.abs(c[2] - 200) <= 1 && Math.abs(c[3] - 160) <= 1, `colou ${c}`); } },
  "edit.pasteSpecial.pasteInPlace": { prep: ["seleccao", "copiar", "tirarSeleccao"], so: "estado", ver: async (k) => { const c = await caixaDa(k, 0); k.certo(Math.abs(c[0] - 40) <= 1 && Math.abs(c[1] - 40) <= 1, `colou em ${c}`); } },
  "edit.pasteSpecial.pasteInto": { prep: ["seleccao", "copiar"], so: "estado", ver: async (k) => { const c = (await k.doc()).camadas[0]; k.certo(c.mascara !== null, "não ficou presa à selecção"); } },
  "edit.fill": { prep: ["seleccao"], janela: true, valores: { color: "#00A060" }, ver: async (k) => { await igualA(k, 100, 100, [0, 160, 96], 3); await igualA(k, 400, 400, await era(k, 400, 400), 2); } },
  "edit.stroke": { prep: ["seleccao"], janela: true, valores: { width: 10, color: "#00A060" }, ver: async (k) => { await igualA(k, 40, 130, [0, 160, 96], 6); await igualA(k, 100, 50, await era(k, 100, 50), 3); } },
  "edit.contentAwareFill": { prep: ["seleccao"], ver: async (k) => { k.certo(!perto(await px(k, 120, 120), await era(k, 120, 120), 30), "o quadrado ficou lá"); } },
  transformar: { prep: ["forma", "mover"], depois: async (k) => { k.certo((await k.mesa()).transformar, "não começou"); await k.arrastar([[260, 110], [300, 150]]); await k.tecla("Enter"); await k.sossego(); }, ver: async (k) => { const c = await caixaDa(k, 0); k.certo(Math.abs(c[0] - 240) <= 2 && Math.abs(c[1] - 100) <= 2, `ficou em ${c}`); } },
  deformar: { prep: ["imagem"], depois: async (k) => { k.certo(await k.ha("[data-malha]"), "não há malha"); await k.carregarEm('[data-malha="0"]'); const p = await k.js(() => { const r = document.querySelector('[data-malha="0"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }); await k.arrastarNoEcra(p, [p[0] + 50, p[1] + 60]); await k.tecla("Enter"); await k.sossego(); } },
  "edit.puppetWarp": { prep: ["imagem"], janela: true, valores: async (k) => { await k.clicar(225, 65); await k.clicar(335, 155); await k.arrastar([[280, 110], [310, 60]]); k.certo((await k.js(() => document.querySelectorAll("[data-pino]").length)) === 3, "os pinos não ficaram"); } },
  "edit.contentAwareScale": { prep: ["imagem"], janela: true, valores: { scaleX: 60 } },
  "edit.transform.again": { prep: ["forma", "transformada"], ver: async (k) => { const c = await caixaDa(k, 0); k.certo(Math.abs(c[0] - 280) <= 2, `ficou em ${c}`); } },
  "edit.transform.againCopy": { prep: ["forma", "transformada"], ver: quantas(3) },
  "edit.transform.rotate180": { ver: async (k) => igualA(k, 480, 330, await era(k, 120, 120)) },
  "edit.transform.rotate90Cw": { prep: ["forma"], ver: async (k) => { const c = await caixaDa(k, 0); k.certo(Math.abs(c[2] - 100) <= 1 && Math.abs(c[3] - 120) <= 1, `ficou ${c}`); } },
  "edit.transform.rotate90Ccw": { prep: ["forma"], ver: async (k) => { const c = await caixaDa(k, 0); k.certo(Math.abs(c[2] - 100) <= 1 && Math.abs(c[3] - 120) <= 1, `ficou ${c}`); } },
  "edit.transform.flipHorizontal": { ver: async (k) => igualA(k, 480, 120, await era(k, 120, 120)) },
  "edit.transform.flipVertical": { ver: async (k) => igualA(k, 120, 330, await era(k, 120, 120)) },
  // ── Imagem ──
  "image.autoTone": {}, "image.autoContrast": {}, "image.autoColor": {},
  "image.imageSize": { janela: true, valores: { width: 300 }, ver: medida(300, 225) },
  "image.canvasSize": { janela: true, valores: { width: 800 }, ver: medida(800, 450) },
  "image.trim": { prep: ["forma", "baixo"], janela: true, valores: { basedOn: "transparent" }, ver: medida(120, 100) },
  "image.revealAll": { prep: ["sair"], ver: async (k) => { k.certo((await k.doc()).largura > 610, "a imagem não cresceu"); } },
  "image.imageRotation.180": { ver: async (k) => igualA(k, 480, 330, await era(k, 120, 120)) },
  "image.imageRotation.90cw": { ver: medida(450, 600) }, "image.imageRotation.90ccw": { ver: medida(450, 600) },
  "image.rotation.arbitrary": { janela: true, valores: { angle: 10 }, ver: async (k) => { k.certo((await k.doc()).largura > 650, "a tela não cresceu com a volta"); } },
  "image.imageRotation.flipCanvasHorizontal": { ver: async (k) => igualA(k, 480, 120, await era(k, 120, 120)) }, "image.imageRotation.flipCanvasVertical": { ver: async (k) => igualA(k, 120, 330, await era(k, 120, 120)) },
  // ── Camada ──
  "layer.new.layer": { so: "estado", ver: quantas(2) }, "layer.new.group": { so: "estado", ver: primeira("grupo") },
  "layer.groupLayers": { prep: ["forma"], so: "estado", ver: primeira("grupo") }, recortar_na_de_baixo: { prep: ["forma", "forma2"], ver: async (k) => k.certo((await k.doc()).camadas[0].recortada, "não ficou recortada") }, "layer.ungroupLayers": { prep: ["grupo"], so: "estado", ver: async (k) => k.certo((await k.doc()).camadas.every((c) => c.tipo !== "grupo"), "o grupo ficou") },
  duplicar: { so: "estado", ver: quantas(2) }, "layer.new.layerViaCut": { prep: ["seleccao"], so: "estado", ver: quantas(2) },
  efeitos: { prep: ["forma"], janela: true, valores: async (k) => { for (const e of ["stroke", "dropShadow"]) { await k.carregarEm(`${NA_JANELA} [data-efeito="${e}"]`); await k.sossego(); } }, ver: async (k) => { const c = (await k.doc()).camadas[0]; k.certo(c.efeitos?.lista.length === 2, "não ficaram dois efeitos"); } },
  "layer.layerStyle.copyLayerStyle": { prep: ["forma3", "forma", "efeito"], depois: async (k) => { await camadas(k, 1); await menu(k, "layer.layerStyle.pasteLayerStyle"); }, so: "estado", ver: async (k) => { const c = (await k.doc()).camadas; k.certo(c[0].efeitos && c[1].efeitos, "o efeito não passou"); } },
  "layer.layerStyle.pasteLayerStyle": { prep: ["forma", "efeito", "copiarEfeito", "forma3"], so: "estado", ver: async (k) => { k.certo((await k.doc()).camadas[0].efeitos, "o efeito não passou"); } },
  "layer.layerStyle.clear": { prep: ["forma", "efeito"], ver: async (k) => { k.certo(!(await k.doc()).camadas[0].efeitos, "o efeito ficou"); } },
  "layer.layerStyle.createLayer": { prep: ["forma", "efeito"], so: "estado", ver: async (k) => { k.certo((await k.doc()).camadas.length > 2, "não ficou uma camada por efeito"); } },
  "layer.newFillLayer.solidColor": { ver: primeira("cor") }, "layer.newFillLayer.gradient": {}, "layer.newFillLayer.pattern": {},
  "layer.smartObjects.convertToSmartObject": { so: "estado", ver: primeira("objecto") }, "layer.smartObjects.newSmartObjectViaCopy": { prep: ["objecto"], so: "estado", ver: quantas(2) },
  "layer.smartObjects.convertToLayers": { prep: ["objecto"], so: "estado", ver: async (k) => { k.certo((await activa(k)).tipo !== "objecto", "continua objecto"); } }, "layer.smartObjects.rasterize": { prep: ["objecto"], so: "estado", ver: primeira("pixeis") },
  "layer.smartFilter.clearSmartFilters": { prep: ["objecto", "filtrado"], ver: async (k) => { k.certo(!(await k.doc()).camadas[0].filtros?.length, "o filtro ficou"); } },
  "layer.layerMask.revealAll": { so: "estado" }, "layer.layerMask.hideAll": { ver: async (k) => { k.certo((await px(k, 100, 100))[3] < 5, "ainda se vê"); } },
  "layer.layerMask.revealSelection": { prep: ["seleccao"], ver: async (k) => { await igualA(k, 100, 100, await era(k, 100, 100), 2); k.certo((await px(k, 400, 400))[3] < 5, "fora da selecção ainda se vê"); } },
  "layer.layerMask.apply": { prep: ["seleccao", "mascara"], so: "estado", ver: async (k) => { const c = (await k.doc()).camadas[0]; k.certo(c.mascara === null && c.limites[2] <= 201, `ficou ${c.limites}`); } }, "layer.layerMask.delete": { prep: ["seleccao", "mascara"], ver: async (k) => { k.certo((await k.doc()).camadas[0].mascara === null, "a máscara ficou"); } },
  "layer.vectorMask.revealAll": { so: "estado" }, "layer.vectorMask.currentPath": { prep: ["caminho"], ver: async (k) => { k.certo((await px(k, 400, 400))[3] < 5 && (await px(k, 280, 130))[3] > 250, "não ficou o que está dentro do caminho"); } },
  "layer.vectorMask.enabled": { prep: ["caminho", "vectorial"] }, "layer.vectorMask.delete": { prep: ["caminho", "vectorial"] },
  "layer.removeBackground": { ver: async (k) => { k.certo((await px(k, 20, 430))[3] < 60, `o fundo ficou: ${await px(k, 20, 430)}`); } },
  "layer.arrange.bringToFront": { prep: ["forma", "forma2", "baixo"], so: "estado", ver: subiu(0) }, "layer.arrange.bringForward": { prep: ["forma", "forma2", "baixo"], so: "estado", ver: subiu(0) }, "layer.arrange.sendBackward": { prep: ["forma", "forma2"], so: "estado", ver: subiu(1) }, "layer.arrange.sendToBack": { prep: ["forma", "forma2"] }, "layer.arrange.reverse": { prep: ["forma", "forma2", "duas"], so: "estado" },
  ...Object.fromEntries([["leftEdges", (a, b) => a[0] === b[0]], ["horizontalCenters", (a, b) => Math.abs(a[0] + a[2] / 2 - b[0] - b[2] / 2) <= 1], ["rightEdges", (a, b) => a[0] + a[2] === b[0] + b[2]], ["topEdges", (a, b) => a[1] === b[1]], ["verticalCenters", (a, b) => Math.abs(a[1] + a[3] / 2 - b[1] - b[3] / 2) <= 1], ["bottomEdges", (a, b) => a[1] + a[3] === b[1] + b[3]]].map(([n, f]) => [`layer.align.${n}`, { prep: ["forma", "forma2", "duas"], ver: async (k) => { const [a, b] = [await caixaDa(k, 0), await caixaDa(k, 1)]; k.certo(f(a, b), `ficaram em ${a} e ${b}`); } }])),
  ...Object.fromEntries(["horizontally", "vertically", "leftEdges", "horizontalCenters", "rightEdges", "topEdges", "verticalCenters", "bottomEdges"].map((n) => [`layer.distribute.${n}`, { prep: ["forma", "forma2", "forma3", "tres"], pouco: 0.1 }])),
  "layer.combineShapes.unite": { prep: ["forma", "forma2", "duas"], so: "estado", ver: quantas(2) },
  "layer.combineShapes.subtractFrontShape": { prep: ["forma", "forma2", "duas"], ver: async (k) => { await igualA(k, 380, 150, corDaAmostra(380, 150), 8); } },
  "layer.combineShapes.intersectShapeAreas": { prep: ["forma", "forma2", "duas"], ver: async (k) => { await igualA(k, 210, 70, corDaAmostra(210, 70), 8); } },
  "layer.combineShapes.excludeOverlappingShapes": { prep: ["forma", "forma2", "duas"], ver: async (k) => { await igualA(k, 290, 140, corDaAmostra(290, 140), 8); } },
  "layer.linkLayers": { prep: ["forma", "forma2", "duas"], so: "estado", ver: async (k) => { k.certo((await k.doc()).camadas[0].ligada !== undefined, "não ficaram ligadas"); } },
  "type.warpText": { prep: ["texto"], janela: true, valores: { bend: 60 } },
  "type.convertToShape": { prep: ["texto"], so: "estado", ver: primeira("forma") }, "type.createWorkPath": { prep: ["texto"], so: "estado", ver: async (k) => { k.certo((await k.doc()).caminhoDeTrabalho, "não ficou o caminho"); } },
  "type.convertToParagraphText": { prep: ["texto"], so: "estado", ver: async (k) => { k.certo((await k.doc()).camadas[0].texto.caixa !== "Point", "não ficou em caixa"); } }, "type.convertToPointText": { prep: ["caixa"], so: "estado", ver: async (k) => { k.certo((await k.doc()).camadas[0].texto.caixa === "Point", "ficou em caixa"); const { texto: escrito } = (await k.doc()).camadas[0].texto; k.certo(escrito.replace(/\s+/g, " ").trim() === "um texto que dobra dentro da caixa dele", `perdeu-se texto: ficou «${escrito}»`); } },
  "type.orientation.vertical": { prep: ["texto"], ver: async (k) => { const c = await caixaDa(k, 0); k.certo(c[3] > c[2], `não está ao alto: ${c}`); } }, "type.orientation.horizontal": { prep: ["texto", "vertical"], ver: async (k) => { const c = await caixaDa(k, 0); k.certo(c[2] > c[3], `não está ao comprido: ${c}`); } },
  "layer.rasterize.layer": { prep: ["texto"], so: "estado", ver: primeira("pixeis") },
  "layer.matting.defringe": { prep: ["recortada"], janela: true, valores: { width: 10 }, pouco: 0.02 }, "layer.matting.colorDecontaminate": { prep: ["comMascara"], janela: true, pouco: 0.02 }, "layer.matting.removeBlackMatte": { prep: ["recortada"], pouco: 0.02 }, "layer.matting.removeWhiteMatte": { prep: ["recortada"], pouco: 0.02 },
  "layer.mergeLayers": { prep: ["forma"], so: "estado", ver: quantas(1) }, "layer.mergeVisible": { prep: ["forma", "forma2"], so: "estado", ver: quantas(1) }, "layer.stampVisible": { prep: ["forma"], so: "estado", ver: quantas(3) }, "layer.flattenImage": { prep: ["forma"], so: "estado", ver: quantas(1) },
  "layer.new.layerFromBackground": { prep: ["achatar"], so: "estado", ver: async (k) => { k.certo(!(await k.doc()).camadas[0].fundo, "continua fundo"); } },
  // ── Seleccionar ──
  "select.all": { so: "estado", ver: sel((s) => s?.[2] === 600 && s[3] === 450) }, "select.deselect": { prep: ["seleccao"], so: "estado", ver: sel((s) => !s) }, "select.reselect": { prep: ["seleccao", "tirarSeleccao"], so: "estado", ver: sel((s) => s?.[0] === 40 && s[2] === 200) },
  "select.inverse": { prep: ["seleccao"], so: "estado", ver: sel((s) => s?.[2] === 600) }, "select.subject": { prep: ["assunto"], so: "estado", ver: sel((s) => s && Math.abs(s[0] - 200) <= 12 && Math.abs(s[1] - 100) <= 12 && Math.abs(s[2] - 200) <= 24 && Math.abs(s[3] - 200) <= 24) }, "select.sky": { prep: ["ceu"], so: "estado", ver: sel((s) => s && s[1] === 0 && s[3] < 400) },
  "select.colorRange": { janela: true, valores: (k) => k.clicar(120, 120), so: "estado", ver: sel((s) => s && Math.abs(s[0] - 60) <= 3 && Math.abs(s[1] - 60) <= 3) },
  "select.focusArea": { prep: ["nitido"], janela: true, so: "estado", ver: sel((s) => s && s[0] > 120 && s[1] > 40 && s[0] + s[2] < 480 && s[1] + s[3] < 380) },
  "select.refineEdge": { prep: ["seleccao"], janela: true, valores: { feather: 10 }, so: "estado" },
  "select.modify.border": { prep: ["seleccao"], janela: true, so: "estado" }, "select.modify.smooth": { prep: ["seleccao"], janela: true, valores: { radius: 20 }, so: "estado" },
  "select.modify.expand": { prep: ["seleccao"], janela: true, valores: { radius: 10 }, so: "estado", ver: sel((s) => s[2] === 220) }, "select.modify.contract": { prep: ["seleccao"], janela: true, valores: { radius: 10 }, so: "estado", ver: sel((s) => s[2] === 180) }, "select.modify.feather": { prep: ["seleccao"], janela: true, so: "estado", ver: sel((s) => s[2] > 200) },
  "select.grow": { prep: ["miudo"], janela: true, so: "estado", ver: sel((s) => s && Math.abs(s[0] - 60) <= 1 && Math.abs(s[2] - 120) <= 2) }, "select.similar": { prep: ["miudo"], janela: true, so: "estado", ver: sel((s) => s && s[2] >= 118) },
  transformar_seleccao: { prep: ["seleccao"], so: "estado", depois: async (k) => { await k.arrastar([[140, 130], [200, 160]]); await k.tecla("Enter"); await k.sossego(); }, ver: sel((s) => Math.abs(s[0] - 100) <= 2 && Math.abs(s[1] - 70) <= 2) },
  "select.editInQuickMaskMode": { prep: ["seleccao"], so: "estado" }, "select.toWorkPath": { prep: ["seleccao"], janela: true, so: "estado", ver: async (k) => { k.certo((await k.doc()).caminhoDeTrabalho, "não ficou o caminho"); } },
  "select.saveSelection": { prep: ["seleccao"], janela: true, so: "estado", valores: { name: "Verniz" }, ver: async (k) => { k.certo((await k.doc()).canais.alpha.some((c) => c.name === "Verniz"), "não ficou guardada"); } }, "select.loadSelection": { prep: ["seleccao", "guardada"], janela: true, so: "estado", ver: sel((s) => s?.[0] === 40 && s[2] === 200) },
  // ── Filtro ──
  inteligente: { so: "estado", ver: primeira("objecto") }, "filter.liquify": { janela: true, valores: async (k) => { await k.arrastar([[180, 120], [260, 120]], { passos: 8 }); await k.arrastar([[60, 120], [10, 120]], { passos: 8 }); } },
  // ── Ver ──
  aproximar: { vista: true, ver: maior(1.25) }, afastar: { vista: true, ver: maior(0.8) }, ajustar: { vista: true }, igual: { vista: true, ver: async (k) => { k.certo(Math.abs((await folha(k)) - 600) < 2, `ficou com ${await folha(k)}`); } },
  vista_direita: { prep: ["rodada"], vista: true, ver: async (k) => { k.certo((await k.mesa()).angulo === 0, "a vista ficou torta"); } },
  ...Object.fromEntries(["reguas", "guias", "grelha", "encaixe"].map((n) => [n, { vista: true, ver: async (k) => { k.certo((await k.mesa())[n] !== k.mesaAntes[n], "não mudou"); } }])),
  "view.newGuide": { prep: ["semGuias"], janela: true, so: "estado", valores: { position: 150 }, ver: async (k) => { k.certo((await k.doc()).guias.v.includes(150), `guias em ${(await k.doc()).guias.v}`); k.certo((await k.mesa()).guias, "a guia nova ficou escondida"); } }, "view.newGuideLayout": { prep: ["semGuias"], janela: true, so: "estado", valores: { columns: 3 }, ver: async (k) => { k.certo((await k.doc()).guias.v.length >= 2, `guias em ${(await k.doc()).guias.v}`); k.certo((await k.mesa()).guias, "a guia nova ficou escondida"); } }, "view.clearGuides": { prep: ["guia"], so: "estado", ver: async (k) => { k.certo(!(await k.doc()).guias.v.length, "ficaram guias"); } },
};
function folha(k) { return k.js(() => document.querySelector(".foto-folha").getBoundingClientRect().width); }
function maior(vezes) { return async (k) => { const z = (await folha(k)) / k.folhaAntes; k.certo(Math.abs(z / vezes - 1) < 0.03, `ficou ${z.toFixed(2)} vezes maior`); }; }

Object.assign(PREPARAR, {
  /** A camada de baixo fica vazia: só se vê o que foi posto por cima. */
  soAForma: async (k) => { await camadas(k, 1); await k.tecla("a", ["Control"]); await k.tecla("Delete"); await k.tecla("d", ["Control"]); },
  sair: async (k) => { await k.escolher("mover"); await k.arrastar([[300, 220], [360, 220]]); },
  /** Uma camada com a borda esbatida, com cores diferentes à volta e por dentro; o que está por baixo sai de vista. */
  recortada: async (k) => { await k.escolher("sel_elipse"); await k.opcao("esbater", 6); await k.arrastar([[30, 30], [210, 150]]); await menu(k, "layer.new.layerViaCut"); await k.js(() => [...document.querySelectorAll(".foto-camada")].at(-1).querySelector("button").setAttribute("data-alvo", "")); await k.carregarEm("[data-alvo]"); await k.sossego(); },
  comMascara: async (k) => { await k.escolher("sel_elipse"); await k.opcao("esbater", 6); await k.arrastar([[30, 30], [210, 150]]); await menu(k, "layer.layerMask.revealSelection"); await k.carregarEm(".foto-camada .foto-camada-nome"); await k.sossego(); },
  achatar: (k) => menu(k, "layer.flattenImage"),
  miudo: async (k) => { await k.escolher("sel_rect"); await k.arrastar([[90, 90], [130, 130]]); },
  /** Um céu azul por cima de um chão escuro. */
  /** Uma bola escura sobre um fundo liso. */
  assunto: async (k) => { await k.tecla("a", ["Control"]); await menu(k, "edit.fill"); await regular(k, { color: "#E6E1DC" }); await aplicar(k); await menu(k, "select.deselect"); await k.escolher("sel_elipse"); await k.opcao("esbater", 0); await k.arrastar([[200, 100], [400, 300]]); await menu(k, "edit.fill"); await regular(k, { color: "#8C1E3C" }); await aplicar(k); await menu(k, "select.deselect"); },
  /** O mesmo, com a bola cheia de grão e o fundo sem nenhum: só ela está focada. */
  nitido: async (k) => { await PREPARAR.assunto(k); await menu(k, "select.reselect"); await menu(k, "filter.noise.addNoise"); await aplicar(k); await menu(k, "select.deselect"); },
  ceu: async (k) => { await k.escolher("sel_rect"); await k.opcao("esbater", 0); await k.arrastar([[0, 0], [600, 260]]); await menu(k, "edit.fill"); await regular(k, { color: "#5AA0E6" }); await aplicar(k); await menu(k, "select.inverse"); await menu(k, "edit.fill"); await regular(k, { color: "#3C5A28" }); await aplicar(k); await menu(k, "select.deselect"); },
});
TABELA["image.trim"].prep = ["forma", "soAForma"];

for (const x of AJUSTES) TABELA[`image.adjustments.${x}`] = { janela: !SEM_JANELA.includes(x), valores: VALORES_AJUSTE[x] ?? "auto", ver: VER_AJUSTE[x] };
/** Junta zonas de cor parecida: numa imagem lisa não há o que juntar. */
PREPARAR.ruido = async (k) => { await menu(k, "filter.noise.addNoise"); await regular(k, { amount: 20 }); await aplicar(k); };
for (const x of FILTROS) TABELA[`filter.${x}`] = { prep: x === "pixelate.facet" ? ["ruido"] : [], janela: !FILTROS_SEM_JANELA.includes(x), valores: "auto" };
/** Uma camada nova nasce como no Photoshop: algumas ainda sem mudar nada. Vê-se que ficou, e regula-se no painel até mudar. */
const noPainel = async (k) => {
  await k.tirar("agora");
  if ((await k.dif("antes", "agora", 3)).n > 0.3) return;
  const barras = await k.js(() => [...document.querySelectorAll(".foto-painel .foto-barra")].map((b) => { const r = b.querySelector("[type=range]"); return [b.dataset.opcao, r.max === "1000" && r.step === "1" ? 30 : Number(r.min) + (r.max - r.min) * 0.8]; }).filter(([n]) => !["opacidade", "enchimento"].includes(n)));
  for (const [n, v] of barras) {
    await k.carregarEm(`.foto-painel [data-opcao="${n}"] .foto-numero-op`);
    await k.tecla("a", ["Control"]);
    await k.mao.escrever(String(Math.round(v)));
    await k.tecla("Enter");
    if (await mexeu(k)) return;
  }
  throw new Error("nada no painel mudou a imagem");
};
const curvaNoPainel = async (k) => {
  const r = await k.js(() => { const r = [...document.querySelectorAll(".foto-painel svg")].map((x) => x.getBoundingClientRect()).find((r) => r.width > 100); return [r.left, r.top, r.width, r.height]; });
  await k.arrastarNoEcra([r[0] + r[2] / 2, r[1] + r[3] / 2], [r[0] + r[2] / 2, r[1] + r[3] / 4]);
};
for (const x of CAMADAS_DE_AJUSTE) TABELA[`layer.newAdjustmentLayer.${x}`] = { depois: x === "curves" ? curvaNoPainel : noPainel, ver: async (k) => { await quantas(2)(k); await primeira("ajuste")(k); } };
for (const x of CAMADAS_DE_FILTRO) TABELA[`layer.newFilterLayer.${x}`] = { depois: noPainel, ver: async (k) => { await quantas(2)(k); await primeira("filtro")(k); } };

export const DOS_MENUS = Object.fromEntries(Object.entries(TABELA).map(([id, c]) => [`menu:${id}`, caso(id, c)]));
DOS_MENUS["menu:todos"] = {
  doMenu: true, soVista: true,
  gesto: async (k) => {
    k.ids = [];
    for (const m of await k.js(() => [...document.querySelectorAll("[data-menu]")].map((x) => x.dataset.menu))) {
      await k.carregarEm(`[data-menu="${m}"]`);
      const ler = async () => k.ids.push(...(await k.js(() => [...document.querySelectorAll("[data-accao]")].map((x) => x.dataset.accao))));
      await ler();
      for (const s of await k.js(() => [...document.querySelectorAll("[data-sub]")].map((x) => x.dataset.sub))) { await k.carregarEm(`[data-sub="${s}"]`); await ler(); }
      await k.carregarEm(`[data-menu="${m}"]`);
      if (await k.ha(".foto-fora-menus")) await k.tecla("Escape");
    }
  },
  confere: async (k) => {
    const ha = new Set(k.ids);
    const sem = [...ha].filter((x) => !TABELA[x]);
    const amais = Object.keys(TABELA).filter((x) => !ha.has(x));
    k.certo(!sem.length && !amais.length, `sem ensaio: ${sem.join(", ") || "nenhum"}; ensaiados sem estarem no menu: ${amais.join(", ") || "nenhum"}`);
  },
};
