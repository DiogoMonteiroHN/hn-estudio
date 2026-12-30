// Os menus e o que cada entrada manda ao motor. Uma entrada com `campos` abre a janela dos valores (Janelas.tsx); as
// outras fazem-se logo.
import type { Chave } from "../../lingua/textos";
import type { Campo } from "../vetor/comandos";
import type { Estado, Vista } from "./tipos";
import { emPt } from "./vista.ts";

export type { Campo } from "../vetor/comandos";
/** O documento e onde se está: a página à frente (a contar do zero; `null` a trabalhar numa mestra) e a folha dela. */
export interface Contexto { estado: Estado; pagina: number | null; folha: number }
/** O que tem de haver para a entrada servir. */
export type Preciso = "objecto" | "dois" | "texto" | "cursor" | "tabela" | "pagina" | "imagem" | "ligadas";
export interface Entrada {
  nome: Chave;
  id: string;
  p?: Record<string, unknown>;
  tecla?: string;
  tambem?: string;
  preciso?: Preciso;
  campos?: (c: Contexto) => Campo[];
  /** Passa o que se escreveu ao que o motor quer. */
  monta?: (v: Record<string, any>, c: Contexto) => Record<string, unknown>;
}
export type NoDoMenu = Entrada | { nome: Chave; dentro: NoDoMenu[] } | null;

/** Como o motor chama a uma folha da mesa: a número tal do documento, ou a de uma mestra. */
export const folhaDoMotor = (e: Estado, i: number) => (e.aEditarMestras ? { kind: "parent", index: i } : i);

export function pode(preciso: Preciso | undefined, { estado: e, pagina }: Contexto, aEscrever: boolean): boolean {
  switch (preciso) {
    case "objecto": return e.quantos > 0;
    case "dois": return e.quantos > 1;
    case "texto": return !!e.texto;
    case "cursor": return !!e.texto && aEscrever;
    case "tabela": return !!e.texto?.tabela || e.celulas;
    case "imagem": return e.objecto?.tipo === "imagem";
    case "ligadas": return (e.objecto?.ligadas ?? 1) > 1;
    case "pagina": return pagina !== null;
    default: return true;
  }
}

const c = (nome: string, id: string, tecla?: string, mais: Partial<Entrada> = {}): Entrada => ({ nome: nome as Chave, id, tecla, ...mais });
const sub = (nome: string, dentro: NoDoMenu[]): NoDoMenu => ({ nome: nome as Chave, dentro });
const mm = (id: string, nome: string, pt: number, min?: number, max?: number): Campo => ({ id, nome: nome as Chave, tipo: "mm", valor: pt, min, max });
const num = (id: string, nome: string, valor: number, min?: number, max?: number, tipo: "numero" | "pct" | "graus" = "numero"): Campo => ({ id, nome: nome as Chave, tipo, valor, min, max });
const sim = (id: string, nome: string, valor = false): Campo => ({ id, nome: nome as Chave, tipo: "sim_nao", valor });
const escrito = (id: string, nome: string, valor = ""): Campo => ({ id, nome: nome as Chave, tipo: "texto", valor });
const escolha = (id: string, nome: string, valor: string, de: [string, string | { diz: string }][]): Campo => ({ id, nome: nome as Chave, tipo: "escolha", valor, de: de.map(([v, n]) => ({ valor: v, nome: n as Chave | { diz: string } })) });

/** As páginas pelo número que têm na capa e no pé. */
export const nomesDasPaginas = (e: Estado) => e.folhas.flatMap((f) => f.paginas).filter((p) => p.indice !== null).map((p) => ({ indice: p.indice!, nome: p.nome }));
/** «A-Parent» do motor passa a «A» com o nome que lhe deram. */
export const nomeDaMestra = (label: string) => label.replace(/-Parent$/, "");
const mestras = (e: Estado): [string, string | { diz: string }][] => [["", "vt.x.nenhuma"], ...e.mestras.map((m): [string, { diz: string }] => [m.label, { diz: nomeDaMestra(m.label) }])];
const paginas = (e: Estado): [string, { diz: string }][] => nomesDasPaginas(e).map((p) => [String(p.indice), { diz: p.nome }]);
const de_a = (c: Contexto) => [escolha("de", "pg.x.de", String(c.pagina ?? 0), paginas(c.estado)), escolha("a", "pg.x.a", String(c.pagina ?? 0), paginas(c.estado))];
/** De uma página a outra, por qualquer ordem. */
export function intervalo(de: unknown, a: unknown): number[] {
  const [x, y] = [Number(de), Number(a)].sort((m, n) => m - n);
  return Array.from({ length: y - x + 1 }, (_, i) => x + i);
}
export const aPagina = (x: Contexto) => x.estado.folhas.flatMap((f) => f.paginas).find((p) => p.indice === x.pagina) ?? x.estado.folhas[0].paginas[0];

export const MARGENS = c("pg.margens", "layout.marginsAndColumns", undefined, {
  campos: (x) => {
    const p = aPagina(x);
    return [
      ...(x.pagina === null ? [] : [escolha("onde", "pg.x.onde", "esta", [["esta", "pg.x.esta_pagina"], ["todas", "pg.x.todas"]])]),
      mm("top", "pg.x.cima", p.margens.top, 0), mm("bottom", "pg.x.baixo", p.margens.bottom, 0), mm("inside", x.estado.medida.facingPages ? "pg.x.dentro" : "vt.v.left", p.margens.inside, 0), mm("outside", x.estado.medida.facingPages ? "pg.x.fora" : "vt.v.right", p.margens.outside, 0),
      num("columns", "vt.x.colunas", p.colunas, 1, 40), mm("gutter", "pg.x.intervalo", p.intervalo, 0), sim("adjustLayout", "pg.x.ajustar"),
    ];
  },
  monta: ({ onde, top, bottom, inside, outside, columns, gutter, adjustLayout }, x) => ({
    margins: { top, bottom, inside, outside }, columns: Math.round(columns), gutter, adjustLayout,
    // A trabalhar numa mestra, as margens são as dela.
    ...(x.pagina === null ? { parent: x.estado.mestras[x.folha]?.label } : onde === "esta" ? { pages: [x.pagina] } : {}),
  }),
});
/** Um campo só enquanto a sangria é igual a toda a volta; um ficheiro do InDesign pode tê-la diferente em cada lado. */
const sangrias = ({ sangria: [cima, baixo, dentro, fora] }: Estado) =>
  [baixo, dentro, fora].every((x) => Math.abs(x - cima) < 0.01)
    ? [mm("bleed", "vt.g.sangria", cima, 0, 200)]
    : [mm("top", "pg.x.sangria_cima", cima, 0, 200), mm("bottom", "pg.x.sangria_baixo", baixo, 0, 200), mm("inside", "pg.x.sangria_dentro", dentro, 0, 200), mm("outside", "pg.x.sangria_fora", fora, 0, 200)];
export const DOCUMENTO = c("pg.documento", "layout.documentSetup", "Ctrl+Alt+P", {
  monta: ({ bleed, top, bottom, inside, outside, ...v }) => ({ ...v, bleed: bleed ?? [top, bottom, inside, outside] }),
  campos: ({ estado: e }) => [mm("width", "vt.x.largura", e.medida.pageWidth, 12), mm("height", "vt.x.altura", e.medida.pageHeight, 12), ...sangrias(e), sim("facingPages", "pg.x.frente", e.medida.facingPages), sim("adjustLayout", "pg.x.ajustar")],
});
export const INSERIR = c("pg.inserir", "layout.pages.insert", "Ctrl+Shift+P", {
  preciso: "pagina",
  campos: (x) => [num("count", "pg.x.quantas", 1, 1, 500), escolha("after", "pg.x.depois_de", String(x.pagina ?? 0), paginas(x.estado)), escolha("parent", "pg.x.mestra", x.estado.mestras[0]?.label ?? "", mestras(x.estado))],
  monta: (v) => ({ count: Math.round(v.count), after: Number(v.after), parent: v.parent || null }),
});
export const APAGAR_PAGINAS = c("pg.apagar", "layout.pages.delete", undefined, { preciso: "pagina", campos: de_a, monta: (v) => ({ pages: intervalo(v.de, v.a) }) });
const quebra = (nome: string, sinal: string, tecla?: string) => c(nome, "text.insert", tecla, { preciso: "cursor", p: { text: sinal, raw: true } });
const caixa = (k: string) => c(`vt.caixa.${k}`, "type.changeCase", undefined, { preciso: "texto", p: { case: k } });
const encaixe = (k: string, tecla?: string) => c(`pg.e.${k}`, "object.fit", tecla, { preciso: "imagem", p: { mode: k } });
export const ENCAIXES = ["fillProportionally", "fitProportionally", "fitContentToFrame", "centerContent", "fitFrameToContent"] as const;
const ordem = (nome: string, to: string, tecla: string, tambem: string) => c(`vt.object.arrange.${nome}`, "object.arrange", tecla, { preciso: "objecto", p: { to }, tambem });
const obj = (nome: string, id: string, tecla?: string, mais: Partial<Entrada> = {}) => c(nome, id, tecla, { preciso: "objecto", ...mais });
const tab = (nome: string, id: string, p?: Record<string, unknown>) => c(nome, id, undefined, { preciso: "tabela", p });

export const TABELA = c("pg.t.nova", "table.insert", "Ctrl+Alt+Shift+T", { preciso: "cursor", campos: () => [num("rows", "vt.x.linhas", 4, 1, 500), num("cols", "vt.x.colunas", 3, 1, 200), num("headerRows", "pg.t.cabecalho", 1, 0, 20)] });
/** O que o Editor faz ele próprio, por não ser um comando do motor. */
export const PROCURAR = c("pg.procurar", "#procurar", "Ctrl+F");
export const MESTRAS = c("pg.editar_mestras", "#mestras");

export const MENUS: { nome: Chave; dentro: NoDoMenu[] }[] = [
  { nome: "vt.menu.editar", dentro: [
    c("vt.edit.undo", "edit.undo", "Ctrl+Z"), c("vt.edit.redo", "edit.redo", "Ctrl+Shift+Z", { tambem: "Ctrl+Y" }), null,
    c("vt.edit.cut", "edit.cut", "Ctrl+X"), c("vt.edit.copy", "edit.copy", "Ctrl+C"), c("vt.edit.paste", "edit.paste", "Ctrl+V"), c("pg.colar_simples", "edit.pasteWithoutFormatting", "Ctrl+Shift+V", { preciso: "cursor" }), c("vt.edit.pasteInPlace", "edit.pasteInPlace", "Ctrl+Alt+Shift+V", { monta: (_, x) => ({ spread: folhaDoMotor(x.estado, x.folha) }) }), obj("pg.colar_dentro", "edit.pasteInto", "Ctrl+Alt+V"), null,
    obj("vt.edit.duplicate", "edit.duplicate", "Ctrl+Alt+Shift+D"),
    obj("pg.repetir", "edit.stepAndRepeat", "Ctrl+Alt+U", { campos: () => [num("count", "pg.x.vezes", 1, 1, 500), mm("dx", "vt.x.horizontal", emPt(5)), mm("dy", "vt.x.vertical", emPt(5))], monta: (v) => ({ ...v, count: Math.round(v.count) }) }),
    c("vt.edit.clear", "edit.clear"), null,
    c("pg.tudo", "edit.selectAll", "Ctrl+A", { monta: (_, x) => ({ folha: x.folha }) }), c("pg.nada", "edit.deselectAll", "Ctrl+Shift+A"), null, PROCURAR,
  ] },
  { nome: "pg.menu.paginas", dentro: [
    INSERIR, APAGAR_PAGINAS, c("pg.duplicar_folha", "layout.pages.duplicateSpread", undefined, { preciso: "pagina", monta: (_, x) => ({ spread: x.folha }) }),
    c("pg.mover", "layout.pages.move", undefined, { preciso: "pagina", campos: (x) => [...de_a(x), escolha("para", "pg.x.para", "fim", [["inicio", "pg.x.ao_inicio"], ...paginas(x.estado).map(([v, n]): [string, { diz: string }] => [v, { diz: `→ ${n.diz}` }]), ["fim", "pg.x.ao_fim"]])], monta: (v, x) => ({ pages: intervalo(v.de, v.a), ...(v.para === "inicio" ? { before: 0 } : { after: v.para === "fim" ? x.estado.paginas - 1 : Number(v.para) }) }) }), null,
    MESTRAS,
    c("pg.nova_mestra", "layout.parents.new", undefined, { campos: (x) => [escrito("name", "vt.x.nome", "Parent"), escolha("basedOn", "pg.x.baseada", "", mestras(x.estado))], monta: (v, x) => ({ name: v.name || "Parent", basedOn: v.basedOn || null, pages: x.estado.medida.facingPages ? 2 : 1 }) }),
    c("pg.aplicar_mestra", "layout.pages.applyParent", undefined, { preciso: "pagina", campos: (x) => [escolha("parent", "pg.x.mestra", x.estado.mestras[0]?.label ?? "", mestras(x.estado)), ...de_a(x)], monta: (v) => ({ pages: intervalo(v.de, v.a), parent: v.parent || null }) }),
    c("pg.soltar_mestra", "layout.overrideParentItems", undefined, { preciso: "pagina", monta: (_, x) => ({ page: x.pagina }) }), c("pg.repor_mestra", "layout.removeOverrides", undefined, { preciso: "pagina", monta: (_, x) => ({ page: x.pagina }) }), null,
    c("pg.numeracao", "layout.section", undefined, {
      preciso: "pagina",
      campos: () => [num("startNumber", "pg.x.comecar_em", 1, 1, 99999), escolha("style", "vt.x.estilo", "arabic", [["arabic", { diz: "1, 2, 3" }], ["arabicLeadingZero", { diz: "01, 02, 03" }], ["lowerRoman", { diz: "i, ii, iii" }], ["upperRoman", { diz: "I, II, III" }], ["lowerLetters", { diz: "a, b, c" }], ["upperLetters", { diz: "A, B, C" }]]), escrito("prefix", "pg.x.prefixo")],
      monta: (v, x) => ({ page: x.pagina! + 1, startNumber: Math.round(v.startNumber), style: v.style, ...(v.prefix && { prefix: v.prefix, includePrefix: true }) }),
    }),
    c("pg.indice", "toc.generate", undefined, {
      preciso: "pagina",
      campos: (x) => { const e = x.estado.estilos.paragraph.filter((n) => !n.startsWith("[")); return [escrito("title", "pg.x.titulo_indice", ""), escolha("style", "pg.x.estilo_titulos", e[0] ?? "", e.map((n) => [n, { diz: n }]))]; },
      monta: (v, x) => ({ title: v.title, styles: v.style ? [v.style] : [], page: x.pagina! + 1 }),
    }), null,
    MARGENS, DOCUMENTO,
    c("pg.criar_guias", "layout.createGuides", undefined, { campos: () => [num("rows", "vt.x.linhas", 3, 0, 100), num("columns", "vt.x.colunas", 3, 0, 100), mm("rowGutter", "pg.x.intervalo", emPt(4), 0), escolha("fitTo", "pg.x.contar_de", "margins", [["margins", "pg.x.margens"], ["page", "pg.x.pagina"]]), sim("removeExisting", "pg.x.tirar_guias")], monta: (v, x) => ({ ...v, rows: Math.round(v.rows), columns: Math.round(v.columns), columnGutter: v.rowGutter, spread: folhaDoMotor(x.estado, x.folha) }) }),
  ] },
  { nome: "vt.menu.objecto", dentro: [
    sub("vt.sub.transformar", [
      obj("vt.object.transformAgain", "transform.again", "Ctrl+Alt+4"), null,
      obj("vt.object.move", "transform.move", "Ctrl+Shift+M", { campos: () => [mm("dx", "vt.x.horizontal", 0), mm("dy", "vt.x.vertical", 0), sim("copy", "vt.x.copiar")] }),
      obj("vt.object.rotate", "transform.rotate", undefined, { campos: () => [num("angle", "vt.x.angulo", 90, -360, 360, "graus")] }),
      obj("vt.object.scale", "transform.scale", undefined, { campos: () => [num("sx", "vt.x.largura", 100, 1, 10000, "pct"), num("sy", "vt.x.altura", 100, 1, 10000, "pct")], monta: (v) => ({ sx: v.sx / 100, sy: v.sy / 100 }) }),
      obj("vt.object.shear", "transform.shear", undefined, { campos: () => [num("angle", "vt.x.angulo", 10, -85, 85, "graus")] }), null,
      obj("pg.virar_h", "transform.flip", undefined, { p: { axis: "horizontal" } }), obj("pg.virar_v", "transform.flip", undefined, { p: { axis: "vertical" } }), obj("pg.limpar_transf", "transform.clear"),
    ]),
    sub("vt.sub.dispor", [ordem("bringToFront", "front", "Ctrl+Shift+PageUp", "Ctrl+Shift+]"), ordem("bringForward", "forward", "Ctrl+PageUp", "Ctrl+]"), ordem("sendBackward", "backward", "Ctrl+PageDown", "Ctrl+["), ordem("sendToBack", "back", "Ctrl+Shift+PageDown", "Ctrl+Shift+[")]),
    sub("vt.menu.seleccionar", [obj("vt.select.nextAbove", "select.nextAbove", "Ctrl+Alt+PageUp"), obj("vt.select.nextBelow", "select.nextBelow", "Ctrl+Alt+PageDown"), obj("pg.dentro_do_grupo", "select.content"), c("pg.o_grupo", "select.container")]), null,
    c("vt.object.group", "object.group", "Ctrl+G", { preciso: "dois" }), obj("vt.object.ungroup", "object.ungroup", "Ctrl+Shift+G"),
    obj("vt.sub.trancar", "object.lock", "Ctrl+L"), c("vt.object.unlockAll", "object.unlockAll", "Ctrl+Alt+L"), obj("vt.sub.esconder", "object.hide", "Ctrl+3"), c("vt.object.showAll", "object.showAll", "Ctrl+Alt+3"), null,
    sub("pg.menu.encaixar", [encaixe("fillProportionally", "Ctrl+Alt+Shift+C"), encaixe("fitProportionally", "Ctrl+Alt+Shift+E"), encaixe("fitContentToFrame"), encaixe("centerContent", "Ctrl+Shift+E"), encaixe("fitFrameToContent", "Ctrl+Alt+C")]),
    sub("pg.menu.conteudo", ["graphic", "text", "unassigned"].map((type) => obj(`pg.c.${type}`, "object.content", undefined, { p: { type } }))),
  ] },
  { nome: "vt.menu.texto", dentro: [
    c("pg.negrito", "type.bold", "Ctrl+Shift+B", { preciso: "texto" }), c("pg.italico", "type.italic", "Ctrl+Shift+I", { preciso: "texto" }), c("vt.x.sublinhado", "type.underline", "Ctrl+Shift+U", { preciso: "texto" }),
    sub("vt.sub.caixa", [caixa("upper"), caixa("lower"), caixa("title"), caixa("sentence")]), null,
    c("pg.marcas", "list.bullets", undefined, { preciso: "texto" }), c("pg.numeros", "list.numbers", undefined, { preciso: "texto" }), null,
    sub("pg.menu.inserir", [
      quebra("pg.numero_pagina", "\u{e000}", "Ctrl+Alt+Shift+N"), c("pg.nota", "footnote.insert", undefined, { preciso: "cursor" }), null,
      quebra("pg.quebra_coluna", "\u{e002}"), quebra("pg.quebra_caixa", "\u{e003}"), quebra("pg.quebra_pagina", "\u{e004}"),
    ]),
    c("pg.desligar", "text.unthread", undefined, { preciso: "ligadas", monta: (_, x) => ({ side: x.estado.objecto?.ultima ? "before" : "after" }) }), obj("pg.enchimento", "type.fillWithPlaceholder"), obj("vt.type.createOutlines", "type.createOutlines", "Ctrl+Shift+O"),
  ] },
  { nome: "pg.menu.tabela", dentro: [
    TABELA, c("pg.t.do_texto", "table.convertFromText", undefined, { preciso: "cursor", campos: () => [escolha("columnSeparator", "pg.t.separador", "tab", [["tab", "pg.t.tab"], ["comma", "pg.t.virgula"], [";", "pg.t.ponto_virgula"]])] }), null,
    sub("pg.menu.inserir", [tab("pg.t.linha_acima", "table.insertRowAbove"), tab("pg.t.linha_abaixo", "table.insertRowBelow"), tab("pg.t.coluna_esq", "table.insertColumnLeft"), tab("pg.t.coluna_dir", "table.insertColumnRight")]),
    sub("vt.x.apagar", [tab("pg.t.linha", "table.deleteRow"), tab("pg.t.coluna", "table.deleteColumn"), tab("pg.t.tabela", "table.delete")]),
    sub("vt.menu.seleccionar", ["cell", "row", "column", "table"].map((what) => tab(`pg.t.${{ cell: "celula", row: "linha", column: "coluna", table: "tabela" }[what]}`, "table.select", { what }))), null,
    tab("pg.t.juntar", "table.merge"), tab("pg.t.separar", "table.unmerge"),
  ] },
];

export type Interruptor = { [K in keyof Vista]: Vista[K] extends boolean ? K : never }[keyof Vista];
export const INTERRUPTORES: { nome: Chave; id: Interruptor; tecla?: string }[] = [
  { nome: "pg.v.molduras", id: "molduras", tecla: "Ctrl+H" }, { nome: "pg.v.ligacoes", id: "ligacoes", tecla: "Ctrl+Alt+Y" }, { nome: "pg.v.ocultos", id: "ocultos", tecla: "Ctrl+Alt+I" },
  { nome: "vt.ver.guias", id: "guias", tecla: "Ctrl+;" }, { nome: "vt.view.guides.lock", id: "guiasTrancadas", tecla: "Ctrl+Alt+;" }, { nome: "pg.v.na_guia", id: "encaixarNasGuias", tecla: "Ctrl+Shift+;" }, { nome: "vt.ver.inteligentes", id: "guiasInteligentes", tecla: "Ctrl+U" },
  { nome: "pg.v.linhas_base", id: "linhasDeBase", tecla: "Ctrl+Alt+'" }, { nome: "vt.ver.grelha", id: "grelha", tecla: "Ctrl+'" }, { nome: "vt.ver.na_grelha", id: "encaixarNaGrelha", tecla: "Ctrl+Shift+'" },
];

const entradas = (v: NoDoMenu[]): Entrada[] => v.flatMap((n) => (!n ? [] : "dentro" in n ? entradas(n.dentro) : [n]));
export const TODAS = MENUS.flatMap((m) => entradas(m.dentro));
export const teclasDe = (e: Entrada) => [e.tecla, e.tambem].filter((x): x is string => !!x);
