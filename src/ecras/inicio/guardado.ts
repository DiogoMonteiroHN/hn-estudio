/// <reference types="vite/client" />
// F3 · O projecto guarda-se sozinho na pasta da peça no Hub, e as versões entregues.
// A parte Rust (`src-tauri/src/hub/guardado.rs`) compara e nunca escolhe entre dois projectos diferentes; aqui
// decide-se QUANDO enviar e guarda-se o estado de cada ficheiro para o ecrã. Nada disto trava o ecrã.
import { useEffect, useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { ResultadoDaSubida } from "./hub";
import { ENSAIO } from "../base/ensaio";
import { esperarGravacao, ouvirGravacoes, porNaFila, type Projecto } from "../corte/projecto";

/**
 * Guardar no Hub: ligado desde 22/12/2026. O Diogo decidiu que projecto, versões e brutos ficam «só para a equipa»: sobem
 * com `x-acesso: equipa` e só contam como guardados se o Hub confirmar que ficaram fechados (`drive.rs`).
 */
export const GUARDAR_NO_HUB = import.meta.env.VITE_GUARDAR_NO_HUB !== "0";
/**
 * Guardar sem ninguém carregar em nada. A versão de ensaio não o faz: o que lá se experimenta não pode substituir na pasta da
 * peça o projecto do editor de sempre. O que se pede num botão continua a ir.
 */
const SOZINHO = GUARDAR_NO_HUB && !ENSAIO;
/** Abrir o que está no Hub (`marketing-ficheiro-da-peca`, 22/12/2026, com o OK do Bruno). Desligado, o ecrã diz que não dá. */
export const ABRIR_DO_HUB = import.meta.env.VITE_ABRIR_DO_HUB !== "0";
export const AINDA_NAO_ABRE = "Abrir neste computador o que está guardado no Hub ainda não dá.";

export interface NoHub {
  ficheiro_id: string;
  em: string | null;
  quem: string | null;
  revisao: number | null;
}
export interface NesteComputador {
  em: string;
  revisao: number;
}
/** `outro_projecto`: não são duas edições do mesmo; é outro projecto da mesma peça (ex.: a cópia de uma versão). */
export interface Diferentes {
  local: NesteComputador;
  hub: NoHub;
  outro_projecto: boolean;
}
type Situacao =
  | { tipo: "nenhum" }
  | { tipo: "so_neste_computador"; local: NesteComputador }
  | { tipo: "so_no_hub"; hub: NoHub }
  | { tipo: "certo"; local: NesteComputador; hub: NoHub; por_enviar: boolean }
  | ({ tipo: "diferentes" } & Diferentes);
type Envio =
  | { tipo: "guardado"; em: string | null; enviado_agora: boolean }
  /** Ainda sem brutos: abrir uma peça não cria nada no Drive. */
  | { tipo: "por_comecar" }
  | ({ tipo: "diferentes" } & Diferentes);

export type EstadoNoHub =
  | { tipo: "a_ver" }
  | { tipo: "por_comecar" }
  | { tipo: "guardado"; em: string | null }
  | { tipo: "por_enviar" }
  | { tipo: "a_enviar" }
  | { tipo: "erro"; mensagem: string }
  | ({ tipo: "diferentes" } & Diferentes);

const situacao = (pecaId: string, caminho: string | null) =>
  invoke<Situacao>("hub_projecto_situacao", { pecaId, caminho });

// ── Que projecto é o de cada peça neste computador ──
const CHAVE_PECAS = "hn-estudio.corte.projectos-das-pecas"; // a Capa (F4) lê a mesma

function mapaDasPecas(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_PECAS) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}
export const projectoDaPeca = (id: string): string | null => mapaDasPecas()[id] ?? null;
export function lembrarProjectoDaPeca(id: string, caminho: string) {
  try {
    localStorage.setItem(CHAVE_PECAS, JSON.stringify({ ...mapaDasPecas(), [id]: caminho }));
  } catch {
    /* sem armazenamento: abre-se pelo «Abrir projecto…» */
  }
}
/** Uma peça verdadeira do Hub (as dos testes automáticos não têm id do Hub). */
export const ePecaDoHub = (id: string | null | undefined): id is string => !!id && /^[0-9a-f-]{36}$/i.test(id);

// ── Envio ──

/** Tempo sem mexer até enviar, e o máximo que se espera quando se edita sem parar. */
const SOSSEGO_MS = 60_000;
const NO_MAXIMO_MS = 5 * 60_000;
const REPETIR_MS = [60_000, 120_000, 300_000];

interface Ficheiro {
  pecaId: string;
  estado: EstadoNoHub;
  relogio?: ReturnType<typeof setTimeout>;
  /** Quando começou a haver mudanças por enviar. */
  desde?: number;
  falhas: number;
  emCurso?: Promise<void>;
  /** Mudou enquanto se enviava. */
  outraVez: boolean;
}
const ficheiros = new Map<string, Ficheiro>();
const ouvintes = new Set<() => void>();

function ficheiro(caminho: string, pecaId: string): Ficheiro {
  let f = ficheiros.get(caminho);
  if (!f || f.pecaId !== pecaId) {
    clearTimeout(f?.relogio);
    f = { pecaId, estado: { tipo: "a_ver" }, falhas: 0, outraVez: false };
    ficheiros.set(caminho, f);
  }
  return f;
}
function mudar(f: Ficheiro, estado: EstadoNoHub) {
  f.estado = estado;
  ouvintes.forEach((o) => o());
}
/** No ensaio ninguém compara com o Hub sozinho: do que já não se sabe não se diz nada. */
function esquecer(caminho: string) {
  ficheiros.delete(caminho);
  ouvintes.forEach((o) => o());
}
function marcar(caminho: string, f: Ficheiro, ms: number) {
  clearTimeout(f.relogio);
  if (!SOZINHO) return;
  f.relogio = setTimeout(() => {
    if (ficheiros.get(caminho) === f) void enviar(caminho, f);
  }, ms);
}

function enviar(caminho: string, f: Ficheiro, porCimaDe: string | null = null): Promise<void> {
  clearTimeout(f.relogio);
  if (f.emCurso) {
    f.outraVez = true;
    return f.emCurso;
  }
  // Com dois projectos diferentes nada sobe até se escolher.
  if (f.estado.tipo === "diferentes" && !porCimaDe) return Promise.resolve();
  const antes = f.estado;
  f.outraVez = false;
  mudar(f, { tipo: "a_enviar" });
  f.emCurso = (async () => {
    try {
      await esperarGravacao(caminho);
      const r = await invoke<Envio>("hub_projecto_enviar", { pecaId: f.pecaId, caminho, porCimaDe });
      f.falhas = 0;
      if (r.tipo === "diferentes") mudar(f, r);
      else if (r.tipo === "por_comecar") {
        f.desde = undefined;
        mudar(f, r);
      } else {
        if (porCimaDe) lembrarProjectoDaPeca(f.pecaId, caminho);
        f.desde = undefined;
        mudar(f, { tipo: "guardado", em: r.em });
      }
    } catch (e) {
      // Escolheu-se e não se conseguiu: continua por escolher (e o ecrã mostra porquê).
      if (porCimaDe && antes.tipo === "diferentes") {
        mudar(f, antes);
        throw e;
      }
      mudar(f, { tipo: "erro", mensagem: String(e) });
      marcar(caminho, f, REPETIR_MS[Math.min(f.falhas++, REPETIR_MS.length - 1)]);
    } finally {
      f.emCurso = undefined;
      if (f.outraVez && (f.estado.tipo === "guardado" || f.estado.tipo === "por_comecar")) {
        if (!SOZINHO) esquecer(caminho);
        else {
          f.desde = Date.now();
          mudar(f, { tipo: "por_enviar" });
          marcar(caminho, f, SOSSEGO_MS);
        }
      }
    }
  })();
  return f.emCurso;
}

ouvirGravacoes((caminho, p) => {
  if (!GUARDAR_NO_HUB || !ePecaDoHub(p.peca.id_hub)) return;
  if (!SOZINHO && !ficheiros.has(caminho)) return;
  const f = ficheiro(caminho, p.peca.id_hub);
  if (f.estado.tipo === "diferentes") return;
  if (f.emCurso) {
    f.outraVez = true;
    return;
  }
  if (!SOZINHO) return esquecer(caminho);
  if (p.brutos.length === 0 && (f.estado.tipo === "a_ver" || f.estado.tipo === "por_comecar")) return;
  f.desde ??= Date.now();
  if (f.estado.tipo !== "erro") mudar(f, { tipo: "por_enviar" });
  marcar(caminho, f, Math.max(0, Math.min(SOSSEGO_MS, f.desde + NO_MAXIMO_MS - Date.now())));
});

/** Ao sair do Corte: envia já o que falta (não espera; se falhar, repete-se sozinho). */
export function enviarAoSair(caminho: string, pecaId: string | null) {
  if (!SOZINHO || !ePecaDoHub(pecaId)) return;
  const f = ficheiro(caminho, pecaId);
  void esperarGravacao(caminho).then(() => {
    if (f.estado.tipo === "por_enviar" || f.estado.tipo === "erro") void enviar(caminho, f);
  });
}

/** Guarda agora e espera; falha se não ficou no Hub. */
export async function guardarJa(caminho: string, pecaId: string): Promise<void> {
  const f = ficheiro(caminho, pecaId);
  await f.emCurso;
  await enviar(caminho, f);
  if (f.estado.tipo === "erro") throw new Error(f.estado.mensagem);
  if (f.estado.tipo === "diferentes") throw new Error("Escolhe primeiro com qual dos dois projectos ficas, em cima.");
}

/** Ao abrir um projecto: vê se o do Hub é o mesmo. Se não for, o estado fica `diferentes` e o ecrã pergunta. */
export async function verificarNoHub(caminho: string, pecaId: string | null): Promise<void> {
  if (!SOZINHO || !ePecaDoHub(pecaId)) return;
  const f = ficheiro(caminho, pecaId);
  if (f.emCurso) return;
  try {
    const s = await situacao(pecaId, caminho);
    if (f.emCurso) return;
    if (s.tipo === "diferentes") {
      clearTimeout(f.relogio);
      mudar(f, s);
    } else if (s.tipo === "certo" && !s.por_enviar) {
      if (f.estado.tipo !== "por_enviar") mudar(f, { tipo: "guardado", em: s.hub.em });
    } else {
      f.desde ??= Date.now();
      if (s.tipo === "certo") mudar(f, { tipo: "por_enviar" });
      marcar(caminho, f, 5_000);
    }
  } catch (e) {
    mudar(f, { tipo: "erro", mensagem: String(e) });
    marcar(caminho, f, REPETIR_MS[0]);
  }
}

/** Ao arrancar: o que ficou por enviar da última vez (sem rede, ou o editor fechou-se logo) segue agora. */
let retomado = false;
export function retomarEnvios() {
  if (!SOZINHO || retomado) return;
  retomado = true;
  setTimeout(async () => {
    for (const [pecaId, caminho] of Object.entries(mapaDasPecas())) {
      if (!ePecaDoHub(pecaId) || ficheiros.has(caminho)) continue; // os já abertos tratam de si
      await enviar(caminho, ficheiro(caminho, pecaId)).catch(() => undefined);
    }
  }, 20_000);
}

// ── Escolher entre dois projectos ──

/** Fica com o deste computador. O do Hub continua na pasta da peça, em «Projecto». */
export function ficarComOMeu(caminho: string, pecaId: string, d: Diferentes): Promise<void> {
  return enviar(caminho, ficheiro(caminho, pecaId), d.hub.ficheiro_id);
}

/** Traz o do Hub. O deste computador fica numa cópia (`copia`), ou no próprio ficheiro se for outro projecto. */
export async function trazerDoHub(
  pecaId: string,
  ficheiroId: string,
  caminho: string | null,
): Promise<{ caminho: string; copia: string | null }> {
  if (!ABRIR_DO_HUB) throw new Error(AINDA_NAO_ABRE);
  const trazer = () =>
    invoke<{ caminho: string; copia: string | null }>("hub_projecto_trazer", { pecaId, ficheiroId, caminho });
  const t = await (caminho ? porNaFila(caminho, trazer) : trazer());
  lembrarProjectoDaPeca(pecaId, t.caminho);
  const f = ficheiro(t.caminho, pecaId);
  f.falhas = 0;
  f.desde = undefined;
  if (SOZINHO) mudar(f, { tipo: "a_ver" }); // o Corte verifica ao abrir
  else esquecer(t.caminho);
  return t;
}

/** O que há no Hub para uma peça sem projecto neste computador; `null` se nada. */
export async function noHubDaPeca(pecaId: string): Promise<NoHub | null> {
  if (!GUARDAR_NO_HUB) return null;
  const s = await situacao(pecaId, null);
  return s.tipo === "so_no_hub" ? s.hub : null;
}

// ── Versões entregues (para o ecrã Entregar, F4) ──

export interface Versao {
  numero: number;
  em: string | null;
  quem: string | null;
  /** O projecto que fez o vídeo (para `abrirVersao`). */
  ficheiro_id: string;
  video_id: string | null;
  video_nome: string | null;
}
export interface Entregue {
  numero: number;
  video: ResultadoDaSubida["ficheiro"];
  avisos: string[];
  /** Como em `ResultadoDaSubida`: repetir com `hub.gravarVideo`. */
  erro_ao_gravar: string | null;
}

/** Chamar logo que uma exportação acabe bem: é este o projecto que sobe com o vídeo, mesmo que se edite depois. */
export const guardarProjectoDaExportacao = /* só neste computador, não sobe */ (video: string, projecto: Projecto) =>
  invoke<void>("hub_guardar_exportacao", { video, projecto });

/** As versões da peça, da mais nova para a mais antiga. */
export const lerVersoes = (pecaId: string) => invoke<Versao[]>("hub_versoes", { pecaId });

/**
 * Sobe o vídeo e o projecto que o fez como a versão seguinte (progresso em `ouvirSubidas`, com o `subidaId`).
 * Só com `GUARDAR_NO_HUB` ligado. Uma peça aprovada ou publicada recusa antes de subir. Não passa a peça a «para aprovar»: isso é `hub.entregar`.
 * `projecto` só se usa se não houver o da exportação, e nesse caso vem um aviso.
 */
export const subirVersao = async (a: { subidaId: string; pecaId: string; video: string; projecto: Projecto }) => {
  if (!GUARDAR_NO_HUB) throw new Error("Guardar versões no Hub ainda está desligado.");
  return invoke<Entregue>("hub_subir_versao", a);
};

/** Uma versão antiga como cópia para editar (só com `ABRIR_DO_HUB`). Abrir com `nav.ir("corte", { ...peca, projecto: caminho })`. */
export const abrirVersao = async (pecaId: string, ficheiroId: string) => {
  if (!ABRIR_DO_HUB) throw new Error(AINDA_NAO_ABRE);
  return invoke<string>("hub_abrir_versao", { pecaId, ficheiroId });
};

// ── Para o ecrã ──

export function useEstadoNoHub(caminho: string | null): EstadoNoHub | null {
  return useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => ouvintes.delete(f);
    },
    () => (caminho ? (ficheiros.get(caminho)?.estado ?? null) : null),
  );
}

/** «22 de dezembro às 10:51» */
export const quando = (em: string | null) =>
  em && !isNaN(Date.parse(em))
    ? new Date(em).toLocaleString("pt-PT", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })
    : "sem data";

export function haQuantoTempo(em: string | null, agora = Date.now()): string {
  const t = em ? Date.parse(em) : NaN;
  if (isNaN(t)) return "";
  const s = Math.max(0, Math.round((agora - t) / 1000));
  if (s < 60) return "há menos de 1 min";
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86_400) return `há ${Math.floor(s / 3600)} h`;
  return `em ${new Date(t).toLocaleDateString("pt-PT", { day: "numeric", month: "long" })}`;
}

/** «Guardado no Hub há 3 min», ou o motivo de não estar. */
export function useTextoNoHub(caminho: string | null): { texto: string; motivo: string | null; ok: boolean; escolher?: boolean } | null {
  const estado = useEstadoNoHub(caminho);
  const [agora, setAgora] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 20_000);
    return () => clearInterval(t);
  }, []);
  switch (estado?.tipo) {
    case undefined:
    case "por_comecar":
      return null;
    case "a_ver":
      return { texto: "A ver o projecto no Hub…", motivo: null, ok: true };
    case "guardado":
      return { texto: `Guardado no Hub ${haQuantoTempo(estado.em, Math.max(agora, Date.now()))}`.trim(), motivo: null, ok: true };
    case "por_enviar":
      return { texto: "Por guardar no Hub", motivo: "Sobe sozinho quando parares de mexer um minuto, ou ao saíres do Montar.", ok: true };
    case "a_enviar":
      return { texto: "A guardar no Hub…", motivo: null, ok: true };
    case "erro":
      return { texto: "Não está no Hub", motivo: `${estado.mensagem} Está guardado neste computador${SOZINHO ? " e tenta outra vez sozinho" : ""}.`, ok: false };
    case "diferentes":
      return { texto: "Hub: falta escolheres o projecto", motivo: "O projecto do Hub é diferente deste.", ok: false, escolher: true };
  }
}
