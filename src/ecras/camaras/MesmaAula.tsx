// Várias câmaras: o editor ouve os vídeos compridos, diz quais foram gravados ao mesmo tempo e a pessoa confirma. Isto faz-se
// neste computador, sem gastar nada, e antes de analisar: assim só se paga a transcrição do microfone.
import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Botao, Cartao } from "../base/componentes";
import { eNeutra } from "../corte/corDoClip";
import { alterarProjecto, type Bruto, type Camara, type Gravacao, type Projecto } from "../corte/projecto";
import type { Edicao } from "../corte/edicaoDoProjecto";
import type { NoMontar } from "../montar/contexto";
import { camarasConfirmar, camarasJuntar, camarasProcurar, camarasSeparar } from "./api";
import { aMao, corParaACamara, dizerInstante, lerInstante, porConfirmar, porInicio, porProcurar, temImagem, vista } from "./camaras";
import "./camaras.css";

const NOMES = ["Cara", "Mãos", "Quadro", "Gravador"];
const novoId = () => crypto.randomUUID();

// O que já se procurou nesta sessão, por projecto: mudar de ecrã não faz ouvir tudo outra vez.
const procurados = new Map<string, string>();

async function procurar(projecto: Projecto, caminho: string): Promise<{ achadas: number; erros: string[] }> {
  const r = await camarasProcurar(projecto);
  await alterarProjecto(caminho, projecto.id, (p) => {
    const ha = new Set(p.brutos.map((b) => b.id));
    const servem = r.gravacoes.filter((g) => g.camaras.every((c) => c.ficheiros.every((f) => ha.has(f.bruto_id))));
    const outras = (p.gravacoes ?? []).filter((g) => g.confirmada || g.recusada);
    return servem.length === 0 && outras.length === (p.gravacoes ?? []).length ? p : { ...p, gravacoes: [...outras, ...servem] };
  });
  return { achadas: r.gravacoes.length, erros: r.erros };
}

/** Na coluna da IA: só aparece enquanto procura e quando há uma pergunta a fazer. */
export function MesmaAula({ projecto, caminho, alterar, edicao }: NoMontar) {
  const [fraccao, setFraccao] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const quais = porProcurar(projecto).map((b) => b.id).sort().join();
  useEffect(() => {
    if (!quais || procurados.get(projecto.id) === quais) return;
    procurados.set(projecto.id, quais);
    let vivo = true;
    setFraccao(0);
    const ouvinte = listen<number>("camaras-progresso", (e) => vivo && setFraccao(e.payload));
    procurar(projecto, caminho)
      .then((r) => vivo && setErro(r.erros.length > 0 ? r.erros.join(" · ") : null))
      .catch((e) => vivo && setErro(String(e)))
      .finally(() => {
        if (vivo) setFraccao(null);
      });
    return () => {
      vivo = false;
      void ouvinte.then((f) => f());
    };
  }, [projecto.id, quais]); // eslint-disable-line react-hooks/exhaustive-deps

  const propostas = porConfirmar(projecto);
  if (fraccao !== null && propostas.length === 0) {
    return <Cartao titulo="Várias câmaras"><p className="mut" role="status">A ver se estes vídeos foram gravados ao mesmo tempo… {Math.round(fraccao * 100)}%</p></Cartao>;
  }
  if (propostas.length === 0) {
    return erro ? <Cartao titulo="Várias câmaras"><p className="corte-aviso" role="status">Não consegui comparar todos os vídeos: {erro}. Se são da mesma aula, junta-os no separador Plano.</p></Cartao> : null;
  }
  return <>{propostas.map((g) => <Proposta key={g.id} projecto={projecto} proposta={g} edicao={edicao} recusar={() => alterar((p) => ({ ...p, gravacoes: (p.gravacoes ?? []).map((x) => (x.id === g.id ? { ...x, recusada: true } : x)) }))} />)}</>;
}

function Proposta({ projecto, proposta, edicao, recusar }: { projecto: Projecto; proposta: Gravacao; edicao: Edicao; recusar: () => void }) {
  const [g, setG] = useState(proposta);
  const [aFazer, setAFazer] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const confirmar = () => {
    setAFazer(true);
    edicao.transformar("Juntar as câmaras da aula", (p) => camarasConfirmar(p, g)).catch((e) => {
      setErro(`Não juntou as câmaras: ${String(e)}`);
      setAFazer(false);
    });
  };
  return (
    <section className="cartao corte-pilha ia-por-conferir" aria-label="São da mesma aula?">
      <div>
        <h2>São da mesma aula?</h2>
        <div className="mut">Parece que foram gravados ao mesmo tempo. Se sim, trocas de câmara com um clique e só se ouve um som, do princípio ao fim.</div>
      </div>
      {g.camaras.map((c) => (
        <LinhaDaCamara key={c.id} projecto={projecto} g={g} c={c} mudar={(_, f) => setG(f)} />
      ))}
      {erro && <p className="corte-erro" role="alert">{erro}</p>}
      <div className="corte-linha">
        <Botao variante="principal" onClick={confirmar} disabled={aFazer}>{aFazer ? "A juntar…" : "Sim, são da mesma aula"}</Botao>
        <Botao variante="fantasma" onClick={recusar} disabled={aFazer}>Não são</Botao>
      </div>
    </section>
  );
}

const nomeDe = (p: Projecto, id: string) => p.brutos.find((b) => b.id === id)?.nome ?? "ficheiro que já não está no projecto";
const comCamara = (g: Gravacao, id: string, f: (c: Camara) => Camara): Gravacao => ({ ...g, camaras: g.camaras.map((c) => (c.id === id ? f(c) : c)) });
type Mudar = (nome: string, f: (g: Gravacao) => Gravacao) => void;

function LinhaDaCamara({ projecto, g, c, mudar, children }: { projecto: Projecto; g: Gravacao; c: Camara; mudar: Mudar; children?: React.ReactNode }) {
  const [nome, setNome] = useState(c.nome);
  useEffect(() => setNome(c.nome), [c.nome]);
  const brutos = c.ficheiros.flatMap((f) => projecto.brutos.find((b) => b.id === f.bruto_id) ?? []);
  const avisos = [...new Set(c.ficheiros.flatMap((f) => f.aviso ?? []))];
  const guardar = () => {
    const n = nome.trim();
    if (!n) setNome(c.nome);
    else if (n !== c.nome) mudar("Nome da câmara", (x) => comCamara(x, c.id, (y) => ({ ...y, nome: n })));
  };
  return (
    <div className="corte-pilha-curta aula-camara">
      <div className="corte-linha">
        <input className="aula-nome" list="nomes-das-camaras" value={nome} aria-label={`Nome da câmara de ${brutos[0]?.nome ?? "?"}`} onChange={(e) => setNome(e.target.value)} onBlur={guardar} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
        <datalist id="nomes-das-camaras">{NOMES.map((n) => <option key={n} value={n} />)}</datalist>
        <label className="corte-linha pequeno">
          <input type="radio" name={`som-${g.id}`} checked={g.som === c.id} disabled={!brutos.some((b) => b.media.audio)} onChange={() => mudar("Mudar o microfone", (x) => ({ ...x, som: c.id }))} />
          Usar o som desta
        </label>
      </div>
      <div className="mut pequeno">{c.ficheiros.map((f) => nomeDe(projecto, f.bruto_id)).join(", ")}</div>
      {avisos.map((a) => <p key={a} className="corte-aviso pequeno">{a}</p>)}
      {children}
    </div>
  );
}

/** No separador Plano: as aulas já juntas, e juntar à mão o que o editor não reconheceu. */
export function CamarasDaAula({ projecto, edicao, clip }: NoMontar) {
  const [aFazer, setAFazer] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const ocupado = useRef(false);
  const fazer = (nome: string, f: (p: Projecto) => Promise<Projecto>) => {
    if (ocupado.current) return;
    ocupado.current = true;
    setErro(null);
    setAFazer(nome);
    edicao.transformar(nome, f).catch((e) => setErro(`Não ficou feito: ${String(e)}`)).finally(() => {
      ocupado.current = false;
      setAFazer(null);
    });
  };
  const aulas = (projecto.gravacoes ?? []).filter((g) => g.confirmada);
  const presos = new Set(aulas.flatMap((g) => g.camaras.flatMap((c) => c.ficheiros.map((f) => f.bruto_id))));
  const soltos = projecto.brutos.filter((b) => !presos.has(b.id));
  const nova = aulas.length === 0 && projecto.brutos.length > 1 && porConfirmar(projecto).length === 0;
  if (aulas.length === 0 && !nova) return null;
  const estado = (
    <>
      {aFazer && <p className="mut pequeno" role="status">{aFazer}…</p>}
      {erro && <p className="corte-erro" role="alert">{erro}</p>}
    </>
  );
  if (nova) {
    return (
      <section className="cartao corte-pilha">
        <details className="corte-definicoes">
          <summary>Gravaste com várias câmaras?</summary>
          <p className="mut pequeno">Se estes vídeos são da mesma aula e o editor não reparou, junta-os aqui. O mais comprido fica a dar o som; podes mudar depois.</p>
          <Botao disabled={aFazer !== null || !aMao(projecto, novoId)} onClick={() => fazer("Começar uma aula com várias câmaras", (p) => {
            const g = aMao(p, novoId);
            return g ? camarasConfirmar(p, g) : Promise.resolve(p);
          })}>Juntar câmaras à mão</Botao>
        </details>
        {estado}
      </section>
    );
  }
  return <>{aulas.map((g) => <Aula key={g.id} projecto={projecto} g={g} clip={clip} soltos={soltos} fazer={fazer} parado={aFazer !== null} estado={estado} />)}</>;
}

function Aula({ projecto, g, clip, soltos, fazer, parado, estado }: {
  projecto: Projecto; g: Gravacao; clip: NoMontar["clip"]; soltos: Bruto[]; fazer: (nome: string, f: (p: Projecto) => Promise<Projecto>) => void; parado: boolean; estado: React.ReactNode;
}) {
  const mudar: Mudar = (nome, f) => fazer(nome, (p) => {
    const agora = p.gravacoes?.find((x) => x.id === g.id);
    return agora ? camarasConfirmar(p, f(agora)) : Promise.resolve(p);
  });
  const deFalta = g.camaras.some((c) => c.ficheiros.some((f) => f.aviso));
  const queSeVe = clip ? vista(projecto, clip)?.camara : undefined;
  return (
    <section className="cartao corte-pilha" aria-label="Câmaras desta aula">
      <details className="corte-definicoes" open={deFalta || g.camaras.length < 2 || undefined}>
        <summary>Câmaras desta aula ({g.camaras.length}){deFalta ? " · confirma o acerto" : ""}</summary>
        <div className="corte-pilha">
          {g.camaras.map((c) => {
            const visuais = c.ficheiros.flatMap((f) => {
              const b = projecto.brutos.find((x) => x.id === f.bruto_id && temImagem(x));
              return b ? [{ f, b }] : [];
            });
            const incerto = c.ficheiros.some((f) => f.aviso);
            return (
              <LinhaDaCamara key={c.id} projecto={projecto} g={g} c={c} mudar={mudar}>
                {c.id !== g.som && visuais.length > 0 && (
                  <details open={incerto || undefined}>
                    <summary className="pequeno">Acertar com o som</summary>
                    <p className="mut pequeno">{queSeVe === c.id ? "Olha para a boca ou para as mãos no visor: se a imagem vem depois do som, adianta; se vem antes, atrasa." : "Primeiro escolhe esta câmara por baixo do visor, para veres o que muda."}</p>
                    {visuais.map(({ f, b }) => (
                      <Acerto key={f.bruto_id} b={b} inicio={f.inicio_ms} incerto={f.aviso !== null} parado={parado} mexer={(h) => mudar(`Acertar a câmara ${c.nome}`, (x) => porInicio(x, f.bruto_id, h))} />
                    ))}
                  </details>
                )}
              </LinhaDaCamara>
            );
          })}
          {soltos.length > 0 && (
            <label className="corte-pilha-curta pequeno">
              Juntar outro vídeo a esta aula
              <select value="" disabled={parado} onChange={(e) => {
                const id = e.target.value;
                if (id) fazer("Juntar uma câmara", (p) => camarasJuntar(p, g.id, id));
              }}>
                <option value="">Escolhe o vídeo…</option>
                {soltos.map((b) => <option key={b.id} value={b.id}>{b.nome}</option>)}
              </select>
            </label>
          )}
          <p className="mut pequeno">Mudar o som depois de analisar obriga a analisar outra vez, porque as palavras são as desse microfone.</p>
          <div className="corte-linha"><Botao variante="fantasma" disabled={parado} onClick={() => fazer("Separar as câmaras", (p) => camarasSeparar(p, g.id))}>Não são da mesma aula</Botao></div>
        </div>
      </details>
      {estado}
    </section>
  );
}

function Acerto({ b, inicio, incerto, parado, mexer }: { b: Bruto; inicio: number; incerto: boolean; parado: boolean; mexer: (f: (ms: number) => number) => void }) {
  const [texto, setTexto] = useState(dizerInstante(inicio));
  useEffect(() => setTexto(dizerInstante(inicio)), [inicio]);
  const { fps_num, fps_den } = b.media;
  const imagem = fps_num && fps_den ? (1000 * fps_den) / fps_num : 40;
  const guardar = () => {
    const ms = lerInstante(texto);
    if (ms === null) setTexto(dizerInstante(inicio));
    else if (texto !== dizerInstante(inicio)) mexer(() => ms);
  };
  // Adiantar a imagem é dizer que ela começou mais cedo.
  return (
    <div className="corte-pilha-curta aula-acerto">
      <label className="corte-linha pequeno">
        {b.nome} começa aos
        <input className="mono aula-instante" value={texto} disabled={parado} aria-label={`Quando começa ${b.nome}, no tempo do som`} onChange={(e) => setTexto(e.target.value)} onBlur={guardar} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
        do som
      </label>
      <div className="corte-linha">
        <Botao disabled={parado} onClick={() => mexer((x) => x + 1000)}>Atrasar 1 s</Botao>
        <Botao disabled={parado} onClick={() => mexer((x) => x + imagem)}>Atrasar 1 imagem</Botao>
        <Botao disabled={parado} onClick={() => mexer((x) => x - imagem)}>Adiantar 1 imagem</Botao>
        <Botao disabled={parado} onClick={() => mexer((x) => x - 1000)}>Adiantar 1 s</Botao>
        {incerto && <Botao variante="principal" disabled={parado} onClick={() => mexer((x) => x)}>Está certa</Botao>}
      </div>
    </div>
  );
}

/** No separador Cor: a cor deste plano passa a ser a de tudo o que esta câmara gravou, para as câmaras ficarem iguais. */
export function CorDaCamara({ projecto, edicao, clip }: NoMontar) {
  const [erro, setErro] = useState<string | null>(null);
  const v = clip ? vista(projecto, clip) : null;
  if (!clip || !v) return null;
  const camara = projecto.gravacoes?.flatMap((g) => g.camaras).find((c) => c.id === v.camara);
  const por = () => {
    setErro(null);
    edicao.editar(`Cor da câmara ${v.nome}`, (p) => corParaACamara(p, clip.id)).catch((e) => setErro(`Não ficou feito: ${String(e)}`));
  };
  return (
    <Cartao titulo={`Câmara ${v.nome}`}>
      <p className="mut">{camara?.cor && !eNeutra(camara.cor) ? "Esta câmara já tem uma cor própria. " : ""}Para as câmaras ficarem iguais, ajusta um plano de cada uma e passa a cor dele a todos os dela.</p>
      <Botao disabled={!clip.cor} onClick={por}>Usar esta cor em toda a câmara {v.nome}</Botao>
      {erro && <p className="corte-erro" role="alert">{erro}</p>}
    </Cartao>
  );
}
