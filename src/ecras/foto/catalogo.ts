// O catálogo das ferramentas: que ferramentas há, em que grupo da barra, com que tecla, que gesto fazem na imagem e o que
// cada uma tem para regular. A barra, as opções, os atalhos e os testes lêem todos daqui.
import type { Chave } from "../../lingua/textos";

export type Valor = number | boolean | string | null;
export type Opcao = { k: string; nome: Chave; mais?: boolean; quando?: (v: Record<string, Valor>) => boolean } & (
  | { t: "barra"; min: number; max: number; passo?: number; un?: string; base: number }
  | { t: "sim"; base: boolean }
  | { t: "lista"; base: string; itens: [string, Chave | null][]; segmentos?: boolean }
  /** Escolhe-se de uma biblioteca do motor; `null` é nenhum. */
  | { t: "biblioteca"; que: "pinceis" | "padroes" | "degrades" | "formas"; base: string | null }
);

/**
 * traco: arrasta-se, e o rasto é o que conta. area: um rectângulo. linha: de um ponto a outro. laco: um contorno à mão.
 * poligonal: ponto a ponto, fecha com duplo clique, Enter ou no primeiro. clique: um ponto só. remendo: um laço e, depois,
 * arrastar a selecção. Os outros são só de uma ferramenta.
 */
export type Gesto = "mover" | "traco" | "area" | "linha" | "laco" | "poligonal" | "clique" | "clique_ou_area" | "remendo" | "recorte" | "perspectiva" | "caneta" | "caneta_livre" | "nos" | "mao" | "rodar_vista" | "zoom" | "regua";

export interface Definicao {
  grupo: string;
  nome: Chave;
  /** O atalho do grupo; com Shift passa à seguinte do mesmo grupo. */
  tecla?: string;
  gesto: Gesto;
  opcoes: Opcao[];
  /** Usa a cor da frente. */
  cor?: boolean;
  /** Só mexe em píxeis que já lá estão: não serve numa camada de texto, forma ou imagem colocada. */
  sobrePixeis?: boolean;
  /** Vê-se o resultado enquanto se arrasta; sem isto vê-se só por onde se passou. */
  aoVivo?: boolean;
  /** Faz uma selecção: Shift junta, Alt tira, os dois juntos cruzam. */
  selecciona?: boolean;
  dica?: Chave;
}

const barra = (k: string, nome: Chave, min: number, max: number, base: number, un = "", m: { mais?: boolean; passo?: number; quando?: Opcao["quando"] } = {}): Opcao => ({ t: "barra", k, nome, min, max, base, un, ...m });
const sim = (k: string, nome: Chave, base: boolean, mais = false): Opcao => ({ t: "sim", k, nome, base, mais });
const lista = (k: string, nome: Chave, base: string, itens: [string, Chave | null][], m: { mais?: boolean; segmentos?: boolean; quando?: Opcao["quando"] } = {}): Opcao => ({ t: "lista", k, nome, base, itens, ...m });

/** Os modos de mistura à escolha, com o nome que o motor lhes dá. */
export const MISTURAS: { id: string; nome: Chave }[] = [
  { id: "Normal", nome: "f.mis.normal" }, { id: "Dissolve", nome: "f.mis.dissolver" },
  { id: "Darken", nome: "f.mis.escurecer" }, { id: "Multiply", nome: "f.mis.multiplicar" }, { id: "Color Burn", nome: "f.mis.queimar" }, { id: "Linear Burn", nome: "f.mis.queimar_linear" }, { id: "Darker Color", nome: "f.mis.cor_escura" },
  { id: "Lighten", nome: "f.mis.clarear" }, { id: "Screen", nome: "f.mis.ecra" }, { id: "Color Dodge", nome: "f.mis.subexpor" }, { id: "Linear Dodge (Add)", nome: "f.mis.subexpor_linear" }, { id: "Lighter Color", nome: "f.mis.cor_clara" },
  { id: "Overlay", nome: "f.mis.sobrepor" }, { id: "Soft Light", nome: "f.mis.luz_suave" }, { id: "Hard Light", nome: "f.mis.luz_directa" }, { id: "Vivid Light", nome: "f.mis.luz_viva" }, { id: "Linear Light", nome: "f.mis.luz_linear" }, { id: "Pin Light", nome: "f.mis.luz_pontual" }, { id: "Hard Mix", nome: "f.mis.mistura_total" },
  { id: "Difference", nome: "f.mis.diferenca" }, { id: "Exclusion", nome: "f.mis.exclusao" }, { id: "Subtract", nome: "f.mis.subtrair" }, { id: "Divide", nome: "f.mis.dividir" },
  { id: "Hue", nome: "f.mis.matiz" }, { id: "Saturation", nome: "f.mis.saturacao" }, { id: "Color", nome: "f.mis.cor" }, { id: "Luminosity", nome: "f.mis.luminosidade" },
];
const DE_MISTURA = MISTURAS.map((m): [string, Chave] => [m.id, m.nome]);
const PARES = (...ids: string[]) => DE_MISTURA.filter(([id]) => ids.includes(id));

const TAM = barra("tamanho", "f.tamanho", 1, 1000, 40, "px");
const DUR = (base = 80) => barra("dureza", "f.dureza", 0, 100, base, "%");
const OPA = (base = 100) => barra("opacidade", "f.opacidade", 1, 100, base, "%");
const FLU = (base = 100) => barra("fluxo", "f.op.fluxo", 1, 100, base, "%");
const SUAVE = barra("suavizar", "f.op.suavizar_traco", 0, 100, 10, "%", { mais: true });
const P_TAM = sim("pressaoTamanho", "f.op.pressao_tamanho", true, true);
const P_OPA = sim("pressaoOpacidade", "f.op.pressao_opacidade", false, true);
const MODO = lista("modo", "f.mistura", "Normal", [...DE_MISTURA, ["behind", "f.mis.por_tras"], ["clear", "f.mis.limpar"]], { mais: true });
/** O carimbo e o pincel do histórico copiam: não há o que limpar. */
const MODO_DE_COPIA = lista("modo", "f.mistura", "Normal", [...DE_MISTURA, ["behind", "f.mis.por_tras"]], { mais: true });
const PINCEL: Opcao = { t: "biblioteca", que: "pinceis", k: "preset", nome: "f.op.pincel", base: null };
const PADRAO: Opcao = { t: "biblioteca", que: "padroes", k: "padrao", nome: "f.op.padrao", base: "Checkerboard" };
const TODAS = (base: boolean) => sim("todas", "f.op.todas", base);
const AMOSTRA = lista("amostra", "f.op.amostra", "currentAndBelow", [["current", "f.op.am.activa"], ["currentAndBelow", "f.op.am.abaixo"], ["all", "f.op.am.todas"]]);
const TOL = (base = 32, max = 255) => barra("tolerancia", "f.tolerancia", 0, max, base);
const CONT = sim("contiguos", "f.op.contiguos", true);
const SERRILHA = sim("antiserrilha", "f.op.antiserrilha", true, true);
const ESBATER = barra("esbater", "f.op.esbater", 0, 250, 0, "px");
const JUNTAR = lista("juntar", "f.op.juntar", "replace", [["replace", "f.op.nova"], ["add", "f.op.somar"], ["subtract", "f.op.tirar"], ["intersect", "f.op.cruzar"]], { segmentos: true });
const PONTO = lista("lado", "f.op.lado", "1", [["1", "f.op.um_ponto"], ["3", null], ["5", null], ["11", null], ["31", null], ["51", null], ["101", null]]);
const LIMITES = lista("limites", "f.op.limites", "contiguous", [["contiguous", "f.op.lim.contiguos"], ["discontiguous", "f.op.lim.separados"], ["findEdges", "f.op.lim.contornos"]], { mais: true });
const RECOLHER = lista("recolher", "f.op.recolher", "continuous", [["continuous", "f.op.rec.sempre"], ["once", "f.op.rec.uma_vez"], ["backgroundSwatch", "f.op.rec.fundo"]], { mais: true });
const SIMETRIA = lista("simetria", "f.op.simetria", "", [["", "f.op.nenhuma"], ["vertical", "f.op.sim.vertical"], ["horizontal", "f.op.sim.horizontal"], ["dual", "f.op.sim.dupla"], ["diagonal", "f.op.sim.diagonal"], ["radial", "f.op.sim.radial"], ["mandala", "f.op.sim.mandala"]], { mais: true });
/** Zona do tom onde a ferramenta actua. */
const TONS = lista("zona", "f.op.zona", "midtones", [["shadows", "f.aj.shadows"], ["midtones", "f.op.medios"], ["highlights", "f.aj.highlights"]], { segmentos: true });
const MODO_DO_FOCO = lista("modo", "f.mistura", "normal", [["normal", "f.mis.normal"], ["darken", "f.mis.escurecer"], ["lighten", "f.mis.clarear"], ["hue", "f.mis.matiz"], ["saturation", "f.mis.saturacao"], ["color", "f.mis.cor"], ["luminosity", "f.mis.luminosidade"]], { mais: true });

const DE_PINCEL = [PINCEL, TAM, DUR(), OPA(), FLU(), SUAVE, P_TAM, P_OPA, MODO, SIMETRIA];
const SEM_COR = (v: Record<string, Valor>) => v.encher !== "nada";
const DE_FORMA: Opcao[] = [
  lista("fazer", "f.op.fazer", "forma", [["forma", "f.fer.forma"], ["caminho", "f.op.caminho"], ["pixeis", "f.op.pixeis"]], { segmentos: true }),
  lista("encher", "f.op.encher", "frente", [["frente", "f.op.cor_da_frente"], ["fundo", "f.op.cor_do_fundo"], ["degrade", "f.op.degrade"], ["nada", "f.op.nada"]], { quando: (v) => v.fazer === "forma" }),
  barra("contorno", "f.op.contorno", 0, 200, 0, "px", { quando: (v) => v.fazer === "forma" }),
  lista("contornoCor", "f.op.contorno_cor", "fundo", [["frente", "f.op.cor_da_frente"], ["fundo", "f.op.cor_do_fundo"]], { mais: true }),
  lista("contornoOnde", "f.op.contorno_onde", "inside", [["inside", "f.op.dentro"], ["center", "f.op.ao_centro"], ["outside", "f.op.fora"]], { mais: true }),
  lista("contornoTraco", "f.op.contorno_traco", "", [["", "f.op.tra.cheio"], ["4,2", "f.op.tra.tracejado"], ["0,2", "f.op.tra.pontos"]], { mais: true }),
  lista("operacao", "f.op.operacao", "nova", [["nova", "f.op.forma_nova"], ["combine", "f.op.unir"], ["subtract", "f.op.tirar"], ["intersect", "f.op.cruzar"], ["exclude", "f.op.excluir"]], { mais: true, quando: SEM_COR }),
];
const DE_CANETA: Opcao[] = [lista("fazer", "f.op.fazer", "caminho", [["caminho", "f.op.caminho"], ["forma", "f.fer.forma"]], { segmentos: true }), ...DE_FORMA.slice(1, 6)];
const DE_TEXTO: Opcao[] = [
  { t: "lista", k: "letra", nome: "f.letra", base: "Montserrat", itens: [] },
  lista("peso", "f.peso", "700", [["400", "f.peso.400"], ["500", "f.peso.500"], ["600", "f.peso.600"], ["700", "f.peso.700"], ["800", "f.peso.800"], ["900", "f.peso.900"]]),
  barra("tamanhoLetra", "f.tamanho", 1, 800, 0, "px"),
  lista("alinhar", "f.alinhar", "left", [["left", "f.alinhar.left"], ["center", "f.alinhar.center"], ["right", "f.alinhar.right"]], { segmentos: true }),
];
const ESTILO_DA_AREA: Opcao[] = [
  lista("estilo", "f.op.estilo", "livre", [["livre", "f.livre"], ["proporcao", "f.op.proporcao"], ["fixo", "f.op.medida_fixa"]], { mais: true }),
  barra("largura", "f.op.largura", 1, 8000, 1080, "", { mais: true, quando: (v) => v.estilo !== "livre" }),
  barra("altura", "f.op.altura", 1, 8000, 1350, "", { mais: true, quando: (v) => v.estilo !== "livre" }),
];

const D = <T extends Record<string, Definicao>>(x: T) => x;
const DEF = D({
  mover: { grupo: "mover", nome: "f.fer.mover", tecla: "v", gesto: "mover", opcoes: [sim("sozinho", "f.sozinho", true), sim("caixa", "f.op.mostrar_caixa", true)] },
  prancheta: { grupo: "mover", nome: "f.fer.prancheta", tecla: "v", gesto: "area", opcoes: [lista("fundo", "f.op.fundo", "white", [["white", "f.op.branco"], ["transparent", "f.op.transparente"], ["custom", "f.op.cor_do_fundo"]])] },

  sel_rect: { grupo: "area", nome: "f.fer.sel_rect", tecla: "m", gesto: "area", selecciona: true, opcoes: [JUNTAR, ESBATER, ...ESTILO_DA_AREA] },
  sel_elipse: { grupo: "area", nome: "f.fer.sel_elipse", tecla: "m", gesto: "area", selecciona: true, opcoes: [JUNTAR, ESBATER, SERRILHA, ...ESTILO_DA_AREA] },
  sel_linha: { grupo: "area", nome: "f.fer.sel_linha", gesto: "clique", selecciona: true, opcoes: [JUNTAR] },
  sel_coluna: { grupo: "area", nome: "f.fer.sel_coluna", gesto: "clique", selecciona: true, opcoes: [JUNTAR] },

  laco: { grupo: "laco", nome: "f.fer.laco", tecla: "l", gesto: "laco", selecciona: true, opcoes: [JUNTAR, ESBATER, SERRILHA] },
  laco_poligonal: { grupo: "laco", nome: "f.fer.laco_poligonal", tecla: "l", gesto: "poligonal", selecciona: true, dica: "f.dica.poligonal", opcoes: [JUNTAR, ESBATER, SERRILHA] },
  laco_magnetico: { grupo: "laco", nome: "f.fer.laco_magnetico", tecla: "l", gesto: "poligonal", selecciona: true, dica: "f.dica.magnetico", opcoes: [JUNTAR, barra("alcance", "f.op.alcance", 1, 256, 10, "px"), barra("contraste", "f.aj.contrast", 1, 100, 10, "%"), barra("frequencia", "f.op.frequencia", 1, 100, 57)] },

  sel_objecto: { grupo: "varinha", nome: "f.fer.sel_objecto", tecla: "w", gesto: "clique_ou_area", selecciona: true, dica: "f.dica.objecto", opcoes: [JUNTAR, TODAS(true), sim("durinha", "f.op.contorno_duro", true, true)] },
  sel_rapida: { grupo: "varinha", nome: "f.fer.sel_rapida", tecla: "w", gesto: "traco", selecciona: true, opcoes: [lista("juntar", "f.op.juntar", "add", [["replace", "f.op.nova"], ["add", "f.op.somar"], ["subtract", "f.op.tirar"]], { segmentos: true }), TAM, TODAS(true), sim("realcar", "f.op.realcar", false, true)] },
  varinha: { grupo: "varinha", nome: "f.fer.varinha", tecla: "w", gesto: "clique", selecciona: true, opcoes: [JUNTAR, TOL(), PONTO, CONT, TODAS(true), SERRILHA] },
  sel_pincel: { grupo: "varinha", nome: "f.fer.sel_pincel", tecla: "w", gesto: "traco", selecciona: true, opcoes: [lista("juntar", "f.op.juntar", "add", [["add", "f.op.somar"], ["subtract", "f.op.tirar"]], { segmentos: true }), TAM, DUR(100), OPA()] },

  recortar: { grupo: "recorte", nome: "f.fer.recortar", tecla: "c", gesto: "recorte", dica: "f.dica.recorte", opcoes: [
    lista("proporcao", "f.op.proporcao", "", [["", "f.livre"], ["9:16", null], ["4:5", null], ["1:1", null], ["16:9", null], ["3:2", null]], { segmentos: true }),
    sim("apagar", "f.op.apagar_fora", false), sim("preencher", "f.op.preencher_vazio", false),
    lista("grelha", "f.op.grelha", "tercos", [["tercos", "f.op.gr.tercos"], ["grelha", "f.op.gr.fina"], ["diagonais", "f.op.gr.diagonais"], ["ouro", "f.op.gr.ouro"], ["", "f.op.nenhuma"]], { mais: true }),
  ] },
  recortar_perspectiva: { grupo: "recorte", nome: "f.fer.recortar_perspectiva", tecla: "c", gesto: "perspectiva", dica: "f.dica.perspectiva", opcoes: [] },
  moldura: { grupo: "moldura", nome: "f.fer.moldura", tecla: "k", gesto: "area", dica: "f.dica.moldura", opcoes: [lista("forma", "f.fer.forma", "rectangle", [["rectangle", "f.forma.rect"], ["ellipse", "f.forma.ellipse"]], { segmentos: true })] },

  conta_gotas: { grupo: "medir", nome: "f.fer.conta_gotas", tecla: "i", gesto: "clique", cor: true, dica: "f.dica.conta_gotas", opcoes: [PONTO, lista("amostra", "f.op.amostra", "all", [["current", "f.op.am.activa"], ["currentAndBelow", "f.op.am.abaixo"], ["all", "f.op.am.todas"], ["allNoAdjustments", "f.op.am.sem_ajustes"]])] },
  amostrador: { grupo: "medir", nome: "f.fer.amostrador", tecla: "i", gesto: "clique", dica: "f.dica.amostrador", opcoes: [PONTO] },
  regua: { grupo: "medir", nome: "f.fer.regua", tecla: "i", gesto: "regua", opcoes: [] },
  nota: { grupo: "medir", nome: "f.fer.nota", tecla: "i", gesto: "clique", opcoes: [] },
  contagem: { grupo: "medir", nome: "f.fer.contagem", tecla: "i", gesto: "clique", dica: "f.dica.contagem", opcoes: [] },

  corrigir: { grupo: "corrigir", nome: "f.fer.corrigir", tecla: "j", gesto: "traco", opcoes: [TAM, DUR(), lista("tipo", "f.op.tipo", "contentAware", [["contentAware", "f.op.cor.conteudo"], ["createTexture", "f.op.cor.textura"], ["proximityMatch", "f.op.cor.vizinhos"]]), TODAS(true)] },
  remover: { grupo: "corrigir", nome: "f.fer.remover", tecla: "j", gesto: "traco", dica: "f.dica.remover", opcoes: [TAM, sim("fechar", "f.op.fechar_contorno", true), TODAS(true), sim("camadaNova", "f.op.camada_nova", false)] },
  corrigir_fonte: { grupo: "corrigir", nome: "f.fer.corrigir_fonte", tecla: "j", gesto: "traco", dica: "f.clonar.como", opcoes: [TAM, DUR(), AMOSTRA, sim("alinhado", "f.op.alinhado", true), lista("modo", "f.mistura", "normal", [["normal", "f.mis.normal"], ["replace", "f.op.substituir"], ["multiply", "f.mis.multiplicar"], ["screen", "f.mis.ecra"], ["darken", "f.mis.escurecer"], ["lighten", "f.mis.clarear"], ["color", "f.mis.cor"], ["luminosity", "f.mis.luminosidade"]], { mais: true })] },
  remendo: { grupo: "corrigir", nome: "f.fer.remendo", tecla: "j", gesto: "remendo", sobrePixeis: true, dica: "f.dica.remendo", opcoes: [lista("sentido", "f.op.sentido", "source", [["source", "f.op.rem.origem"], ["destination", "f.op.rem.destino"]], { segmentos: true }), sim("conteudo", "f.op.pelo_conteudo", false), barra("difusao", "f.op.difusao", 1, 7, 5, "", { mais: true })] },
  mover_conteudo: { grupo: "corrigir", nome: "f.fer.mover_conteudo", tecla: "j", gesto: "remendo", sobrePixeis: true, dica: "f.dica.mover_conteudo", opcoes: [lista("acto", "f.op.fazer", "move", [["move", "f.fer.mover"], ["extend", "f.op.estender"]], { segmentos: true }), barra("estrutura", "f.op.estrutura", 1, 7, 4), barra("cor", "f.cor", 0, 10, 0)] },
  olhos_vermelhos: { grupo: "corrigir", nome: "f.fer.olhos_vermelhos", tecla: "j", gesto: "clique", sobrePixeis: true, dica: "f.dica.olhos", opcoes: [barra("pupila", "f.op.pupila", 1, 100, 50, "%"), barra("escurecer", "f.op.escurecer", 0, 100, 50, "%")] },

  pincel: { grupo: "pincel", nome: "f.fer.pincel", tecla: "b", gesto: "traco", cor: true, aoVivo: true, opcoes: DE_PINCEL },
  lapis: { grupo: "pincel", nome: "f.fer.lapis", tecla: "b", gesto: "traco", cor: true, aoVivo: true, opcoes: [PINCEL, { ...TAM, base: 4 } as Opcao, OPA(), sim("apagarSozinho", "f.op.apagar_sozinho", false), SUAVE, P_TAM, MODO, SIMETRIA] },
  substituir_cor: { grupo: "pincel", nome: "f.fer.substituir_cor", tecla: "b", gesto: "traco", cor: true, aoVivo: true, sobrePixeis: true, opcoes: [TAM, DUR(100), TOL(30, 100), lista("modo", "f.mistura", "color", [["hue", "f.mis.matiz"], ["saturation", "f.mis.saturacao"], ["color", "f.mis.cor"], ["luminosity", "f.mis.luminosidade"]]), RECOLHER, LIMITES] },
  misturador: { grupo: "pincel", nome: "f.fer.misturador", tecla: "b", gesto: "traco", cor: true, aoVivo: true, opcoes: [PINCEL, TAM, barra("molhado", "f.op.molhado", 0, 100, 50, "%"), barra("carga", "f.op.carga", 1, 100, 50, "%"), barra("mistura", "f.op.mistura", 0, 100, 50, "%"), FLU(), TODAS(true)] },

  clonar: { grupo: "carimbo", nome: "f.fer.clonar", tecla: "s", gesto: "traco", aoVivo: true, dica: "f.clonar.como", opcoes: [TAM, DUR(), OPA(), FLU(), AMOSTRA, sim("alinhado", "f.op.alinhado", true), MODO_DE_COPIA] },
  carimbo_padrao: { grupo: "carimbo", nome: "f.fer.carimbo_padrao", tecla: "s", gesto: "traco", aoVivo: true, opcoes: [PADRAO, TAM, DUR(), OPA(), barra("escala", "f.op.escala", 1, 1000, 100, "%"), sim("alinhado", "f.op.alinhado", true), sim("impressao", "f.op.impressionista", false, true), MODO_DE_COPIA] },
  pincel_historico: { grupo: "historico", nome: "f.fer.pincel_historico", tecla: "y", gesto: "traco", aoVivo: true, sobrePixeis: true, dica: "f.dica.historico", opcoes: [TAM, DUR(), OPA(), FLU(), MODO_DE_COPIA] },
  pincel_artistico: { grupo: "historico", nome: "f.fer.pincel_artistico", tecla: "y", gesto: "traco", sobrePixeis: true, dica: "f.dica.historico", opcoes: [{ ...TAM, base: 15 } as Opcao, OPA(), lista("estilo", "f.op.estilo", "tightShort", [["tightShort", "f.op.art.curto"], ["tightMedium", "f.op.art.medio"], ["tightLong", "f.op.art.comprido"], ["looseMedium", "f.op.art.solto"], ["looseLong", "f.op.art.solto_comprido"], ["dab", "f.op.art.pinceladas"], ["tightCurl", "f.op.art.caracol"], ["looseCurl", "f.op.art.caracol_solto"]]), barra("area", "f.op.area", 0, 500, 50, "px")] },

  borracha: { grupo: "borracha", nome: "f.fer.borracha", tecla: "e", gesto: "traco", aoVivo: true, sobrePixeis: true, opcoes: [lista("ponta", "f.op.ponta", "pincel", [["pincel", "f.fer.pincel"], ["lapis", "f.fer.lapis"], ["bloco", "f.op.bloco"]], { segmentos: true }), PINCEL, TAM, DUR(), OPA(), FLU(), sim("paraHistorico", "f.op.para_historico", false, true), P_TAM, P_OPA] },
  borracha_fundo: { grupo: "borracha", nome: "f.fer.borracha_fundo", tecla: "e", gesto: "traco", aoVivo: true, sobrePixeis: true, opcoes: [TAM, DUR(100), TOL(50, 100), sim("proteger", "f.op.proteger_frente", false), RECOLHER, LIMITES] },
  borracha_magica: { grupo: "borracha", nome: "f.fer.borracha_magica", tecla: "e", gesto: "clique", sobrePixeis: true, opcoes: [TOL(), OPA(), CONT, TODAS(false), SERRILHA] },

  gradiente: { grupo: "encher", nome: "f.fer.gradiente", tecla: "g", gesto: "linha", cor: true, opcoes: [{ t: "biblioteca", que: "degrades", k: "degrade", nome: "f.op.degrade", base: null }, lista("estilo", "f.op.estilo", "linear", [["linear", "f.op.deg.linear"], ["radial", "f.op.deg.radial"], ["angle", "f.op.deg.angular"], ["reflected", "f.op.deg.reflectido"], ["diamond", "f.op.deg.losango"]], { segmentos: true }), OPA(), sim("inverter", "f.sel.inverter", false), sim("tramar", "f.op.tramar", true, true), MODO] },
  balde: { grupo: "encher", nome: "f.fer.balde", tecla: "g", gesto: "clique", cor: true, opcoes: [lista("com", "f.op.com", "foreground", [["foreground", "f.cor"], ["pattern", "f.op.padrao"]], { segmentos: true }), { ...PADRAO, quando: (v) => v.com === "pattern" } as Opcao, TOL(), OPA(), CONT, TODAS(true), SERRILHA, MODO] },

  desfocar: { grupo: "foco", nome: "f.fer.desfocar", gesto: "traco", aoVivo: true, sobrePixeis: true, opcoes: [TAM, DUR(0), barra("forca", "f.op.forca", 1, 100, 50, "%"), MODO_DO_FOCO] },
  nitidez: { grupo: "foco", nome: "f.fer.nitidez", gesto: "traco", aoVivo: true, sobrePixeis: true, opcoes: [TAM, DUR(0), barra("forca", "f.op.forca", 1, 100, 50, "%"), sim("proteger", "f.op.proteger_detalhe", true, true), MODO_DO_FOCO] },
  dedo: { grupo: "foco", nome: "f.fer.dedo", gesto: "traco", aoVivo: true, sobrePixeis: true, opcoes: [TAM, DUR(50), barra("forca", "f.op.forca", 1, 100, 50, "%"), sim("comTinta", "f.op.com_tinta", false), MODO_DO_FOCO] },
  subexpor: { grupo: "tom", nome: "f.fer.subexpor", tecla: "o", gesto: "traco", aoVivo: true, sobrePixeis: true, dica: "f.dica.tom", opcoes: [TAM, DUR(0), TONS, barra("exposicao", "f.aj.exposure", 1, 100, 50, "%"), sim("proteger", "f.op.proteger_tons", true)] },
  sobreexpor: { grupo: "tom", nome: "f.fer.sobreexpor", tecla: "o", gesto: "traco", aoVivo: true, sobrePixeis: true, dica: "f.dica.tom", opcoes: [TAM, DUR(0), TONS, barra("exposicao", "f.aj.exposure", 1, 100, 50, "%"), sim("proteger", "f.op.proteger_tons", true)] },
  esponja: { grupo: "tom", nome: "f.fer.esponja", tecla: "o", gesto: "traco", aoVivo: true, sobrePixeis: true, opcoes: [TAM, DUR(0), lista("acto", "f.op.fazer", "desaturate", [["desaturate", "f.op.tirar_cor"], ["saturate", "f.op.dar_cor"]], { segmentos: true }), FLU(50), sim("vivacidade", "f.aj.vibrance", true)] },

  caneta: { grupo: "caneta", nome: "f.fer.caneta", tecla: "p", gesto: "caneta", dica: "f.dica.caneta", opcoes: DE_CANETA },
  caneta_livre: { grupo: "caneta", nome: "f.fer.caneta_livre", tecla: "p", gesto: "caneta_livre", opcoes: [...DE_CANETA, barra("ajuste", "f.op.ajuste_curva", 0.5, 10, 2, "px", { passo: 0.5, mais: true })] },
  caneta_curva: { grupo: "caneta", nome: "f.fer.caneta_curva", tecla: "p", gesto: "caneta", dica: "f.dica.caneta_curva", opcoes: DE_CANETA },
  ancora_mais: { grupo: "caneta", nome: "f.fer.ancora_mais", gesto: "nos", opcoes: [] },
  ancora_menos: { grupo: "caneta", nome: "f.fer.ancora_menos", gesto: "nos", opcoes: [] },
  ancora_converter: { grupo: "caneta", nome: "f.fer.ancora_converter", gesto: "nos", dica: "f.dica.converter", opcoes: [] },

  texto: { grupo: "texto", nome: "f.fer.texto", tecla: "t", gesto: "clique_ou_area", cor: true, dica: "f.dica.texto", opcoes: DE_TEXTO },
  texto_vertical: { grupo: "texto", nome: "f.fer.texto_vertical", tecla: "t", gesto: "clique_ou_area", cor: true, dica: "f.dica.texto", opcoes: DE_TEXTO },
  texto_mascara: { grupo: "texto", nome: "f.fer.texto_mascara", tecla: "t", gesto: "clique", opcoes: DE_TEXTO, dica: "f.dica.texto_mascara" },
  texto_mascara_vertical: { grupo: "texto", nome: "f.fer.texto_mascara_vertical", tecla: "t", gesto: "clique", opcoes: DE_TEXTO, dica: "f.dica.texto_mascara" },

  sel_caminho: { grupo: "caminho", nome: "f.fer.sel_caminho", tecla: "a", gesto: "nos", opcoes: [] },
  sel_directa: { grupo: "caminho", nome: "f.fer.sel_directa", tecla: "a", gesto: "nos", dica: "f.dica.directa", opcoes: [] },

  f_rect: { grupo: "forma", nome: "f.forma.rect", tecla: "u", gesto: "area", cor: true, opcoes: [...DE_FORMA, barra("cantos", "f.op.cantos", 0, 500, 0, "px")] },
  f_elipse: { grupo: "forma", nome: "f.forma.ellipse", tecla: "u", gesto: "area", cor: true, opcoes: DE_FORMA },
  f_triangulo: { grupo: "forma", nome: "f.forma.triangle", tecla: "u", gesto: "area", cor: true, opcoes: [...DE_FORMA, barra("cantos", "f.op.cantos", 0, 500, 0, "px")] },
  f_poligono: { grupo: "forma", nome: "f.forma.polygon", tecla: "u", gesto: "area", cor: true, opcoes: [...DE_FORMA, barra("lados", "f.op.lados", 3, 100, 6), barra("cantos", "f.op.cantos", 0, 500, 0, "px")] },
  f_estrela: { grupo: "forma", nome: "f.forma.star", tecla: "u", gesto: "area", cor: true, opcoes: [...DE_FORMA, barra("lados", "f.op.pontas", 3, 100, 5), barra("miolo", "f.op.miolo", 1, 99, 50, "%")] },
  f_linha: { grupo: "forma", nome: "f.forma.line", tecla: "u", gesto: "linha", cor: true, opcoes: [...DE_FORMA.slice(0, 2), barra("espessura", "f.op.espessura", 1, 500, 8, "px"), sim("setaInicio", "f.op.seta_inicio", false), sim("setaFim", "f.op.seta_fim", false)] },
  f_personalizada: { grupo: "forma", nome: "f.forma.custom", tecla: "u", gesto: "area", cor: true, opcoes: [{ t: "biblioteca", que: "formas", k: "desenho", nome: "f.op.desenho", base: "Heart" }, ...DE_FORMA.slice(1).map((o) => ({ ...o, quando: undefined })), sim("proporcoes", "f.op.manter_proporcoes", false)] },

  mao: { grupo: "mao", nome: "f.fer.mao", tecla: "h", gesto: "mao", opcoes: [] },
  rodar_vista: { grupo: "rodar", nome: "f.fer.rodar_vista", tecla: "r", gesto: "rodar_vista", opcoes: [barra("angulo", "f.op.angulo", -180, 180, 0, "°")] },
  zoom: { grupo: "zoom", nome: "f.fer.zoom", tecla: "z", gesto: "zoom", dica: "f.dica.zoom", opcoes: [] },
});

export type Ferramenta = keyof typeof DEF;
export const CATALOGO: Record<Ferramenta, Definicao> = DEF;
export const FERRAMENTAS = Object.keys(DEF) as Ferramenta[];
/** Os grupos da barra, pela ordem em que aparecem; `null` é um traço a separar. */
export const BARRA: (string | null)[] = ["mover", "area", "laco", "varinha", "recorte", "moldura", "medir", null, "corrigir", "pincel", "carimbo", "historico", "borracha", "encher", "foco", "tom", null, "caneta", "texto", "caminho", "forma", null, "mao", "rodar", "zoom"];
export const doGrupo = (grupo: string) => FERRAMENTAS.filter((f) => CATALOGO[f].grupo === grupo);

export type Valores = Record<string, Valor>;
export const deBase = (f: Ferramenta): Valores => Object.fromEntries(CATALOGO[f].opcoes.map((o) => [o.k, o.base]));

/** A ferramenta a que uma tecla leva. Com Shift, ou já estando no grupo e carregando outra vez com ele, passa à seguinte. */
export function pelaTecla(tecla: string, shift: boolean, agora: Ferramenta, ultimas: Partial<Record<string, Ferramenta>>): Ferramenta | null {
  const minhas = FERRAMENTAS.filter((f) => CATALOGO[f].tecla === tecla);
  if (!minhas.length) return null;
  const i = minhas.indexOf(agora);
  if (i >= 0) return shift ? minhas[(i + 1) % minhas.length] : agora;
  const ultima = ultimas[CATALOGO[minhas[0]].grupo];
  return ultima && minhas.includes(ultima) ? ultima : minhas[0];
}
