// F3 · Dados do Hub para o Início (e para quem precisar da peça: Corte, Entregar, Capa).
//
// Tudo passa pela parte Rust (`src-tauri/src/hub`): a sessão fica lá e no cofre do sistema,
// nunca no ecrã. O ecrã só chama os comandos abaixo.
//
// O que cada coisa é no Hub (nada novo foi criado no Hub — regra 15):
// - fila            = `marketing_as_minhas_pecas()` + marca/destino/pasta + roteiro + última nota
// - «em edição»     = o cronómetro da peça no Hub aberto (o mesmo do botão ▶ do cartão)
// - «para aprovar»  = `marketing_entregar_a_minha_peca` (a aprovação continua no Hub)
// - Drive da peça   = `google-drive-find-or-create-folder` + `google-drive-upload` do Hub
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { mudarLinguaDaConta } from "../../lingua/lingua";
import { listen } from "@tauri-apps/api/event";

export type QuemEntrou = {
  utilizador_id: string;
  email: string;
  nome: string | null;
  /** A língua da conta no Hub (`profiles.idioma`); `null` se nunca a escolheu; sem valor se não se conseguiu ler. */
  idioma?: string | null;
};

export type EstadoNoEditor =
  | "por_fazer"
  | "em_edicao"
  | "para_aprovar"
  | "alteracoes_pedidas"
  | "aprovado"
  | "publicado"
  | "rejeitado"
  | "cancelado"
  | "desconhecido";

export const NOME_DO_ESTADO: Record<EstadoNoEditor, string> = {
  por_fazer: "Por fazer",
  em_edicao: "Em edição",
  para_aprovar: "Para aprovar",
  alteracoes_pedidas: "Alterações pedidas",
  aprovado: "Aprovado",
  publicado: "Publicado",
  rejeitado: "Rejeitado",
  cancelado: "Cancelado",
  desconhecido: "Estado desconhecido",
};

export type PecaNaFila = {
  id: string;
  titulo: string;
  tipo: string | null;
  tipo_codigo: string | null;
  /** Reels, stories ou vídeo — as peças que se editam no HN Estúdio. */
  e_video: boolean;
  briefing: string | null;
  roteiro: string | null;
  referencia: string | null;
  /** Código da marca (`marketing_marcas.codigo`). */
  marca: string | null;
  /** `peca` (gravada na peça), `contas` (das contas onde sai), `escolhida` (pelo Davi no editor) ou null. */
  marca_de_onde: "peca" | "contas" | "escolhida" | null;
  /** Contas de marcas diferentes: o Davi escolhe uma (fica só no editor). */
  marcas_possiveis: string[];
  /** «Para onde vai» da peça no Hub (ex.: `redes_sociais`). */
  destino: string | null;
  redes: string[];
  website: string | null;
  contas: string[];
  /** AAAA-MM-DD */
  prazo: string | null;
  prazo_nota: string | null;
  pedida_por: string | null;
  lancamento: string | null;
  estado_no_hub: string;
  estado: EstadoNoEditor;
  /** Última nota quando há alterações pedidas. Só texto: o Hub não guarda o tempo do vídeo. */
  nota: string | null;
  /** Texto de cada publicação (uma por conta), do calendário do Hub. Hashtags dentro do texto. */
  textos_da_publicacao: TextoDaPublicacao[];
  /** Tempo de edição contado pelo cronómetro da peça no Hub, em segundos. */
  tempo_de_edicao_segundos: number;
  pasta_do_drive_id: string | null;
  pasta_do_drive_url: string | null;
};

export type TextoDaPublicacao = {
  /** Código da conta (ex.: `hn_pt`). */
  conta: string;
  legenda: string | null;
  hashtags: string[];
  /** HH:MM:SS */
  hora: string | null;
  redes: string[];
};

export type EstadoDaPeca = {
  peca_id: string;
  estado_no_hub: string;
  estado: EstadoNoEditor;
  nota: string | null;
  nota_em: string | null;
  em_edicao_desde: string | null;
};

export type PastaDaPeca = { id: string; url: string | null; criada_agora: boolean };

/** `capa`: imagem da capa, vai para a pasta da peça mas nunca passa a ser a arte (num reels sai o vídeo). */
export type TipoDeFicheiro = "bruto" | "projecto" | "final" | "capa";

export type ResultadoDaSubida = {
  ficheiro: {
    fileId: string;
    fileName: string | null;
    fileUrl: string | null;
    mimeType: string | null;
    size: number | null;
  };
  pasta: PastaDaPeca;
  passou_a_arte_da_peca: boolean;
  /** O ficheiro está no Drive mas não ficou na peça: repetir só isso com `hub.gravarVideo(pecaId, ficheiro)`. */
  erro_ao_gravar: string | null;
};

export type ResultadoDoTeste = {
  tamanho_mb: number;
  ok: boolean;
  segundos: number;
  mb_por_segundo: number | null;
  erro: string | null;
  foi_para_o_lixo: boolean;
};

export type ProgressoDaSubida = {
  subida_id: string;
  enviados: number;
  total: number;
  /** Só nas subidas grandes, depois do primeiro bocado. */
  segundos_restantes: number | null;
};

/** «faltam cerca de 12 min» */
export function quantoFalta(s: number | null | undefined): string | null {
  if (s == null) return null;
  if (s < 60) return "falta menos de 1 min";
  const m = Math.round(s / 60);
  if (m < 60) return m === 1 ? "falta cerca de 1 min" : `faltam cerca de ${m} min`;
  const h = Math.floor(m / 60);
  return `faltam cerca de ${h} h${m % 60 ? ` ${m % 60} min` : ""}`;
}

/** O Hub no navegador. A peça abre na janela dela no Quadro de Marketing (rota do Hub, lida a 22/12/2026). */
export const HUB_NO_NAVEGADOR = "https://hub.hnhitnails.com";
export const pecaNoHub = (id: string) =>
  `${HUB_NO_NAVEGADOR}/marketing?vista=quadro&peca=${encodeURIComponent(id)}`;

// ---- Comandos ----
export const hub = {
  entrar: (email: string, palavraPasse: string) =>
    invoke<QuemEntrou>("hub_entrar", { email, palavraPasse }),
  retomarSessao: () => invoke<QuemEntrou | null>("hub_retomar_sessao"),
  sair: () => invoke<void>("hub_sair"),
  quemEntrou: () => invoke<QuemEntrou>("hub_quem_entrou"),
  fila: () => invoke<PecaNaFila[]>("hub_fila"),
  estadoDaPeca: (pecaId: string) => invoke<EstadoDaPeca>("hub_estado_da_peca", { pecaId }),
  comecarEdicao: (pecaId: string) => invoke<EstadoDaPeca>("hub_comecar_edicao", { pecaId }),
  pararEdicao: (pecaId: string) => invoke<EstadoDaPeca>("hub_parar_edicao", { pecaId }),
  entregar: (pecaId: string) => invoke<EstadoDaPeca>("hub_entregar", { pecaId }),
  pastaDaPeca: (pecaId: string) => invoke<PastaDaPeca>("hub_pasta_da_peca", { pecaId }),
  subirParaAPeca: (a: {
    subidaId: string;
    pecaId: string;
    caminho: string;
    tipo: TipoDeFicheiro;
    nome?: string;
  }) => invoke<ResultadoDaSubida>("hub_subir_para_a_peca", a),
  /** Repete só a gravação na peça, sem subir outra vez. Devolve se passou a ser o vídeo da peça. */
  gravarVideo: (pecaId: string, ficheiro: ResultadoDaSubida["ficheiro"]) =>
    invoke<boolean>("hub_gravar_video", { pecaId, ficheiro }),
  /** Só tem efeito nas subidas grandes; o que já subiu perde-se. */
  cancelarSubida: (subidaId: string) => invoke<void>("hub_subida_cancelar", { subidaId }),
  testarSubida: (subidaId: string, tamanhosMb: number[]) =>
    invoke<ResultadoDoTeste[]>("hub_testar_subida", { subidaId, tamanhosMb }),
};

/** O maior ficheiro que deve caber num pedido ao Hub, à velocidade medida (20% de folga). */
export function maiorQueCabe(mbPorSegundo: number, limiteSegundos: number): number {
  return Math.max(0, Math.floor(mbPorSegundo * limiteSegundos * 0.8));
}

/** Ouve o progresso das subidas. Devolve a função para deixar de ouvir. */
export function ouvirSubidas(fn: (p: ProgressoDaSubida) => void): Promise<() => void> {
  return listen<ProgressoDaSubida>("hub://subida", (e) => fn(e.payload));
}

function mensagem(e: unknown): string {
  return typeof e === "string" ? e : e instanceof Error ? e.message : "Erro desconhecido.";
}

// ---- Hooks ----

// A sessão é UMA para o editor todo (todos os ecrãs mostram a mesma ligação).
type EstadoDaSessao = {
  quem: QuemEntrou | null;
  aVerificar: boolean;
  erro: string | null;
  /** Ao abrir não houve rede: a sessão guardada continua e tenta-se outra vez sozinho. */
  semRede: boolean;
};
let estadoDaSessao: EstadoDaSessao = { quem: null, aVerificar: true, erro: null, semRede: false };
let semFila = false; // a última leitura da fila falhou (rede ou Hub)
const ouvintes = new Set<() => void>();
let retomada: Promise<void> | null = null;

function mudarSessao(m: Partial<EstadoDaSessao>) {
  estadoDaSessao = { ...estadoDaSessao, ...m };
  if (m.quem?.idioma !== undefined) mudarLinguaDaConta(m.quem.idioma);
  ouvintes.forEach((f) => f());
}

function retomarUmaVez() {
  if (!retomada) {
    retomada = hub
      .retomarSessao()
      .then((quem) => mudarSessao({ quem, aVerificar: false, erro: null, semRede: false }))
      .catch((e) => {
        // Sem rede ao abrir: a sessão continua guardada; tenta outra vez daqui a 30 s.
        mudarSessao({ erro: mensagem(e), aVerificar: false, semRede: true });
        setTimeout(() => {
          retomada = null;
          if (!estadoDaSessao.quem) retomarUmaVez();
        }, 30_000);
      });
  }
}

function useLojaDaSessao(): EstadoDaSessao {
  const [, forcar] = useState(0);
  useEffect(() => {
    const f = () => forcar((n) => n + 1);
    ouvintes.add(f);
    retomarUmaVez();
    return () => {
      ouvintes.delete(f);
    };
  }, []);
  return estadoDaSessao;
}

/** A sessão do Hub: retoma sozinha ao abrir o editor (chave no cofre do sistema), entra e sai. */
export function useSessaoDoHub() {
  const { quem, aVerificar, erro, semRede } = useLojaDaSessao();

  const entrar = useCallback(async (email: string, palavraPasse: string) => {
    mudarSessao({ erro: null });
    try {
      mudarSessao({ quem: await hub.entrar(email, palavraPasse), semRede: false });
      return true;
    } catch (e) {
      mudarSessao({ erro: mensagem(e) });
      return false;
    }
  }, []);

  const sair = useCallback(async () => {
    await hub.sair().catch(() => undefined);
    semFila = false;
    mudarLinguaDaConta(null);
    mudarSessao({ quem: null });
  }, []);

  return { quem, aVerificar, erro, semRede, entrar, sair };
}

/** O estado da ligação para o cabeçalho de todos os ecrãs (`LigacaoHub` da base). */
export function useEstadoDaLigacao(): "por_ligar" | "a_ligar" | "ligado" | "sem_rede" {
  const { quem, aVerificar, semRede } = useLojaDaSessao();
  if (aVerificar) return "a_ligar";
  if (!quem) return semRede ? "sem_rede" : "por_ligar";
  return semFila ? "sem_rede" : "ligado";
}

// A marca escolhida pelo Davi quando as contas da peça são de marcas diferentes.
// Fica só neste computador (não muda a peça no Hub).
const CHAVE_DAS_MARCAS = "hn-estudio:marca-escolhida";

function marcasEscolhidas(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_DAS_MARCAS) ?? "{}");
  } catch {
    return {};
  }
}

export function escolherMarca(pecaId: string, codigo: string) {
  try {
    localStorage.setItem(CHAVE_DAS_MARCAS, JSON.stringify({ ...marcasEscolhidas(), [pecaId]: codigo }));
  } catch {
    /* sem armazenamento: a escolha dura até fechar */
  }
}

/** Aplica as escolhas do Davi às peças com várias marcas possíveis. */
export function aplicarMarcasEscolhidas(pecas: PecaNaFila[]): PecaNaFila[] {
  const escolhas = marcasEscolhidas();
  return pecas.map((p) => {
    const e = escolhas[p.id];
    return !p.marca && e && p.marcas_possiveis.includes(e) ? { ...p, marca: e, marca_de_onde: "escolhida" } : p;
  });
}

/** A fila de quem entrou, por prazo. Actualiza a cada 2 minutos (estado vindo do Hub). */
export function useFilaDoHub(ligado: boolean) {
  const [pecas, setPecas] = useState<PecaNaFila[]>([]);
  const [aCarregar, setACarregar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [lidaEm, setLidaEm] = useState<Date | null>(null);
  const emCurso = useRef(false);

  const recarregar = useCallback(async () => {
    if (!ligado || emCurso.current) return;
    emCurso.current = true;
    setACarregar(true);
    try {
      setPecas(aplicarMarcasEscolhidas(await hub.fila()));
      setErro(null);
      if (semFila) {
        semFila = false;
        mudarSessao({});
      }
      setLidaEm(new Date());
    } catch (e) {
      const m = mensagem(e);
      setErro(m);
      if (m.includes("expirou")) {
        mudarSessao({ quem: null, erro: m });
      } else if (!semFila) {
        semFila = true;
        mudarSessao({});
      }
    } finally {
      emCurso.current = false;
      setACarregar(false);
    }
  }, [ligado]);

  useEffect(() => {
    if (!ligado) {
      setPecas([]);
      return;
    }
    recarregar();
    const t = setInterval(recarregar, 120_000);
    return () => clearInterval(t);
  }, [ligado, recarregar]);

  return { pecas, aCarregar, erro, lidaEm, recarregar };
}

/** «2 h 40 min», «12 min», «0 min». */
export function textoDoTempo(segundos: number): string {
  const m = Math.round(Math.max(0, segundos) / 60);
  const h = Math.floor(m / 60);
  return h > 0 ? `${h} h ${m % 60} min` : `${m} min`;
}

/** Prazo em palavras: «hoje», «amanhã», «atrasada 2 dias», «23/12». */
export function prazoEmPalavras(prazo: string | null, hoje = new Date()): string {
  if (!prazo) return "sem prazo";
  const [a, m, d] = prazo.split("-").map(Number);
  if (!a || !m || !d) return prazo;
  const alvo = Date.UTC(a, m - 1, d);
  const h = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  const dias = Math.round((alvo - h) / 86_400_000);
  if (dias === 0) return "hoje";
  if (dias === 1) return "amanhã";
  if (dias < 0) return dias === -1 ? "atrasada 1 dia" : `atrasada ${-dias} dias`;
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
}
