// O documento aberto. Vive fora dos componentes: sai-se do ecrã, volta-se, e está como ficou. Guarda sozinho na pasta dos
// trabalhos, pouco depois de cada mudança.
import { useSyncExternalStore } from "react";
import { ErroDoMotor, paraErro } from "../../motores/erro";
import { criarPonteiro } from "../vetor/ponteiro";
import { motor, type Novo } from "./motor";
import type { Aviso, DadosDoTrabalho, EmEspera, Estado, Evento, PedidoDoMotor, Quadro, Trabalho, Vista } from "./tipos";
import { ajustada, folhaAVista, VISTA } from "./vista";

export interface EstadoDaPagina {
  fase: "vazio" | "a_abrir" | "aberto" | "caiu";
  estado: Estado | null;
  caminho: string | null;
  dados: DadosDoTrabalho | null;
  guardado: "guardado" | "por_guardar" | "a_guardar" | "falhou";
  erro: ErroDoMotor | null;
  avisos: Aviso[];
  ferramenta: string;
  vista: Vista;
  /** O motor tem um pedido entre mãos. */
  ocupado: boolean;
  /** O que o motor pediu ao ecrã. */
  pedidos: PedidoDoMotor[];
  /** Um ficheiro do InDesign já lido: mostra-se o que muda, e só com um sim se abre. */
  espera: { caminho: string; leitura: EmEspera } | null;
}

const VAZIO: EstadoDaPagina = { fase: "vazio", estado: null, caminho: null, dados: null, guardado: "guardado", erro: null, avisos: [], ferramenta: "selection", vista: VISTA, ocupado: false, pedidos: [], espera: null };
let e = VAZIO;
const ouvintes = new Set<() => void>();
function mudar(m: Partial<EstadoDaPagina>) {
  e = { ...e, ...m };
  ouvintes.forEach((f) => f());
}
export const paginaAgora = () => e;
export const usePagina = () => useSyncExternalStore((f) => (ouvintes.add(f), () => void ouvintes.delete(f)), paginaAgora);
export const calarErro = () => mudar({ erro: null });
export const calarAvisos = () => mudar({ avisos: [] });
export const calarPedidos = () => mudar({ pedidos: [] });

// ── Desenhar ──
type Desenhar = (q: Quadro, vista: Vista) => void;
let desenhar: Desenhar | null = null;
/** Quem liga a tela a meio pede-a logo inteira: o motor só a manda sozinho quando ela muda. */
export function ligarTela(d: Desenhar) {
  desenhar = d;
  if (e.fase === "aberto") void pedir(() => motor.quadro(e.vista, true));
  return () => {
    if (desenhar === d) desenhar = null;
  };
}

let escolhida = "";
/** Está-se a escrever num texto: as letras e o colar são para lá. */
let aEscrever = false;
export const estaAEscrever = () => aEscrever;
let aMeio = false;
export const estaAMeio = () => aMeio;
/** Todas as respostas com desenho passam por aqui. */
function chegou(q: Quadro, vista: Vista) {
  desenhar?.(q, vista);
  // Entrar e sair de um texto, e mexer lá dentro o cursor, muda o que os painéis mostram sem mudar o documento.
  const texto = q.escreve || aEscrever;
  aEscrever = q.escreve;
  aMeio = q.ocupada;
  const selec = `${q.seleccao.join()}|${q.mestras}`;
  const m: Partial<EstadoDaPagina> = {};
  if (q.ferramenta !== e.ferramenta) m.ferramenta = q.ferramenta;
  if (q.pedidos.length) m.pedidos = [...e.pedidos, ...q.pedidos];
  if (Object.keys(m).length) mudar(m);
  if (q.mudou || texto || selec !== escolhida || m.ferramenta) pedirEstado();
  escolhida = selec;
  if (q.mudou && q.revisao !== noDisco) marcarPorGuardar();
  if (q.tiques) marcarTique();
}

let relogioDoEstado: ReturnType<typeof setTimeout> | null = null;
/** Os painéis vão atrás da mão: a meio de um arrasto basta actualizá-los umas vezes por segundo. */
function pedirEstado() {
  relogioDoEstado ??= setTimeout(() => {
    relogioDoEstado = null;
    void lerEstado();
  }, 80);
}
async function lerEstado() {
  if (e.fase !== "aberto") return;
  try {
    mudar({ estado: await motor.estado<Estado>() });
  } catch (x) {
    falhou(x);
  }
}

let tique: ReturnType<typeof setTimeout> | null = null;
/** As imagens lêem-se à parte: volta-se a pedir a tela até estarem todas. */
function marcarTique() {
  tique ??= setTimeout(() => {
    tique = null;
    void pedir(() => motor.quadro(e.vista));
  }, 60);
}

// ── Mexer ──
function falhou(x: unknown, m: Partial<EstadoDaPagina> = {}) {
  const erro = paraErro(x);
  mudar({ ...m, erro, ...(erro.codigo === "motor_parou" && e.fase === "aberto" ? { fase: "caiu" as const } : {}) });
}
let entreMaos = 0;
/** Só se avisa o ecrã quando passa de um instante: os pedidos do rato são dezenas por segundo. */
let demora: ReturnType<typeof setTimeout> | null = null;
function contar(n: 1 | -1) {
  entreMaos += n;
  if (entreMaos) return void (demora ??= setTimeout(() => mudar({ ocupado: true }), 300));
  if (demora) clearTimeout(demora);
  demora = null;
  if (e.ocupado) mudar({ ocupado: false });
}
async function pedir<T>(f: () => Promise<Quadro<T>>, vista?: Vista): Promise<Quadro<T> | null> {
  if (e.fase !== "aberto") return null;
  const v = vista ?? e.vista;
  contar(1);
  try {
    const q = await f();
    chegou(q, v);
    return q;
  } catch (x) {
    falhou(x);
    return null;
  } finally {
    contar(-1);
  }
}

const rato = criarPonteiro(async (eventos, vista: Vista) => void (await pedir(() => motor.ponteiro(eventos, vista), vista)));
export const ponteiro = (ev: Evento) => void rato.por(ev, e.vista);
/** Só para os testes: até o motor ter feito, e o ecrã mostrado, tudo o que se lhe pediu até agora. */
export async function tudoFeito() {
  for (;;) {
    await rato.emDia();
    await lerEstado();
    if (!entreMaos && !relogioDoEstado && !tique) return;
    // Dá a vez aos relógios por que se está à espera: sem isto o ecrã ficava preso aqui para sempre.
    await new Promise((ok) => setTimeout(ok, 10));
  }
}
/** O que se manda fazer vai depois do que o rato já fez, e antes do clique seguinte. */
const depoisDoRato = <T>(f: () => Promise<Quadro<T>>) => rato.depois(() => pedir(f));
/** Um pedido demorado que não é um gesto: conta para o «A trabalhar» e para o «Parar». */
async function contado<T>(f: () => Promise<T>): Promise<T> {
  contar(1);
  try {
    return await f();
  } finally {
    contar(-1);
  }
}
export const exportar = (p: Parameters<typeof motor.exportar>[0]) => contado(() => motor.exportar(p));
export const verificar = () => contado(() => motor.verificar());
export const fazer = <T = unknown>(id: string, p?: unknown) => depoisDoRato(() => motor.fazer<T>(id, p));
/** Como `fazer`, mas quem pediu trata do erro: uma janela aberta diz a razão nela própria. */
export async function tentar<T = unknown>(id: string, p?: unknown): Promise<{ feito: T } | { erro: ErroDoMotor }> {
  try {
    const q = await rato.depois(() => contado(() => motor.fazer<T>(id, p)));
    chegou(q, e.vista);
    return { feito: q.resultado };
  } catch (x) {
    const erro = paraErro(x);
    if (erro.codigo === "motor_parou") falhou(x);
    return { erro };
  }
}
export const escolherFerramenta = (id: string) => depoisDoRato(() => motor.ferramenta(id));
export const carregarTecla = (tecla: string, m: string, so = false) => depoisDoRato(() => motor.tecla(tecla, m, so));
export const escrever = (texto: string) => depoisDoRato(() => motor.texto(texto));
export const desfazer = () => fazer("edit.undo");
export const refazer = () => fazer("edit.redo");

let aPedirVista: Promise<unknown> | null = null;
/** A vista muda já no ecrã; o motor desenha a última que se pediu. */
export function mudarVista(vista: Vista) {
  mudar({ vista });
  if (e.fase !== "aberto") return;
  aPedirVista ??= (async () => {
    try {
      for (let v: Vista | null = null; v !== e.vista && e.fase === "aberto"; ) {
        v = e.vista;
        await pedir(() => motor.quadro(v!), v);
      }
    } finally {
      aPedirVista = null;
    }
  })();
}
/** O documento abriu antes de se saber o tamanho do ecrã. */
let porAjustar = false;
export function mudarMedida(vista: Vista) {
  if (!porAjustar || e.fase !== "aberto") return mudarVista(vista);
  porAjustar = false;
  mudar({ vista });
  mostrarFolha(0);
}
/** Uma folha inteira ao meio do ecrã; sem dizer qual, a que já lá está. */
export function mostrarFolha(i?: number) {
  const folhas = e.estado?.folhas ?? [];
  const f = folhas[i ?? (folhas.length ? folhaAVista(folhas, e.vista) : 0)];
  if (f) mudarVista(ajustada(e.vista, f.caixa));
}
/** Entrar e sair das páginas-mestras: muda o que está na mesa, e a vista vai atrás. */
export async function mudarDeMesa(on: boolean, mestra?: string, qual = 0) {
  if (!(await fazer("layout.parents.edit", { on, ...(on && mestra && { parent: mestra }) }))) return;
  await lerEstado();
  mostrarFolha(on ? qual : 0);
}

// ── Guardar ──
let relogioDeGuardar: ReturnType<typeof setTimeout> | null = null;
let porGuardarDesde = 0;
/** A revisão que está no disco. */
let noDisco = -1;
function marcarPorGuardar() {
  if (relogioDeGuardar) clearTimeout(relogioDeGuardar);
  porGuardarDesde ||= Date.now();
  // Quem não pára de mexer também tem de ficar guardado.
  relogioDeGuardar = setTimeout(() => void guardarJa(), Math.min(1500, Math.max(0, porGuardarDesde + 15_000 - Date.now())));
  if (e.guardado !== "a_guardar") mudar({ guardado: "por_guardar" });
}

/** O desenho pequeno de uma folha; `null` se não se conseguiu. */
export async function miniatura(folha: number, lado: number): Promise<string | null> {
  try {
    const m = await motor.miniatura(folha, lado);
    const c = Object.assign(document.createElement("canvas"), { width: m.largura, height: m.altura });
    c.getContext("2d")!.putImageData(new ImageData(m.pixeis, m.largura, m.altura), 0, 0);
    return c.toDataURL("image/png");
  } catch {
    return null; // sem miniatura o trabalho guarda-se na mesma
  }
}

let aGuardar: Promise<void> | null = null;
export function guardarJa(): Promise<void> {
  if (relogioDeGuardar) clearTimeout(relogioDeGuardar);
  relogioDeGuardar = null;
  return (aGuardar ??= (async () => {
    const { caminho, dados, fase } = e;
    if (fase !== "aberto" || !caminho || !dados || e.guardado === "guardado") return;
    mudar({ guardado: "a_guardar" });
    porGuardarDesde = 0;
    try {
      // A trabalhar numa mestra, a primeira folha da mesa é ela: a miniatura do trabalho é sempre a da primeira página.
      const novos = { ...dados, miniatura: (e.estado?.aEditarMestras ? null : await miniatura(0, 240)) ?? dados.miniatura };
      const { revisao } = await motor.guardar(caminho, novos);
      if (e.caminho !== caminho) return;
      noDisco = revisao;
      // Se entretanto se mexeu, a mudança já marcou outra gravação.
      mudar({ dados: novos, guardado: relogioDeGuardar ? "por_guardar" : "guardado" });
    } catch (x) {
      if (e.caminho === caminho) falhou(x, { guardado: "falhou" });
    }
  })().finally(() => (aGuardar = null)));
}
/** Espera pelo que estiver a correr e grava: antes de exportar ou de abrir outra coisa. */
export async function emDia() {
  await rato.emDia();
  for (let i = 0; i < 5 && e.guardado !== "guardado"; i++) {
    await guardarJa();
    if (e.guardado === "falhou") return;
  }
}

// ── Abrir ──
let aAbrir = false;
/** Abre qualquer coisa, uma de cada vez. Se falhar, o que estava aberto continua. */
async function abrirCom(f: Parameters<typeof abrirUma>[0]): Promise<boolean> {
  if (aAbrir) return false;
  aAbrir = true;
  try {
    return await contado(() => abrirUma(f));
  } finally {
    aAbrir = false;
  }
}
/** `null` se não se chegou a abrir nada, por se ficar à espera de uma resposta. */
async function abrirUma(f: () => Promise<{ q: Quadro; trabalho: Trabalho; avisos?: Aviso[] } | null>): Promise<boolean> {
  if (e.fase === "aberto") {
    await emDia();
    if (e.guardado !== "guardado") {
      mudar({ erro: new ErroDoMotor("por_guardar", e.erro?.detalhe ?? "") });
      return false;
    }
  }
  const guardada = { ...e };
  mudar({ fase: "a_abrir", erro: null });
  try {
    const r = await f();
    if (!r) {
      mudar({ ...guardada, erro: null, espera: e.espera });
      return false;
    }
    noDisco = r.q.revisao;
    const estado = await motor.estado<Estado>();
    mudar({ ...VAZIO, vista: { ...VISTA, largura: e.vista.largura, altura: e.vista.altura, densidade: e.vista.densidade, fundo: e.vista.fundo }, fase: "aberto", estado, caminho: r.trabalho.caminho, dados: r.trabalho.dados, avisos: r.avisos ?? [], ferramenta: r.q.ferramenta });
    porAjustar = !desenhar;
    mostrarFolha(0);
    return true;
  } catch (x) {
    const erro = paraErro(x);
    // O motor só larga o de antes depois de ter o novo: vê-se se ainda lá está, senão reabre-se do disco.
    let volta: Partial<EstadoDaPagina> = VAZIO;
    if (guardada.fase === "aberto" && guardada.caminho) {
      const la = await motor.estado<Estado>().catch(() => null);
      if (la?.abertura === guardada.estado?.abertura) volta = { ...guardada, estado: la };
      else {
        const q = await motor.abrir(guardada.caminho, guardada.vista, guardada.dados?.origem).catch(() => null);
        if (q && !("espera" in q)) {
          noDisco = q.revisao;
          volta = { ...guardada, estado: await motor.estado<Estado>().catch(() => guardada.estado) };
        }
      }
    }
    mudar({ ...volta, espera: null, erro });
    return false;
  }
}

const nomeSemExtensao = (c: string) => (c.split(/[\\/]/).pop() ?? "").replace(/\.[^.]+$/, "") || "Página";
const novos = (titulo: string, origem: string | null, largura = 0, altura = 0): DadosDoTrabalho => ({ titulo, origem, largura, altura, miniatura: null });

/** Medidas em pontos. */
export const comecar = (p: Novo & { titulo: string }) =>
  abrirCom(async () => {
    const { titulo, ...medidas } = p;
    const q = await motor.novo(medidas, titulo, e.vista);
    return { q, trabalho: await motor.criar(titulo, novos(titulo, null, p.largura, p.altura)) };
  });
/** Lê um ficheiro do InDesign e pára: o que muda mostra-se primeiro (`espera`). O que está aberto não se toca. */
export const lerFicheiro = (caminho: string) =>
  abrirCom(async () => {
    const r = await motor.abrir(caminho, e.vista);
    if (!("espera" in r)) throw new ErroDoMotor("formato_desconhecido", "");
    mudar({ espera: { caminho, leitura: r } });
    return null;
  });
/** Aceita-se: passa logo a trabalho nosso, e o original não se volta a tocar. */
export function aceitarFicheiro() {
  const { espera } = e;
  if (!espera) return Promise.resolve(false);
  return abrirCom(async () => {
    const q = await motor.aceitar(e.vista);
    const titulo = nomeSemExtensao(espera.caminho);
    return { q, trabalho: await motor.criar(titulo, novos(titulo, espera.caminho)) };
  });
}
export async function recusarFicheiro() {
  mudar({ espera: null });
  await motor.recusar().catch(() => undefined);
}
export function abrirTrabalho(tr: Trabalho) {
  if (e.fase === "aberto" && e.caminho === tr.caminho) return Promise.resolve(true);
  return abrirCom(async () => {
    const q = await motor.abrir(tr.caminho, e.vista, tr.dados?.origem);
    if ("espera" in q) throw new ErroDoMotor("formato_desconhecido", "");
    return { q, trabalho: { ...tr, dados: tr.dados ?? novos(nomeSemExtensao(tr.caminho), null) }, avisos: q.resultado.avisos };
  });
}
/** Depois de o motor cair: a última gravação. */
export async function reabrir(): Promise<boolean> {
  const { caminho, dados } = e;
  if (!caminho) return false;
  mudar({ fase: "vazio" });
  const abriu = await abrirTrabalho({ caminho, dados, mexido_ms: 0 });
  if (!abriu) mudar({ fase: "caiu", caminho, dados });
  return abriu;
}
const comAvisos = (q: Quadro<{ avisos: Aviso[] }> | null) => { if (q?.resultado?.avisos?.length) mudar({ avisos: q.resultado.avisos }); };
/** Junta uma imagem à página. Com `trocar`, toma o lugar da que está escolhida. */
export const colocar = async (caminho: string, trocar = false) => comAvisos(await depoisDoRato(() => motor.colocar(caminho, trocar)));
export const colocarBytes = async (bytes: Uint8Array, extensao: string) => comAvisos(await depoisDoRato(() => motor.colocarBytes(bytes, extensao, e.vista)));
