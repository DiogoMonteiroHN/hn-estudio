// Imagem · Seguir a unha: pedir ao Rust o caminho dela num plano (`imagem/seguir.rs`), e dizer ao Davi como correu. Serve os
// efeitos presos à unha e a luz: o caminho é o mesmo.
import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Botao } from "../base/componentes";
import type { Clip, ImagemDoClip, Seguimento } from "../corte/projecto";
import { cursorDoVisor } from "../corte/visorEventos";
import type { NoMontar } from "../montar/contexto";
import { caixaNoBruto, focoDaIa, prendeSe } from "./camadas";
import { comImagem } from "./doClip";
import { cobre, seguirDe } from "./valoresDaLuz";
import type { DoClip } from "./pecas";
import { ApontarNoVisor } from "./SobreOVisor";

type Mais = { nome: string; f: (i: ImagemDoClip) => ImagemDoClip };
type EstadoDoSeguir = { tipo: "parado" } | { tipo: "a_apontar" } | { tipo: "a_seguir" } | { tipo: "erro"; mensagem: string };

/** Segue a unha neste plano e guarda o caminho. Acaba mesmo que se mude de plano ou de separador. */
export function useSeguir(m: NoMontar, clip: Clip) {
  const { projecto, edicao } = m;
  const [estado, setEstado] = useState<EstadoDoSeguir>({ tipo: "parado" });
  const vivo = useRef(true);
  useEffect(() => {
    vivo.current = true;
    return () => void (vivo.current = false);
  }, []);
  /** O que mais muda ao mesmo tempo, para o «Desfazer» voltar atrás de uma vez (ligar a luz, por exemplo). */
  const comEla = useRef<Mais | undefined>(undefined);
  const correr = async (caixa: [number, number, number, number], partida_ms: number) => {
    const mais = comEla.current;
    const bruto = projecto.brutos.find((b) => b.id === clip.bruto_id);
    if (!bruto) return;
    setEstado({ tipo: "a_seguir" });
    try {
      const seguir = await invoke<Seguimento>("imagem_seguir", { bruto, deMs: Math.min(clip.entrada_ms, partida_ms), ateMs: Math.max(clip.saida_ms, partida_ms + 34), partidaMs: partida_ms, caixa });
      await edicao.editar(mais?.nome ?? "Seguir a unha", (p) =>
        comImagem(p, clip.id, (i) => {
          const n = { ...i, seguir, camadas: i.camadas.map((c) => (prendeSe(c.tipo) ? { ...c, segue: true } : c)) };
          return mais ? mais.f(n) : n;
        }),
      );
      if (vivo.current) setEstado({ tipo: "parado" });
    } catch (e) {
      if (vivo.current) setEstado({ tipo: "erro", mensagem: String(e) });
    }
  };
  return {
    estado,
    apontar: (mais?: Mais) => {
      comEla.current = mais;
      setEstado({ tipo: "a_apontar" });
    },
    desistir: () => setEstado({ tipo: "parado" }),
    /** Onde se carregou no vídeo (0 a 1 do quadro), no fotograma que se está a ver. */
    aqui: (x: number, y: number) => {
      const c = cursorDoVisor();
      const ms = c?.bruto_id === clip.bruto_id ? Math.min(clip.saida_ms, Math.max(clip.entrada_ms, c.no_bruto_ms)) : clip.entrada_ms;
      void correr(caixaNoBruto(projecto, clip, x, y), Math.round(ms));
    },
    pelaIa: (mais?: Mais) => {
      comEla.current = mais;
      const f = focoDaIa(projecto, clip);
      if (f) void correr(f.caixa, f.ms);
      return Boolean(f);
    },
  };
}
export type Seguir = ReturnType<typeof useSeguir>;

/** Diz se está a seguir, onde se perdeu, e deixa escolher outra unha. `luz`: é a luz que depende disto. */
export function SeguirAUnha({ m, clip, c, s, luz }: { m: NoMontar; clip: Clip; c: DoClip; s: Seguir; luz?: boolean }) {
  const seguir = seguirDe(c.imagem, clip);
  const { largura, altura } = m.projecto.destino;
  const destino = useMemo<[number, number]>(() => [largura, altura], [largura, altura]);
  const naLinha = (ms: number) => ((clip.posicao_ms + (ms - clip.entrada_ms) / clip.velocidade) / 1000).toFixed(1).replace(".", ",");
  const perdida = seguir?.perdida_ms.filter((x) => x >= clip.entrada_ms && x < clip.saida_ms) ?? [];
  const curto = seguir !== null && !cobre(seguir, clip);
  return (
    <div className="im-seguir">
      {s.estado.tipo === "a_apontar" && <ApontarNoVisor destino={destino} frase="Carrega em cima da unha" escolher={s.aqui} desistir={s.desistir} />}
      <p className="pequeno" role="status">
        {s.estado.tipo === "a_seguir" ? "A seguir a unha neste plano…"
          : s.estado.tipo === "a_apontar" ? "Carrega na unha, no vídeo. Esc desiste."
          : seguir ? "Está a seguir a unha."
          : luz ? "Ainda não sabe onde está a unha."
          : "Ainda não sabe onde está a unha: fica ao centro."}
      </p>
      {perdida.length > 0 && s.estado.tipo === "parado" && (
        <p className="corte-aviso">Deixou de ver a unha aos {perdida.map(naLinha).join(" s, ")} s. {luz ? "A luz apaga-se aí, devagar, e volta com ela." : "Vê se fica bem."} Se não ficar bem, escolhe-a outra vez noutro momento.</p>
      )}
      {curto && s.estado.tipo === "parado" && <p className="corte-aviso">O plano cresceu e falta seguir a unha na parte nova. Escolhe-a outra vez.</p>}
      {s.estado.tipo === "erro" && <p className="corte-erro" role="alert">Não consegui seguir: {s.estado.mensagem}</p>}
      <div className="corte-linha">
        <Botao disabled={s.estado.tipo === "a_seguir"} onClick={() => s.apontar()}>{seguir ? "Escolher outra unha" : "Escolher a unha no vídeo"}</Botao>
      </div>
    </div>
  );
}
