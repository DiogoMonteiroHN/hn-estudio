// Montar, no fim do clique: o que a IA apontou no vídeo acabado, cada coisa com o momento, ou o botão para ela o ver quando ninguém o viu.
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Botao } from "../base/componentes";
import { duracao } from "../corte/api";
import { clipsDeVideo } from "../corte/edicao";
import { naoSeTroca } from "../corte/noMesmoSitio";
import { moverCursorDoVisor } from "../corte/visorEventos";
import type { NoMontar } from "../montar/contexto";
import { iaVerAcabadoCusto } from "./api";
import { useDisponivel } from "./disponivel";
import { OutrosPlanos } from "./OutroPlano";
import { dolares } from "./planos";
import { useAVer, verAgora } from "./verOAcabado";
import { aceitar, corrigidos, type Juizo } from "./visto";
import "./ia.css";

export function VistoNoFim({ projecto, caminho, alterar, edicao, juizo, mudarAEditar }: NoMontar & { juizo: Juizo; mudarAEditar: (sim: boolean) => void }) {
  const { aVer, custou, falhou } = useAVer(projecto.id);
  const [aTrocar, setATrocar] = useState<string | null>(null);
  // Trocado o plano, a pergunta dele sai do ecrã: o que se fez, e o que convém saber, diz-se cá.
  const [ditas, setDitas] = useState<string[]>([]);
  if (aVer) return <AVer />;
  const feitos = corrigidos(projecto);
  return (
    <>
      {juizo.porDecidir.length > 0 && (
        <section className="cartao corte-pilha" aria-label="O que falta decidir">
          {juizo.porDecidir.map(({ d, clip_id, aos_ms }) => {
            const clip = clipsDeVideo(projecto).find((c) => c.id === clip_id);
            // Uma frase errada muda-se no texto, e não trocando o plano.
            const troca = clip && !["frase", "por_medir"].includes(d.tipo) && !naoSeTroca(projecto, clip) ? clip : null;
            const abrir = () => { mudarAEditar(true); setTimeout(() => moverCursorDoVisor(aos_ms)); };
            return (
              <div key={d.id} className="ia-pergunta" role="group" aria-label={d.o_que}>
                <b>{d.o_que}</b>
                <span className="corte-linha">
                  <Botao onClick={() => moverCursorDoVisor(aos_ms)}>Ver aos {duracao(aos_ms)}</Botao>
                  {troca && <Botao aria-expanded={aTrocar === d.id} onClick={() => { setATrocar(aTrocar === d.id ? null : d.id); moverCursorDoVisor(aos_ms); }}>Trocar o plano</Botao>}
                  <Botao title="Abre as ferramentas neste plano, para o mudares ou cortares" onClick={abrir}>Mudar</Botao>
                  <Botao variante="fantasma" title="Não volta a aparecer" onClick={() => alterar((p) => aceitar(p, [d.id]))}>Está bom assim</Botao>
                </span>
                {troca && aTrocar === d.id && (
                  <OutrosPlanos projecto={projecto} caminho={caminho} edicao={edicao} clip={troca} aoTrocar={setDitas} mau={{ aos_ms, dura_ms: d.imagem ? d.imagem.fim_ms - d.imagem.inicio_ms : 0 }} />
                )}
              </div>
            );
          })}
        </section>
      )}
      {ditas.length > 0 && <div role="status">{ditas.map((x, i) => <p key={x} className={i > 0 ? "corte-aviso" : "mut pequeno sem-margem"}>{x}</p>)}</div>}
      {falhou && juizo.so && <p className="corte-erro" role="alert">A IA não o chegou a ver: {falhou}.</p>}
      {juizo.estado === "nao_visto" && <VerAgora projecto={projecto} caminho={caminho} juizo={juizo} />}
      {feitos.length > 0 && juizo.estado !== "nao_visto" && (
        <p className="mut pequeno sem-margem">A IA viu-o e corrigiu sozinha: {feitos.map((d) => d.o_que.toLocaleLowerCase("pt-PT")).join("; ")}. «Desfazer» volta atrás.</p>
      )}
      {custou !== null && <p className="mut pequeno sem-margem" role="status">Ver custou {dolares(custou)}.</p>}
    </>
  );
}

function VerAgora({ projecto, caminho, juizo: { porque, so } }: Pick<NoMontar, "projecto" | "caminho"> & { juizo: Juizo }) {
  const disponivel = useDisponivel();
  const temIa = disponivel?.ia === null;
  const [custo, setCusto] = useState<number | null>(null);
  useEffect(() => {
    if (!temIa) return;
    let vivo = true;
    void iaVerAcabadoCusto(projecto, so).then((c) => vivo && setCusto(c)).catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [projecto.id, temIa, projecto.linha_do_tempo, so?.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  if (disponivel?.ia) return disponivel.ia.replace(/\.$/, "") === porque ? null : <p className="mut pequeno sem-margem">{disponivel.ia}</p>;
  return (
    <div className="corte-linha">
      <Botao disabled={custo === null} title="Manda imagens do vídeo à Anthropic" onClick={() => void verAgora(caminho, projecto.id).catch(console.warn)}>A IA vê agora</Botao>
      {custo !== null && <span className="mut pequeno">Custa cerca de {dolares(custo)}. {so ? "Só vê o que mudou, e diz: não troca nada." : "Só vê e diz: não troca planos nem frases."}</span>}
    </div>
  );
}

function AVer() {
  const [andamento, setAndamento] = useState("");
  useEffect(() => {
    const parar = listen<{ texto: string; fraccao: number | null }>("corte-progresso", (e) => setAndamento(e.payload.fraccao === null ? "" : ` (${Math.round(e.payload.fraccao * 100)}%)`));
    return () => void parar.then((f) => f());
  }, []);
  return <p className="mut sem-margem" role="status">A fazer o vídeo e a mostrá-lo à IA{andamento}. Demora uns minutos; podes continuar noutra coisa.</p>;
}
