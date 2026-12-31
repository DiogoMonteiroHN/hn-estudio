// O desenho aberto. Vive fora dos componentes: sai-se do ecrã, volta-se, e está como ficou. Guarda sozinho na pasta dos
// trabalhos, pouco depois de cada mudança.
import { abrirForaDaTroca, comAFichaDeAgora } from "../modelos/fichaDeAgora";
import { dentroDosLimites } from "./escolhas";
import { useSyncExternalStore } from "react";
import { ErroDoMotor, paraErro } from "../../motores/erro";
import { motor } from "./motor";
import { criarPonteiro } from "./ponteiro";
import type { Aviso, DadosDoTrabalho, Evento, PedidoDoMotor, Quadro, Trabalho, Vista } from "./tipos";
import { ajustada, VISTA } from "./vista";

/** O que os painéis mostram (motor-vetor/src/estado.rs). */
export interface Estado {
  documento: any;
  tintas: any;
  objecto: any;
  alvo: any;
  sangria: [number, number, number, number];
  opcoes: any;
  ferramenta: string;
  revisao: number;
  abertura: number;
  guiasTrancadas: boolean;
}

export interface EstadoDoVetor {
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
  /** O que o motor pediu ao ecrã: abrir uma janela, mostrar um painel, dizer uma frase. */
  pedidos: PedidoDoMotor[];
}

const VAZIO: EstadoDoVetor = { fase: "vazio", estado: null, caminho: null, dados: null, guardado: "guardado", erro: null, avisos: [], ferramenta: "selection", vista: VISTA, ocupado: false, pedidos: [] };
let e = VAZIO;
const ouvintes = new Set<() => void>();
function mudar(m: Partial<EstadoDoVetor>) {
  e = { ...e, ...m };
  ouvintes.forEach((f) => f());
}
export const vetorAgora = () => e;
export const useVetor = () => useSyncExternalStore((f) => (ouvintes.add(f), () => void ouvintes.delete(f)), vetorAgora);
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
/** A ferramenta está a meio de um gesto: uma letra pode ser para ela. */
let aMeio = false;
export const estaAMeio = () => aMeio;
/** Todas as respostas com desenho passam por aqui. */
function chegou(q: Quadro, vista: Vista) {
  desenhar?.(q, vista);
  aEscrever = q.escreve;
  aMeio = q.ocupada;
  const selec = q.seleccao.join();
  const m: Partial<EstadoDoVetor> = {};
  if (q.ferramenta !== e.ferramenta) m.ferramenta = q.ferramenta;
  if (q.pedidos.length) m.pedidos = [...e.pedidos, ...q.pedidos];
  if (Object.keys(m).length) mudar(m);
  if (q.mudou || selec !== escolhida || m.ferramenta) pedirEstado();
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
  }, 60);
}
export async function lerEstado() {
  if (e.fase !== "aberto") return;
  try {
    mudar({ estado: await motor.estado<Estado>() });
  } catch (x) {
    falhou(x);
  }
}

let tique: ReturnType<typeof setTimeout> | null = null;
let ultimoTique = 0;
function marcarTique() {
  tique ??= setTimeout(() => {
    tique = null;
    const agora = performance.now();
    const dt = Math.min(0.1, (agora - (ultimoTique || agora - 33)) / 1000);
    ultimoTique = agora;
    void pedir(() => motor.tique(dt)).then((q) => { if (!q?.tiques) ultimoTique = 0; });
  }, 33);
}

// ── Mexer ──
function falhou(x: unknown, m: Partial<EstadoDoVetor> = {}) {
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
async function pedir<T>(f: () => Promise<Quadro<T>>, vista = e.vista): Promise<Quadro<T> | null> {
  if (e.fase !== "aberto") return null;
  contar(1);
  try {
    const q = await f();
    chegou(q, vista);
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
  do {
    await rato.emDia();
    await lerEstado();
  } while (entreMaos || relogioDoEstado);
}
/** O que se manda fazer vai depois do que o rato já fez, e antes do clique seguinte: um número acabado de escrever no
 * painel é para o objecto que estava escolhido, não para aquele em que se carregou para sair do campo. */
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
/** Copia ou corta as letras marcadas no texto em que se está a escrever; `null` se não houver nenhuma. */
export const letrasMarcadas = async (cortar: boolean) => (await depoisDoRato(() => motor.letras(cortar)))?.resultado.texto ?? null;
export const fazer = <T = unknown>(id: string, p?: unknown) => depoisDoRato(() => motor.fazer<T>(id, p));
export const escolherFerramenta = (id: string) => depoisDoRato(() => motor.ferramenta(id));
export const mudarOpcao = async (p: Record<string, unknown>) => {
  const q = await depoisDoRato(() => motor.opcao(p).catch((x) => {
    const certo = dentroDosLimites(String(x?.detalhe ?? ""), p);
    if (!certo) throw x;
    return motor.opcao(certo);
  }));
  await lerEstado(); // as opções da ferramenta não mudam o documento
  return q;
};
export const carregarTecla = (tecla: string, m: string, so = false) => depoisDoRato(() => motor.tecla(tecla, m, so));
export const escrever = (texto: string) => depoisDoRato(() => motor.texto(texto));
/** A cor base do desenho, que é a de tingir. Com objectos escolhidos o motor fala da cor deles, por isso larga-se a
 * selecção por um instante; os pedidos seguem juntos, para nenhum gesto se meter no meio. */
export async function corDeTingir(nova?: string): Promise<string> {
  let hex = "#000000"; // sem cor lisa, o motor tinge de preto
  await depoisDoRato(async () => {
    const ids = (await motor.estado<Estado>()).documento.selection;
    const [, , agora, q] = await Promise.all([
      motor.fazer("select.none"), nova ? motor.fazer("paint.setFill", { color: nova }) : null, motor.estado<Estado>(), motor.fazer("select.set", { ids }),
    ]);
    hex = agora.tintas.fill?.color?.hex ?? hex;
    return q;
  });
  return hex;
}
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
        await pedir(() => motor.quadro(v!));
      }
    } finally {
      aPedirVista = null;
    }
  })();
}
/** O desenho abriu antes de se saber o tamanho do ecrã. */
let porAjustar = false;
export function mudarMedida(vista: Vista) {
  if (!porAjustar || e.fase !== "aberto") return mudarVista(vista);
  porAjustar = false;
  mudar({ vista });
  ajustarAoEcra();
}
export function ajustarAoEcra() {
  const r = rectanguloDasPranchetas(e.estado);
  if (r) mudarVista(ajustada(e.vista, r));
}
/** x0, y0, x1, y1 de todas as pranchetas. */
export function rectanguloDasPranchetas(s: Estado | null): [number, number, number, number] | null {
  const v = ((s?.documento?.artboards ?? []) as { x: number; y: number; width: number; height: number }[]).map((a) => [a.x, a.y, a.x + a.width, a.y + a.height]);
  if (!v.length) return null;
  return [Math.min(...v.map((r) => r[0])), Math.min(...v.map((r) => r[1])), Math.max(...v.map((r) => r[2])), Math.max(...v.map((r) => r[3]))];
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

async function miniatura(): Promise<string | null> {
  try {
    const m = await motor.miniatura(240);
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
      const novos = { ...dados, miniatura: (await miniatura()) ?? dados.miniatura };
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
async function abrirUma(f: () => Promise<{ q: Quadro; trabalho: Trabalho; avisos?: Aviso[] }>): Promise<boolean> {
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
    const { q, trabalho, avisos } = await f();
    noDisco = q.revisao;
    const estado = await motor.estado<Estado>();
    mudar({ ...VAZIO, vista: { ...VISTA, largura: e.vista.largura, altura: e.vista.altura, densidade: e.vista.densidade, fundo: e.vista.fundo }, fase: "aberto", estado, caminho: trabalho.caminho, dados: trabalho.dados, avisos: avisos ?? [], ferramenta: q.ferramenta });
    porAjustar = !desenhar;
    ajustarAoEcra();
    return true;
  } catch (x) {
    const erro = paraErro(x);
    // O motor só larga o de antes depois de ler o novo: vê-se se ainda lá está, senão reabre-se do disco.
    let volta: Partial<EstadoDoVetor> = VAZIO;
    if (guardada.fase === "aberto" && guardada.caminho) {
      const la = await motor.estado<Estado>().catch(() => null);
      if (la?.abertura === guardada.estado?.abertura) volta = { ...guardada, estado: la };
      else {
        const q = await motor.abrir(guardada.caminho, guardada.vista, { origem: guardada.dados?.origem }).catch(() => null);
        if (q) {
          noDisco = q.revisao;
          volta = { ...guardada, estado: await motor.estado<Estado>().catch(() => guardada.estado) };
        }
      }
    }
    mudar({ ...volta, erro });
    return false;
  }
}

const nomeSemExtensao = (c: string) => (c.split(/[\\/]/).pop() ?? "").replace(/\.[^.]+$/, "") || "Vetor";
const novos = (titulo: string, origem: string | null, largura = 0, altura = 0): DadosDoTrabalho => ({ titulo, origem, largura, altura, miniatura: null });

/** Medidas em pontos. */
export const comecar = (p: { largura: number; altura: number; titulo: string }) =>
  abrirCom(async () => {
    const q = await motor.novo({ largura: p.largura, altura: p.altura, vista: e.vista });
    return { q, trabalho: await motor.criar(p.titulo, novos(p.titulo, null, p.largura, p.altura)) };
  });
/** Um ficheiro de fora passa logo a trabalho nosso: o original não se volta a tocar. */
export const abrirFicheiro = (caminho: string, senha?: string) =>
  abrirCom(async () => {
    const q = await motor.abrir(caminho, e.vista, { senha });
    const titulo = nomeSemExtensao(caminho);
    return { q, trabalho: await motor.criar(titulo, novos(titulo, caminho)), avisos: q.resultado.avisos };
  });
export const abrirBytes = (bytes: Uint8Array, extensao: string, titulo: string) =>
  abrirCom(async () => {
    const q = await motor.bytes("abrir", bytes, extensao, e.vista);
    return { q, trabalho: await motor.criar(titulo, novos(titulo, null)), avisos: q.resultado.avisos };
  });
/** Outro módulo vai escrever nestes ficheiros: se um deles é o que está aberto, grava-se e larga-se, para não haver dois a escrever. */
export async function largarSe(caminhos: string[]) {
  if (!e.caminho || !caminhos.includes(e.caminho)) return;
  if (e.fase === "aberto") {
    await emDia();
    if (e.guardado !== "guardado") throw paraErro({ codigo: "por_guardar", detalhe: e.erro?.detalhe ?? "" });
  }
  mudar({ ...VAZIO, vista: e.vista });
}
export function abrirTrabalho(tr: Trabalho) {
  if (e.fase === "aberto" && e.caminho === tr.caminho) return Promise.resolve(true);
  return abrirForaDaTroca(() => abrirCom(async () => {
    const q = await motor.abrir(tr.caminho, e.vista, { origem: tr.dados?.origem });
    return { q, trabalho: { ...tr, dados: (await comAFichaDeAgora(motor.trabalhos, tr)) ?? novos(nomeSemExtensao(tr.caminho), null) }, avisos: q.resultado.avisos };
  }));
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
export async function colocar(caminho: string) {
  const q = await depoisDoRato(() => motor.colocar(caminho));
  if (q?.resultado.avisos.length) mudar({ avisos: q.resultado.avisos });
}
export async function colocarBytes(bytes: Uint8Array, extensao: string) {
  const q = await depoisDoRato(() => motor.bytes("colocar", bytes, extensao, e.vista));
  if (q?.resultado.avisos.length) mudar({ avisos: q.resultado.avisos });
}
