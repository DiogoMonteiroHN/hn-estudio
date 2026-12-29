// F4 · O que já se fez para entregar uma peça: exportar, subir para a peça no Hub e «Para aprovar».
// Vive fora dos componentes: uma exportação ou uma subida continua quando se sai do ecrã Entregar.
// O último vídeo exportado de cada projecto fica lembrado neste computador (o ficheiro também só cá está).
import { useSyncExternalStore } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { save } from "@tauri-apps/plugin-dialog";
import { avisoDeDuracao } from "../base/destinos";
import { avisosDaZonaSegura, type ElementoNoEcra } from "../base/zonaSegura";
import {
  corteExportar,
  corteLegendasVerificar,
  corteVerificar,
  EXPORTACAO_CANCELADA,
  testeGanchos,
  type Progresso,
  type Relatorio,
} from "../corte/api";
import type { Projecto } from "../corte/projecto";
import { fechoMs } from "../motion/tempos";
import { avisosDasFontes } from "../ritmo/ritmo";
import { guardarProjectoDaExportacao, subirVersao } from "../inicio/guardado";
import { hub, ouvirSubidas, quantoFalta, type EstadoNoEditor, type ResultadoDaSubida, type TipoDeFicheiro } from "../inicio/hub";

/** O que já subiu para a pasta da peça. */
export interface Subida {
  peca_id: string;
  em: string;
  url: string | null;
  /** Passou a ser o vídeo da peça no Hub. */
  e_a_arte: boolean;
  /** Já está no Drive, mas a gravação na peça falhou: repete-se só a gravação deste ficheiro. */
  por_gravar?: ResultadoDaSubida["ficheiro"] | null;
  /** Versão no Hub. */
  numero?: number;
  avisos?: string[];
}

export interface Exportacao {
  ficheiro: string;
  em: string;
  duracao_ms: number;
  /** O que o projecto era quando se exportou (`assinatura`): diferente = o vídeo já não corresponde ao projecto. */
  assinatura: string;
  relatorio: Relatorio;
  /** `null` enquanto ESTE vídeo não subiu. */
  subida: Subida | null;
  /** Uma subida grande deste vídeo para esta peça começou e não acabou: continua de onde ficou, mesmo depois de fechar o editor. */
  a_meio?: string | null;
  /** Já se viu este vídeo até ao fim. */
  visto?: boolean;
  /** A capa que já subiu, e para que peça, para não a repetir. */
  capa_subida?: { peca_id: string; imagem: string };
}

export type PassoDaSubida = "final" | "capa" | "outro";

export interface EstadoDaEntrega {
  ultima: Exportacao | null;
  aExportar: boolean;
  progresso: Progresso | null;
  erro: string | null;
  avisos: string[];
  aSubir: PassoDaSubida | null;
  /** 0 a 1. */
  subidaFraccao: number | null;
  /** Só numa subida grande: quanto falta, e a que se pode cancelar. */
  subidaFalta: string | null;
  subidaId: string | null;
  aCancelar: boolean;
  erroSubida: string | null;
  notaSubida: string | null;
}

const CHAVE = "hn-estudio.entregar.exportados";

function lerExportados(): Record<string, Exportacao> {
  try {
    return JSON.parse(localStorage.getItem(CHAVE) ?? "{}") as Record<string, Exportacao>;
  } catch {
    return {};
  }
}

export const ultimaExportacao = (projectoId: string): Exportacao | null => estadoDe(projectoId).ultima;

export interface FicheiroPronto {
  caminho: string;
  tamanho_bytes: number;
}
/** Confirma que um vídeo ou capa exportados ainda existem e deixa o ecrã abri-los. */
export const verFicheiro = (caminho: string) => invoke<FicheiroPronto>("entregar_ver", { caminho });

/** O último vídeo exportado deste projecto, ou `null` se ainda não há nenhum. */
export async function lerVideoExportado(projectoId: string): Promise<Blob | null> {
  const x = ultimaExportacao(projectoId);
  if (!x) return null;
  const f = await verFicheiro(x.ficheiro);
  const r = await fetch(`${convertFileSrc(f.caminho)}?v=${encodeURIComponent(x.em)}`);
  if (!r.ok) throw new Error(`o vídeo não se leu (${r.status})`);
  return r.blob();
}

const estados = new Map<string, EstadoDaEntrega>();
const ouvintes = new Set<() => void>();

function estadoDe(id: string): EstadoDaEntrega {
  let e = estados.get(id);
  if (!e) {
    e = {
      ultima: lerExportados()[id] ?? null,
      aExportar: false, progresso: null, erro: null, avisos: [], aSubir: null, subidaFraccao: null, erroSubida: null, notaSubida: null, subidaFalta: null, subidaId: null, aCancelar: false,
    };
    estados.set(id, e);
  }
  return e;
}

function mudar(id: string, m: Partial<EstadoDaEntrega>) {
  estados.set(id, { ...estadoDe(id), ...m });
  if (m.ultima) {
    try {
      localStorage.setItem(CHAVE, JSON.stringify({ ...lerExportados(), [id]: m.ultima }));
    } catch {
      /* sem armazenamento: lembra-se até fechar */
    }
  }
  ouvintes.forEach((f) => f());
}

function ouvir(f: () => void): () => void {
  ouvintes.add(f);
  return () => {
    ouvintes.delete(f);
  };
}

/** O estado agora, fora de um componente. */
export const estadoDaEntrega = (projectoId: string): EstadoDaEntrega => estadoDe(projectoId);

export const useEntrega = (projectoId: string): EstadoDaEntrega =>
  useSyncExternalStore(ouvir, () => estadoDe(projectoId));

/** Resumo do que decide o vídeo: muda se mudarem os cortes, as legendas, a música, a cor, os efeitos ou o destino. */
export function assinatura(p: Projecto): string {
  const texto = JSON.stringify([
    p.linha_do_tempo,
    p.destino,
    p.legendas.estilo,
    p.legendas.textos,
    p.motion,
    p.som,
    p.imagem,
    p.brutos.map((b) => [b.id, b.original.caminho, b.media.cor.curva, b.media.cor.gamut]),
    p.corte.transcricoes.map((t) => [t.bruto_id, t.palavras, t.claude?.inicios_legenda_ms]),
    ...(p.sons?.length ? [p.sons] : []), // só com sons: um vídeo já exportado continua a corresponder
  ]);
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  return `${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}`;
}

/**
 * Onde cada legenda fica no quadro 1080×1920 (estimativa: largura pelo nº de letras em maiúsculas carregadas,
 * limitada às margens de 12%; base a `margem_fundo_pct` do fundo — igual ao ficheiro ASS da exportação).
 */
function retangulosDasLegendas(blocos: Projecto["legendas"]["blocos"], p: Projecto): ElementoNoEcra[] {
  const e = p.legendas.estilo;
  const ex = 1080 / Math.max(p.destino.largura, 1);
  const ey = 1920 / Math.max(p.destino.altura, 1);
  const larguraUtil = p.destino.largura * (1 - 2 * 0.12);
  return blocos.map((b) => {
    const larguraTexto = b.texto.length * e.tamanho_px * 0.62;
    const linhas = Math.max(1, Math.ceil(larguraTexto / larguraUtil));
    const largura = Math.min(larguraTexto, larguraUtil);
    const altura = linhas * e.tamanho_px * 1.25;
    const base = p.destino.altura * (1 - e.margem_fundo_pct / 100);
    return {
      oQue: "a legenda",
      inicioMs: b.inicio_ms,
      rect: { x: ((p.destino.largura - largura) / 2) * ex, y: (base - altura) * ey, largura: largura * ex, altura: altura * ey },
    };
  });
}

export interface Verificacao {
  /** Impedem exportar. */
  problemas: string[];
  /** Não impedem: legendas em zonas tapadas pelas redes, duração fora do planeado. */
  avisos: string[];
}

export async function verificarProjecto(p: Projecto, vaiAoFeed: boolean): Promise<Verificacao> {
  const [problemas, legendas] = await Promise.all([corteVerificar(p), corteLegendasVerificar(p)]);
  const duracaoMs = p.linha_do_tempo.faixas
    .filter((f) => f.tipo === "video")
    .flatMap((f) => f.clips)
    .reduce((t, c) => Math.max(t, c.posicao_ms + (c.saida_ms - c.entrada_ms) / c.velocidade), 0) + fechoMs(p);
  const avisos = [
    ...avisosDaZonaSegura(retangulosDasLegendas(legendas.blocos, p), vaiAoFeed),
    duracaoMs > 0 ? avisoDeDuracao(p.destino.codigo, duracaoMs / 1000) : null,
    ...avisosDasFontes(p), // ritmo: licenças e planos feitos com IA
  ].filter((x): x is string => Boolean(x));
  return { problemas, avisos: [...new Set(avisos)].slice(0, 8) };
}

export const nomeDeFicheiro = (titulo: string) => (titulo || "peca").replace(/[\\/:*?"<>|]+/g, " ").trim() || "peca";

export async function exportar(p: Projecto): Promise<void> {
  const id = p.id;
  if (estadoDe(id).aExportar) return;
  mudar(id, { erro: null, avisos: [] });
  try {
    const problemas = await corteVerificar(p);
    if (problemas.length) {
      mudar(id, { erro: problemas.join(" ") });
      return;
    }
    const nome = nomeDeFicheiro(p.peca.titulo);
    const pasta = (await testeGanchos()).exportar; // só nos testes automáticos
    const saida = pasta
      ? `${pasta.replace(/[\\/]+$/, "")}/${nome}.mp4`
      : await save({ defaultPath: `${nome} · ${p.destino.nome}.mp4`, filters: [{ name: "Vídeo MP4", extensions: ["mp4"] }] });
    if (!saida) return;
    mudar(id, { aExportar: true, progresso: null });
    const parar = await listen<Progresso>("corte-progresso", (e) => {
      if (e.payload.etapa === "exportar") mudar(id, { progresso: e.payload });
    });
    try {
      const r = await corteExportar(p, saida);
      // O projecto exacto que fez este vídeo, para a versão. Fica só neste computador; se falhar, a exportação vale.
      await guardarProjectoDaExportacao(r.ficheiro, p).catch((e) => console.warn("Projecto da exportação por guardar:", e));
      mudar(id, {
        ultima: {
          ficheiro: r.ficheiro, em: new Date().toISOString(), duracao_ms: r.duracao_ms, assinatura: assinatura(p),
          relatorio: r, subida: null, capa_subida: estadoDe(id).ultima?.capa_subida,
        },
      });
    } finally {
      parar();
    }
  } catch (e) {
    if (String(e) === EXPORTACAO_CANCELADA) mudar(id, { avisos: ["Exportação cancelada: não ficou nenhum ficheiro a meio."] });
    else mudar(id, { erro: String(e) });
  } finally {
    mudar(id, { aExportar: false, progresso: null });
  }
}

/** Viu-se o vídeo final até ao fim. */
export function marcarVisto(projectoId: string) {
  const u = estadoDe(projectoId).ultima;
  if (u && !u.visto) mudar(projectoId, { ultima: { ...u, visto: true } });
}

const EM_TESTE = "Os testes automáticos não escrevem no Hub.";
/** Com os ganchos de teste ligados nunca se escreve no Hub, haja ou não sessão. */
export async function recusarEmTeste() {
  const g = await testeGanchos();
  if (g.importar || g.exportar || g.musica || g.foto) throw new Error(EM_TESTE);
}

/** Porque é que não se pode trocar o vídeo desta peça; `null` se se pode. */
export function motivoFechada(estado: EstadoNoEditor | undefined): string | null {
  switch (estado) {
    case "aprovado":
      return "A peça está aprovada. Para trocar o vídeo, quem aprova tem de carregar em «Retirar a aprovação» no Hub.";
    case "publicado":
      return "A peça já está publicada: o vídeo dela não se troca.";
    case "cancelado":
      return "A peça está cancelada no Hub.";
    default:
      return null;
  }
}

/** Lê o estado no momento de carregar: o do ecrã pode ter 2 minutos, e o Hub só recusava depois de tudo subir. */
async function recusarSeFechada(pecaId: string) {
  const motivo = motivoFechada((await hub.estadoDaPeca(pecaId)).estado);
  if (motivo) throw new Error(motivo);
}

const SUBIDA_CANCELADA = "Subida cancelada.";
/** Pára a subida grande no fim do bocado que está a ir. O que já subiu perde-se (`hub/grande.rs`). */
export function cancelarSubida(projectoId: string) {
  const { subidaId, aCancelar } = estadoDe(projectoId);
  if (!subidaId || aCancelar) return;
  mudar(projectoId, { aCancelar: true });
  hub.cancelarSubida(subidaId).catch(() => mudar(projectoId, { aCancelar: false }));
}

/** Uma subida com o progresso no ecrã. */
async function comProgresso<T>(id: string, passo: PassoDaSubida, pecaId: string, subir: (subidaId: string) => Promise<T>): Promise<T> {
  const subidaId = `${pecaId}-${Math.random().toString(36).slice(2)}`;
  mudar(id, { aSubir: passo, subidaFraccao: 0 });
  const parar = await ouvirSubidas((s) => {
    if (s.subida_id !== subidaId || s.total <= 0) return;
    // Só as subidas grandes trazem o tempo: são as que se podem cancelar e as que continuam depois de fechar o editor.
    const grande = s.segundos_restantes != null;
    mudar(id, { subidaFraccao: s.enviados / s.total, ...(grande && { subidaFalta: quantoFalta(s.segundos_restantes), subidaId }) });
    const u = estadoDe(id).ultima;
    if (grande && passo === "final" && u && u.a_meio !== pecaId) mudar(id, { ultima: { ...u, a_meio: pecaId } });
  });
  try {
    return await subir(subidaId);
  } finally {
    parar();
    mudar(id, { subidaFalta: null, subidaId: null, aCancelar: false });
  }
}

/** Sobe o vídeo como a versão seguinte, com o projecto que o fez. */
async function subirVideo(p: Projecto, x: Exportacao, pecaId: string): Promise<Subida> {
  const v = await comProgresso(p.id, "final", pecaId, (subidaId) => subirVersao({ subidaId, pecaId, video: x.ficheiro, projecto: p }));
  return {
    peca_id: pecaId, em: new Date().toISOString(), url: v.video.fileUrl, e_a_arte: v.avisos.length === 0 && !v.erro_ao_gravar,
    por_gravar: v.erro_ao_gravar ? v.video : null, numero: v.numero, avisos: v.avisos,
  };
}

/** Sobe o que ainda não subiu: o vídeo final e a capa. Se falhar a meio, continua daí, sem repetir o que já lá está. */
export async function subirEntrega(p: Projecto, pecaId: string): Promise<void> {
  const id = p.id;
  if (estadoDe(id).aSubir) return;
  mudar(id, { erroSubida: null, notaSubida: null, aSubir: "final" });
  // Só mexe na exportação que se está a subir: se entretanto se exportou outra, essa ainda não subiu.
  const registar = (x: Exportacao, m: Partial<Exportacao>) => {
    const u = estadoDe(id).ultima;
    if (u && u.em === x.em) mudar(id, { ultima: { ...u, ...m } });
  };
  try {
    await recusarEmTeste();
    const x = estadoDe(id).ultima;
    if (!x) throw new Error("Exporta o vídeo primeiro.");
    await recusarSeFechada(pecaId);
    let subida = x.subida?.peca_id === pecaId ? x.subida : null;
    if (!subida) {
      subida = await subirVideo(p, x, pecaId);
      registar(x, { subida, a_meio: null });
      if (subida.por_gravar) throw new Error("O vídeo está no Drive, mas não ficou gravado na peça.");
    } else if (subida.por_gravar) {
      const e_a_arte = await hub.gravarVideo(pecaId, subida.por_gravar);
      registar(x, { subida: { ...subida, e_a_arte, por_gravar: null } });
    }
    const imagem = p.capa?.imagem;
    if (imagem && !capaSubiu(x, pecaId, imagem)) {
      await comProgresso(id, "capa", pecaId, (subidaId) => hub.subirParaAPeca({ subidaId, pecaId, caminho: imagem, tipo: "capa" }));
      registar(x, { capa_subida: { peca_id: pecaId, imagem } });
    }
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    const u = estadoDe(id).ultima;
    if (erro === SUBIDA_CANCELADA) mudar(id, { notaSubida: "Subida cancelada. O vídeo continua neste computador.", ...(u && { ultima: { ...u, a_meio: null } }) });
    else mudar(id, { erroSubida: erro });
  } finally {
    mudar(id, { aSubir: null, subidaFraccao: null });
  }
}

export const capaSubiu = (x: Exportacao | null, pecaId: string | null, imagem: string) =>
  x?.capa_subida?.peca_id === pecaId && x.capa_subida.imagem === imagem;

/** Um ficheiro solto para a pasta da peça. Devolve o nome com que ficou. */
export async function subirOutro(id: string, pecaId: string, caminho: string, tipo: TipoDeFicheiro): Promise<string | null> {
  if (estadoDe(id).aSubir) return null;
  mudar(id, { erroSubida: null, notaSubida: null, aSubir: "outro" });
  try {
    await recusarEmTeste();
    await recusarSeFechada(pecaId);
    const r = await comProgresso(id, "outro", pecaId, (subidaId) => hub.subirParaAPeca({ subidaId, pecaId, caminho, tipo }));
    if (r.erro_ao_gravar) throw new Error(`«${r.ficheiro.fileName ?? "O ficheiro"}» está no Drive, mas não ficou gravado na peça: ${r.erro_ao_gravar}`);
    return r.ficheiro.fileName ?? "ficheiro";
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    mudar(id, erro === SUBIDA_CANCELADA ? { notaSubida: erro } : { erroSubida: erro });
    return null;
  } finally {
    mudar(id, { aSubir: null, subidaFraccao: null });
  }
}

export async function entregarParaAprovar(pecaId: string) {
  await recusarEmTeste();
  return hub.entregar(pecaId);
}
