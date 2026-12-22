// Tipos do projecto do HN Estúdio (espelho de `src-tauri/src/projecto/modelo.rs`; documentado em docs/projecto.md).
// Quem mexer no formato muda os dois sítios e o documento no mesmo commit.
import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";

export const FORMATO = "hn-estudio-projecto";
export const VERSAO = 1;

export interface Projecto {
  formato: typeof FORMATO;
  versao: number;
  id: string;
  criado_em: string;
  gravado_em: string;
  revisao: number;
  peca: Peca;
  destino: Destino;
  brutos: Bruto[];
  linha_do_tempo: LinhaDoTempo;
  corte: Corte;
  legendas: Legendas;
  capa: Capa | null;
}

export interface Peca {
  id_hub: string | null;
  titulo: string;
  marca: string | null;
  drive_pasta_id: string | null;
}

export interface Destino {
  codigo: string;
  nome: string;
  largura: number;
  altura: number;
  fps: number;
  codec_video: string;
  volume_lufs: number;
  pico_real_dbtp: number;
}

export interface Bruto {
  id: string;
  nome: string;
  original: { caminho: string; disco: string | null; tamanho_bytes: number; modificado_em: string | null };
  comprimido: {
    caminho: string | null;
    drive_id: string | null;
    largura: number | null;
    altura: number | null;
  } | null;
  media: Media;
  claquete: { cena: string | null; take: number | null; plano: string | null } | null;
  /** Silêncio da sala no início do bruto (amostra de ruído, F2), em ms do bruto. */
  ruido_da_sala: { inicio_ms: number; fim_ms: number } | null;
}

export interface Media {
  duracao_ms: number;
  largura: number | null;
  altura: number | null;
  fps_num: number | null;
  fps_den: number | null;
  codec_video: string | null;
  bits: number | null;
  rotacao: number;
  cor: { curva: string | null; gamut: string | null; fonte: string | null };
  audio: { canais: number; taxa_hz: number; codec: string | null } | null;
}

export interface LinhaDoTempo {
  faixas: Faixa[];
}

export interface Faixa {
  id: string;
  tipo: "video" | "audio";
  nome: string;
  clips: Clip[];
  mudo: boolean;
  /** Faixa de música (só em faixas de áudio; sem clips, toca desde o início). */
  musica?: Musica | null;
}

/** Música de uma faixa de áudio (src-tauri/src/projecto/modelo.rs · corte/musica.rs). */
export interface Musica {
  caminho: string;
  nome: string;
  duracao_ms: number;
  inicio_no_ficheiro_ms: number;
  /** volume em relação à voz, dB (por omissão −10; nunca acima de 0) */
  volume_db: number;
  /** entrada suave, ms (1000) */
  entrada_ms: number;
  /** saída suave, ms (2000) */
  saida_ms: number;
  /** quanto baixa debaixo da voz, dB aproximados (12) */
  baixar_db: number;
}

export interface Clip {
  id: string;
  bruto_id: string;
  entrada_ms: number;
  saida_ms: number;
  posicao_ms: number;
  velocidade: number;
}

export interface Palavra {
  texto: string;
  inicio_ms: number;
  fim_ms: number;
  confianca: number | null;
}

export interface Corte {
  transcricoes: {
    bruto_id: string;
    motor: string;
    lingua: string | null;
    palavras: Palavra[];
    silencios_ms: [number, number][];
    claude: {
      modelo: string;
      takes: { inicio_ms: number; fim_ms: number; motivo: string }[];
      inicios_legenda_ms: number[];
      correccoes: number;
      alteracoes: { inicio_ms: number; antes: string; depois: string }[];
    } | null;
  }[];
  sugestoes: Sugestao[];
}

export interface Sugestao {
  id: string;
  tipo: "pausa" | "take_repetido";
  bruto_id: string;
  inicio_ms: number;
  fim_ms: number;
  motivo: string;
  estado: "pendente" | "aceite" | "recusada";
}

export interface EstiloLegendas {
  letra: string;
  tamanho_px: number;
  cor: string;
  cor_destaque: string;
  cor_contorno: string;
  margem_fundo_pct: number;
  max_palavras: number;
  maiusculas: boolean;
}

export interface Legendas {
  estilo: EstiloLegendas;
  blocos: { inicio_ms: number; fim_ms: number; texto: string; palavras: Palavra[] }[];
}

export interface Capa {
  tempo_ms: number | null;
  imagem: string | null;
  titulo: string | null;
}

export const projectoNovo = (titulo: string, destino?: Destino) =>
  invoke<Projecto>("projecto_novo", { titulo, destino: destino ?? null });
export const projectoAbrir = (caminho: string) => invoke<Projecto>("projecto_abrir", { caminho });
export const projectoGravar = (caminho: string, projecto: Projecto) =>
  invoke<Projecto>("projecto_gravar", { caminho, projecto });
export const projectoCaminhoPorOmissao = (id: string) =>
  invoke<string>("projecto_caminho_por_omissao", { id });

export type EstadoGravacao =
  | { tipo: "gravado"; em: Date }
  | { tipo: "a_gravar" }
  | { tipo: "por_gravar" }
  | { tipo: "erro"; mensagem: string };

// Gravações pendentes por ficheiro, partilhadas por todos os ecrãs: cada uma espera pela anterior do mesmo
// ficheiro. Vivem fora do `useProjecto` porque a gravação ao sair de um ecrã acaba depois de ele desaparecer.
const pendentes = new Map<string, Promise<void>>();

function porNaFila<T>(caminho: string, gravar: () => Promise<T>): Promise<T> {
  const p = (pendentes.get(caminho) ?? Promise.resolve()).then(gravar);
  const fim: Promise<void> = p.then(
    () => undefined,
    () => undefined,
  );
  pendentes.set(caminho, fim);
  void fim.then(() => {
    if (pendentes.get(caminho) === fim) pendentes.delete(caminho);
  });
  return p;
}

/**
 * Espera que acabem as gravações pendentes deste ficheiro (nunca falha; o erro é de quem gravou).
 * Chamar SEMPRE antes de abrir o projecto do disco ou de lhe escrever por outro caminho (ex.: `capa_guardar`).
 */
export async function esperarGravacao(caminho: string): Promise<void> {
  for (let p = pendentes.get(caminho); p; p = pendentes.get(caminho)) await p;
}

/**
 * Projecto com gravação automática: cada alteração grava ~1,5 s depois da última (e nunca duas ao mesmo tempo).
 * `alterar` recebe uma função que devolve o projecto novo.
 */
export function useProjecto(caminho: string | null, inicial: Projecto | null) {
  const [projecto, setProjecto] = useState<Projecto | null>(inicial);
  const [estado, setEstado] = useState<EstadoGravacao>({ tipo: "por_gravar" });
  const sujo = useRef(false);
  const aGravar = useRef(false);
  const ultimo = useRef<Projecto | null>(inicial);

  useEffect(() => {
    setProjecto(inicial);
    ultimo.current = inicial;
    // Um projecto aberto do disco já está gravado; um novo (revisão 0) ainda não.
    if (inicial && inicial.revisao > 0) {
      const em = new Date(inicial.gravado_em);
      setEstado({ tipo: "gravado", em: isNaN(em.getTime()) ? new Date() : em });
    } else {
      setEstado({ tipo: "por_gravar" });
    }
  }, [inicial]);

  // As gravações fazem fila: cada uma espera pela anterior e usa a revisão que ela devolveu.
  // Sem isto, uma alteração feita durante uma gravação e logo seguida de sair do ecrã gravava com a
  // revisão antiga, o disco recusava («mais recente») e a alteração perdia-se sem aviso.
  /**
   * Última revisão que ESTE ecrã gravou, por ficheiro. Não é partilhada entre ecrãs: um ecrã com uma cópia antiga
   * tem de continuar a ser recusado pelo disco, senão passava por cima do trabalho mais novo.
   */
  const revisoes = useRef<Record<string, { revisao: number; gravado_em: string }>>({});
  const caminhoActual = useRef(caminho);
  caminhoActual.current = caminho;

  /** Grava `p` em `c`, com a revisão mais recente que este ecrã já gravou nesse ficheiro. */
  const gravarEm = useCallback(async (c: string, p: Projecto) => {
    const conhecida = revisoes.current[c];
    const enviar = conhecida && conhecida.revisao > p.revisao ? { ...p, ...conhecida } : p;
    const g = await projectoGravar(c, enviar);
    revisoes.current[c] = { revisao: g.revisao, gravado_em: g.gravado_em };
    return g;
  }, []);

  const gravarUmaVez = useCallback(async () => {
    const c = caminho;
    if (!c || !ultimo.current || caminhoActual.current !== c) return;
    aGravar.current = true;
    sujo.current = false;
    setEstado({ tipo: "a_gravar" });
    try {
      const gravado = await gravarEm(c, ultimo.current);
      // Só a revisão e a hora vêm do disco; o resto pode ter mudado enquanto se gravava.
      if (caminhoActual.current === c && ultimo.current) {
        const novo = { ...ultimo.current, revisao: gravado.revisao, gravado_em: gravado.gravado_em };
        ultimo.current = novo;
        setProjecto(novo);
        setEstado(sujo.current ? { tipo: "por_gravar" } : { tipo: "gravado", em: new Date() });
      }
    } catch (e) {
      sujo.current = true;
      setEstado({ tipo: "erro", mensagem: String(e) });
      console.error("Projecto não gravou:", e);
    } finally {
      aGravar.current = false;
    }
  }, [caminho, gravarEm]);

  /** Grava agora, depois da gravação que estiver a decorrer (nunca duas ao mesmo tempo). */
  const gravarAgora = useCallback(() => {
    return caminho ? porNaFila(caminho, gravarUmaVez) : Promise.resolve();
  }, [caminho, gravarUmaVez]);

  useEffect(() => {
    const t = setInterval(() => {
      if (sujo.current && !aGravar.current) void gravarAgora();
    }, 1500);
    return () => {
      clearInterval(t);
      // Ao sair do ecrã (ex.: para a Capa) ou ao trocar de projecto: grava o que ficou por gravar, DEPOIS da
      // gravação em curso e com a revisão que ela devolver. Guarda-se já o caminho e o projecto deste momento.
      if (sujo.current && caminho && ultimo.current) {
        sujo.current = false;
        const c = caminho;
        const p = ultimo.current;
        porNaFila(c, () => gravarEm(c, p)).catch((e) => console.error("Projecto não gravou ao sair do ecrã:", e));
      }
    };
  }, [gravarAgora, gravarEm, caminho]);

  const alterar = useCallback((f: (p: Projecto) => Projecto) => {
    if (!ultimo.current) return;
    const novo = f(ultimo.current);
    ultimo.current = novo;
    sujo.current = true;
    setEstado({ tipo: "por_gravar" });
    setProjecto(novo);
  }, []);

  return { projecto, alterar, estado, gravarAgora };
}
