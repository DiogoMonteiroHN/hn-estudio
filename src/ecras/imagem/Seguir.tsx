// Imagem · Seguir o assunto do plano (uma unha, uma cara, um produto, uma zona): pedir ao Rust o caminho dele
// (`imagem/seguir.rs`), e dizer ao Davi como correu. Serve os efeitos presos e a luz: o caminho é o mesmo.
import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Botao } from "../base/componentes";
import type { Clip, ImagemDoClip, Seguimento } from "../corte/projecto";
import { cursorDoVisor } from "../corte/visorEventos";
import type { NoMontar } from "../montar/contexto";
import { ASSUNTOS, assuntoDe, dadosDe, proporAssunto, type Assunto } from "./assunto";
import { caixaDesenhada, caixaNoBruto, prendeSe } from "./camadas";
import { comImagem } from "./doClip";
import type { DoClip } from "./pecas";
import { ApontarNoVisor } from "./SobreOVisor";
import { cobre, seguirDe } from "./valoresDaLuz";

type Caixa = [number, number, number, number];
/** O que mais muda ao mesmo tempo, para o «Desfazer» voltar atrás de uma vez (ligar a luz, por exemplo). */
type Mais = { nome: string; f: (caixa: Caixa) => (i: ImagemDoClip) => ImagemDoClip };
type EstadoDoSeguir =
  | { tipo: "parado" }
  | { tipo: "a_apontar"; assunto: Assunto; mais?: Mais }
  | { tipo: "a_seguir"; assunto: Assunto }
  | { tipo: "erro"; mensagem: string };

/** Segue o assunto deste plano e guarda o caminho. Acaba mesmo que se mude de plano ou de separador. */
export function useSeguir(m: NoMontar, clip: Clip, imagem: ImagemDoClip) {
  const { projecto, edicao } = m;
  const proposta = useMemo(() => proporAssunto(projecto, clip), [projecto, clip]);
  const [estado, setEstado] = useState<EstadoDoSeguir>({ tipo: "parado" });
  const vivo = useRef(true);
  useEffect(() => {
    vivo.current = true;
    return () => void (vivo.current = false);
  }, []);
  const correr = async (assunto: Assunto, caixa: Caixa, partida_ms: number, mais?: Mais) => {
    const bruto = projecto.brutos.find((b) => b.id === clip.bruto_id);
    if (!bruto) return;
    setEstado({ tipo: "a_seguir", assunto });
    try {
      const caminho = await invoke<Seguimento>("imagem_seguir", { bruto, deMs: Math.min(clip.entrada_ms, partida_ms), ateMs: Math.max(clip.saida_ms, partida_ms + 34), partidaMs: partida_ms, caixa });
      await edicao.editar(mais?.nome ?? `Seguir ${dadosDe(assunto).o}`, (p) =>
        comImagem(p, clip.id, (i) => {
          const n = { ...i, seguir: { ...caminho, assunto }, camadas: i.camadas.map((c) => (prendeSe(c.tipo) ? { ...c, segue: true } : c)) };
          return mais ? mais.f(caixa)(n) : n;
        }),
      );
      if (vivo.current) setEstado({ tipo: "parado" });
    } catch (e) {
      if (vivo.current) setEstado({ tipo: "erro", mensagem: String(e) });
    }
  };
  return {
    estado,
    proposta,
    assunto: estado.tipo === "a_apontar" || estado.tipo === "a_seguir" ? estado.assunto : assuntoDe(imagem, clip, proposta),
    apontar: (assunto: Assunto, mais?: Mais) => setEstado({ tipo: "a_apontar", assunto, mais }),
    desistir: () => setEstado({ tipo: "parado" }),
    /** Onde se carregou no vídeo, ou os dois cantos da caixa (0 a 1 do quadro), no fotograma que se está a ver. */
    aqui: (a: [number, number], b: [number, number] | null) => {
      if (estado.tipo !== "a_apontar") return;
      const c = cursorDoVisor();
      // Pela linha do tempo: com várias câmaras, o bruto do cursor é o do som.
      const ms = c?.na_linha ? Math.min(clip.saida_ms, Math.max(clip.entrada_ms, clip.entrada_ms + (c.t_ms - clip.posicao_ms) * clip.velocidade)) : clip.entrada_ms;
      const caixa = b ? caixaDesenhada(projecto, clip, a, b) : caixaNoBruto(projecto, clip, a[0], a[1], dadosDe(estado.assunto).lado);
      void correr(estado.assunto, caixa, Math.round(ms), estado.mais);
    },
    /** Falso se a IA não disse onde está. */
    pelaIa: (mais?: Mais) => {
      const { onde, assunto } = proposta;
      if (onde) void correr(assunto, onde.caixa, onde.ms, mais);
      return Boolean(onde);
    },
  };
}
export type Seguir = ReturnType<typeof useSeguir>;

/** Diz se está a seguir, onde se perdeu, e deixa escolher outro. `luz`: é a luz que depende disto. */
export function SeguirOAssunto({ m, clip, c, s, luz }: { m: NoMontar; clip: Clip; c: DoClip; s: Seguir; luz?: (a: Assunto) => Mais }) {
  const seguir = seguirDe(c.imagem, clip);
  const { largura, altura } = m.projecto.destino;
  const destino = useMemo<[number, number]>(() => [largura, altura], [largura, altura]);
  const naLinha = (ms: number) => ((clip.posicao_ms + (ms - clip.entrada_ms) / clip.velocidade) / 1000).toFixed(1).replace(".", ",");
  const perdida = seguir?.perdida_ms.filter((x) => x >= clip.entrada_ms && x < clip.saida_ms) ?? [];
  const curto = seguir !== null && !cobre(seguir, clip);
  const a = dadosDe(s.assunto);
  const maiuscula = a.o[0].toUpperCase() + a.o.slice(1);
  return (
    <div className="im-seguir">
      <label className="im-escolha">
        <span>O que se segue</span>
        <select className="campo" aria-label="O que se segue" value={a.id} disabled={s.estado.tipo === "a_seguir"}
          onChange={(e) => {
            const novo = e.target.value as Assunto;
            s.apontar(novo, luz?.(novo));
          }}>
          {ASSUNTOS.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
        </select>
      </label>
      {s.estado.tipo === "a_apontar" && <ApontarNoVisor destino={destino} frase={`Carrega ${a.id === "zona" ? "na zona" : a.no}, ou desenha uma caixa`} escolher={s.aqui} desistir={s.desistir} />}
      <p className="pequeno" role="status">
        {s.estado.tipo === "a_seguir" ? `A seguir ${a.o} neste plano…`
          : s.estado.tipo === "a_apontar" ? `Mostra no vídeo onde está ${a.id === "maos" ? "o meio das mãos" : a.o}: carrega, ou desenha uma caixa à volta. Esc desiste.`
          : seguir ? `Está a seguir ${a.o}.`
          : luz ? "Ainda não sabe o que seguir."
          : "Ainda não sabe o que seguir: fica ao centro."}
      </p>
      {perdida.length > 0 && s.estado.tipo === "parado" && (
        <p className="corte-aviso">{maiuscula}: deixou de se ver aos {perdida.map(naLinha).join(" s, ")} s. {luz ? "A luz apaga-se aí, devagar, e volta depois." : "Vê se fica bem."} Se não ficar bem, escolhe outra vez noutro momento.</p>
      )}
      {curto && s.estado.tipo === "parado" && <p className="corte-aviso">O plano cresceu e falta seguir a parte nova. Escolhe outra vez.</p>}
      {s.estado.tipo === "erro" && <p className="corte-erro" role="alert">Não consegui seguir: {s.estado.mensagem}</p>}
      <div className="corte-linha">
        <Botao disabled={s.estado.tipo === "a_seguir"} onClick={() => s.apontar(a.id)}>{seguir ? a.outro : "Escolher no vídeo"}</Botao>
      </div>
    </div>
  );
}
