// Imagem · No separador Cor: a cor igual em todos os planos e o acabamento do vídeo todo (docs/motor-da-imagem.md).
import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Botao } from "../base/componentes";
import { clipsDeVideo } from "../corte/edicao";
import type { Acabamento } from "../corte/projecto";
import type { NoMontar } from "../montar/contexto";
import { ACABAMENTOS, acabamentoDe, chaveDosPlanos, comAcabamentoDoVideo, comAcertos, emPalavras, nomeDoAcabamento, planoAIgualar, type Acerto } from "./acabamento";
import { porPreviaDoAcabamento } from "./ImagemNoVisor";
import { Cursor, Escolher } from "./pecas";

const FIOS = [["grao", "Grão"], ["halo", "Halo à volta do branco"], ["profundidade", "Profundidade"], ["cena", "Luz de publicidade"]] as const;

function useAcabamento({ projecto, edicao }: NoMontar) {
  const [nota, setNota] = useState<string | null>(null);
  const por = (a: Acabamento) => {
    setNota(null);
    void edicao.editar("Acabamento do vídeo", (p) => comAcabamentoDoVideo(p, { ...a, escolhido: true }))
      .catch((e) => setNota(`Não ficou feito: ${String(e)}`))
      .finally(() => porPreviaDoAcabamento(null));
  };
  return { agora: acabamentoDe(projecto), por, nota };
}

/** Em Simples: um acabamento para o vídeo todo e a cor dos outros planos igual à deste. */
export function VideoTodo(m: NoMontar) {
  const { agora, por, nota } = useAcabamento(m);
  if (!m.clip) return null;
  return (
    <section className="cartao im-cartao" aria-label="O vídeo todo">
      <h2>O vídeo todo</h2>
      <Igualar key={m.clip.id} {...m} />
      <p className="pequeno im-titulo">Acabamento</p>
      <Escolher rotulo="Acabamento do vídeo" itens={ACABAMENTOS} valor={nomeDoAcabamento(agora)} escolher={(id) => por({ ...ACABAMENTOS.find((x) => x.id === id)!.valores })} />
      <p className="mut pequeno">Igual em todos os planos: um grão fino, um pouco de luz à volta do que está branco e o fundo um nada mais fundo. O halo e o fundo não tocam na pele nem no verniz com cor. «Publicidade» acende o produto e escurece a volta, sem lhe mudar a cor.</p>
      {agora !== null && nomeDoAcabamento(agora) !== "nenhum" && <p className="mut pequeno">Exportar demora mais, e o ficheiro fica maior por causa do grão.</p>}
      {nota && <p className="corte-aviso" role="status">{nota}</p>}
    </section>
  );
}

/** Em Profissional: os três valores, um a um. */
export function AcabamentoProfissional(m: NoMontar) {
  const { agora, por, nota } = useAcabamento(m);
  return (
    <>
      {FIOS.map(([chave, nome]) => (
        <Cursor key={chave} id={`im-video-${chave}`} nome={nome} valor={agora[chave] ?? 0} min={0} max={100}
          aoVer={(v) => porPreviaDoAcabamento({ ...agora, [chave]: v })} aoLargar={(v) => por({ ...agora, [chave]: v })} />
      ))}
      <p className="mut pequeno">Vale para todos os planos. Do grão conta o mais forte: este ou o do plano.</p>
      {nota && <p className="corte-aviso" role="status">{nota}</p>}
    </>
  );
}

function Igualar({ projecto, edicao, clip }: NoMontar) {
  const [aVer, setAVer] = useState(false);
  const [nota, setNota] = useState<string | null>(null);
  const [visto, setVisto] = useState<{ acertos: Acerto[]; chave: string } | null>(null);
  const clips = clipsDeVideo(projecto);
  const numero = (id: string) => clips.findIndex((c) => c.id === id) + 1;
  if (!clip || clips.length < 2) return null;
  const chave = chaveDosPlanos(projecto);
  const proposta = visto?.chave === chave ? visto.acertos : null;
  const acertar = proposta?.filter((a) => a.estado === "acertar") ?? [];
  const quais = (estado: Acerto["estado"]) => {
    const v = (proposta ?? []).filter((a) => a.estado === estado).map((a) => String(numero(a.clip_id)));
    return v.length === 0 ? null : `${v.length === 1 ? "Plano" : "Planos"} ${v.length > 1 ? `${v.slice(0, -1).join(", ")} e ${v[v.length - 1]}` : v[0]}`;
  };
  const comparar = () => {
    setNota(null);
    setAVer(true);
    const certo = planoAIgualar(projecto, clip);
    const planos = clips.filter((c) => c.id !== clip.id).map((c) => planoAIgualar(projecto, c));
    const brutos = projecto.brutos.filter((b) => [certo, ...planos].some((x) => x.bruto_id === b.id));
    invoke<Acerto[]>("imagem_igualar", { brutos, certo, planos })
      .then((acertos) => setVisto({ acertos, chave }))
      .catch((e) => setNota(e instanceof Error ? e.message : String(e)))
      .finally(() => setAVer(false));
  };
  const [longe, semPele] = [quais("longe"), quais("sem_pele")];
  return (
    <>
      <p className="mut pequeno">Se a cor deste plano está certa, os outros ficam com a pele igual à dele.</p>
      <div className="corte-linha">
        <Botao disabled={aVer} onClick={comparar}>{aVer ? "A comparar…" : "Comparar com os outros planos"}</Botao>
      </div>
      {proposta && (
        <div className="im-acertos">
          {acertar.map((a) => <p key={a.clip_id} className="pequeno">Plano {numero(a.clip_id)}: {emPalavras(a.muda)}</p>)}
          {acertar.length === 0 && !longe && !semPele && <p className="pequeno">Já estão todos iguais.</p>}
          {longe && <p className="mut pequeno">{longe}: a diferença é grande demais para acertar sozinho. Pode ser outra pessoa ou outra luz.</p>}
          {semPele && <p className="mut pequeno">{semPele}: não se vê pele que chegue para comparar. Fica como está.</p>}
          {acertar.length > 0 && (
            <>
              <div className="corte-linha">
                <Botao variante="principal" onClick={() => void edicao.editar("Igualar a cor dos planos", (p) => (chaveDosPlanos(p) === visto!.chave ? comAcertos(p, proposta) : p)).catch((e) => setNota(`Não ficou feito: ${String(e)}`))}>
                  Igualar {acertar.length === 1 ? "este plano" : `estes ${acertar.length} planos`}
                </Botao>
              </div>
              <p className="mut pequeno">Muda a cor toda desses planos, verniz incluído: compara-o com o frasco. Se forem pessoas diferentes, a pele não tem de ficar igual.</p>
            </>
          )}
        </div>
      )}
      {nota && <p className="corte-aviso" role="status">{nota}</p>}
    </>
  );
}
