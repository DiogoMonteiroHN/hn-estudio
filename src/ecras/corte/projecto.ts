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

  const gravarAgora = useCallback(async () => {
    if (!caminho || !ultimo.current || aGravar.current) return;
    aGravar.current = true;
    sujo.current = false;
    setEstado({ tipo: "a_gravar" });
    const enviado = ultimo.current;
    try {
      const gravado = await projectoGravar(caminho, enviado);
      // Só a revisão e a hora vêm do disco; o resto pode ter mudado enquanto se gravava.
      const actual = ultimo.current!;
      const novo = { ...actual, revisao: gravado.revisao, gravado_em: gravado.gravado_em };
      ultimo.current = novo;
      setProjecto(novo);
      setEstado({ tipo: "gravado", em: new Date() });
    } catch (e) {
      sujo.current = true;
      setEstado({ tipo: "erro", mensagem: String(e) });
    } finally {
      aGravar.current = false;
    }
  }, [caminho]);

  useEffect(() => {
    const t = setInterval(() => {
      if (sujo.current && !aGravar.current) void gravarAgora();
    }, 1500);
    return () => {
      clearInterval(t);
      // Ao sair do ecrã (ex.: para a Capa), grava o que ficou por gravar — senão perdia-se.
      if (sujo.current && caminho && ultimo.current) {
        sujo.current = false;
        void projectoGravar(caminho, ultimo.current).catch(() => undefined);
      }
    };
  }, [gravarAgora, caminho]);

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
