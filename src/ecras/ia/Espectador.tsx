// Entregar · «Espectador crítico»: a IA vê o vídeo como sai e diz o que a fez parar. Só a pedido, com o custo antes. Cada
// correcção faz-se num toque e desfaz-se; o que se recusa não volta.
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Botao, Cartao } from "../base/componentes";
import type { NoSitio } from "../base/registo";
import { duracao } from "../corte/api";
import { clipsDeVideo } from "../corte/edicao";
import { edicaoDe } from "../corte/edicaoDoProjecto";
import { alterarProjecto, type Projecto } from "../corte/projecto";
import { iaEspectador, iaEspectadorCorrigir, iaEspectadorCusto } from "./api";
import { comPedido } from "./decisoes";
import { useDisponivel } from "./disponivel";
import { dolares } from "./planos";
import "./ia.css";

export function EspectadorCritico({ projecto, caminho }: NoSitio) {
  return projecto && caminho ? <Espectador projecto={projecto} caminho={caminho} /> : null;
}

/** Fora do componente: sair do Entregar não pára o que já se pediu. */
const aVer = new Set<string>();

function Espectador({ projecto, caminho }: { projecto: Projecto; caminho: string }) {
  const { id } = projecto;
  const temIa = useDisponivel()?.ia === null;
  const [custo, setCusto] = useState<number | string | null>(null);
  const [custou, setCustou] = useState<number | null>(null);
  const [andamento, setAndamento] = useState("");
  const [dito, setDito] = useState<{ mau: boolean; texto: string } | null>(null);
  const [, redesenhar] = useState(0);
  const clips = clipsDeVideo(projecto);
  const montagem = clips.map((c) => `${c.bruto_id} ${c.entrada_ms} ${c.saida_ms}`).join();
  useEffect(() => {
    if (!temIa || !montagem) return;
    let vivo = true;
    iaEspectadorCusto(projecto).then((c) => vivo && setCusto(c)).catch((e) => vivo && setCusto(String(e)));
    return () => {
      vivo = false;
    };
  }, [id, temIa, montagem]); // eslint-disable-line react-hooks/exhaustive-deps
  const ocupado = aVer.has(id);
  useEffect(() => {
    if (!ocupado) return;
    const parar = listen<{ texto: string; fraccao: number | null }>("corte-progresso", (e) => setAndamento(e.payload.fraccao === null ? "" : `${Math.round(e.payload.fraccao * 100)}%`));
    return () => void parar.then((f) => f());
  }, [ocupado]);

  const critica = projecto.ia.critica;
  if (clips.length === 0 || (!temIa && !critica)) return null;
  const { mudarCorte } = edicaoDe(caminho, id);
  const ver = async () => {
    setDito(null);
    aVer.add(id);
    redesenhar((n) => n + 1);
    try {
      const r = await iaEspectador(projecto);
      setCustou(r.custou);
      await alterarProjecto(caminho, id, (p) => ({ ...p, ia: { ...p.ia, critica: r.critica } }));
    } catch (e) {
      setDito({ mau: true, texto: `Não vi o vídeo: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      aVer.delete(id);
      redesenhar((n) => n + 1);
    }
  };
  const corrigir = async (ponto: string, nome: string) => {
    setDito(null);
    try {
      const r = await iaEspectadorCorrigir(projecto, ponto);
      if (!r.projecto) return setDito({ mau: true, texto: r.resposta });
      const novo = r.projecto;
      let serviu = false;
      const avisos = await mudarCorte(`Corrigir: ${nome}`, (p) => {
        const q = comPedido(p, projecto, novo);
        serviu = q !== null;
        return q ?? p;
      });
      setDito(serviu ? { mau: false, texto: ["Feito. No Montar, «Desfazer» volta atrás. O vídeo tem de ser exportado outra vez.", ...avisos].join(" ") } : { mau: true, texto: "O vídeo mudou entretanto: carrega outra vez." });
    } catch (e) {
      setDito({ mau: true, texto: `Não corrigi: ${String(e)}` });
    }
  };
  const recusar = (ponto: string) =>
    void alterarProjecto(caminho, id, (p) =>
      p.ia.critica ? { ...p, ia: { ...p.ia, critica: { ...p.ia.critica, pontos: p.ia.critica.pontos.map((x) => (x.id === ponto ? { ...x, estado: "recusado" } : x)) } } } : p,
    );

  const pontos = critica?.pontos.filter((x) => x.estado !== "recusado") ?? [];
  return (
    <Cartao titulo="Espectador crítico" contagem={critica ? (pontos.length === 0 ? "Nada a mudar" : pontos.length === 1 ? "1 ponto" : `${pontos.length} pontos`) : undefined}>
      {critica ? <p className="sem-margem">{critica.resumo}</p> : <p className="mut sem-margem">A IA vê o vídeo como quem nunca o viu e diz o que a faz parar ou perder o fio. Junta-se à verificação final, não a substitui.</p>}
      {pontos.length > 0 && (
        <ol className="ia-planos">
          {pontos.map((x) => (
            <li key={x.id} className="ia-plano ia-proposta">
              <span className="corte-linha corte-entre"><b>{x.o_que}</b><span className="mut pequeno ia-quando">aos {duracao(x.aos_ms)}</span></span>
              <span className="mut">{x.porque}</span>
              <span>{x.correccao}</span>
              {x.estado === "feito" ? <span><span className="chip chip-ok">Corrigido</span></span> : (
                <span className="corte-linha">
                  {x.accoes.length > 0 && <Botao onClick={() => void corrigir(x.id, x.o_que)}>Corrigir</Botao>}
                  <Botao variante="fantasma" title="Não volta a aparecer" onClick={() => recusar(x.id)}>Fica assim</Botao>
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
      {temIa && (ocupado ? (
        <p className="mut sem-margem" role="status">A fazer o vídeo e a mostrá-lo à IA{andamento && ` (${andamento})`}. Demora uns minutos; podes continuar a trabalhar.</p>
      ) : typeof custo === "string" ? (
        <p className="mut sem-margem">{custo}</p>
      ) : (
        <div className="corte-linha">
          <Botao disabled={custo === null} title="Manda imagens do vídeo à Anthropic" onClick={() => void ver()}>{critica ? "Ver outra vez" : "Pedir a um espectador"}</Botao>
          {custo !== null && <span className="mut pequeno">Custa cerca de {dolares(custo)}.</span>}
        </div>
      ))}
      {custou !== null && <p className="mut pequeno" role="status">Custou {dolares(custou)}.</p>}
      {dito && <p className={dito.mau ? "corte-aviso" : "mut"} role={dito.mau ? "alert" : "status"}>{dito.texto}</p>}
    </Cartao>
  );
}
