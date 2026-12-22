// F3 · Entrar com a conta do Hub, e o cartão «No Hub» do Início: por peça, o roteiro, a nota,
// mudar o estado e subir para a pasta da peça no Drive. Provisório até o Corte e o Entregar
// usarem `hub.ts` directamente.
import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import "./hub.css";
import {
  escolherMarca,
  hub,
  maiorQueCabe,
  NOME_DO_ESTADO,
  ouvirSubidas,
  pecaNoHub,
  prazoEmPalavras,
  textoDoTempo,
  type PecaNaFila,
  type QuemEntrou,
  type ResultadoDoTeste,
  type ProgressoDaSubida,
  type TipoDeFicheiro,
} from "./hub";

export function Entrar({ onEntrar, erro }: { onEntrar: (e: string, p: string) => Promise<boolean>; erro: string | null }) {
  const [email, setEmail] = useState("");
  const [palavraPasse, setPalavraPasse] = useState("");
  const [aEntrar, setAEntrar] = useState(false);
  return (
    <form
      className="card hub-entrar"
      onSubmit={async (ev) => {
        ev.preventDefault();
        setAEntrar(true);
        const ok = await onEntrar(email, palavraPasse);
        setAEntrar(false);
        if (ok) setPalavraPasse("");
      }}
    >
      <h2>Entrar com a conta do Hub</h2>
      <p className="mut">O mesmo e-mail e palavra-passe com que entras no Hub.</p>
      <label>
        E-mail
        <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </label>
      <label>
        Palavra-passe
        <input
          type="password"
          autoComplete="current-password"
          value={palavraPasse}
          onChange={(e) => setPalavraPasse(e.target.value)}
          required
        />
      </label>
      {erro && <p className="hub-erro" role="alert">{erro}</p>}
      <button className="hub-botao principal" type="submit" disabled={aEntrar}>
        {aEntrar ? "A entrar…" : "Entrar"}
      </button>
    </form>
  );
}

function Peca({ peca, onMudou }: { peca: PecaNaFila; onMudou: () => void }) {
  const [aberta, setAberta] = useState(false);
  const [aFazer, setAFazer] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [caminho, setCaminho] = useState("");
  const [tipo, setTipo] = useState<TipoDeFicheiro>("final");
  const [progresso, setProgresso] = useState<ProgressoDaSubida | null>(null);
  const [subidaId] = useState(() => `${peca.id}-${Math.random().toString(36).slice(2)}`);

  useEffect(() => {
    let parar: (() => void) | undefined;
    ouvirSubidas((p) => p.subida_id === subidaId && setProgresso(p)).then((f) => (parar = f));
    return () => parar?.();
  }, [subidaId]);

  async function fazer(nome: string, accao: () => Promise<unknown>, depois?: (r: unknown) => void) {
    setAFazer(nome);
    setErro(null);
    setAviso(null);
    try {
      const r = await accao();
      depois?.(r);
      onMudou();
    } catch (e) {
      setErro(typeof e === "string" ? e : String(e));
    } finally {
      setAFazer(null);
      setProgresso(null);
    }
  }

  const emEdicao = peca.estado === "em_edicao";
  const podeEntregar = ["por_fazer", "em_edicao", "alteracoes_pedidas"].includes(peca.estado);
  const prazo = prazoEmPalavras(peca.prazo);

  return (
    <li className={`hub-peca ${aberta ? "aberta" : ""}`}>
      <button className="hub-linha" onClick={() => setAberta(!aberta)} aria-expanded={aberta}>
        <span className="hub-titulo">
          <b>{peca.tipo ? `${peca.tipo} · ` : ""}{peca.titulo}</b>
          {!peca.e_video && <span className="mut"> · não é vídeo</span>}
        </span>
        <span className={`hub-chip estado-${peca.estado}`}>{NOME_DO_ESTADO[peca.estado]}</span>
        <span className={`hub-prazo ${prazo === "hoje" || prazo.startsWith("atrasada") ? "urgente" : ""}`}>{prazo}</span>
      </button>
      {aberta && (
        <div className="hub-detalhe">
          {peca.nota && (
            <div className="hub-nota">
              <b>Alterações pedidas</b>
              <p>{peca.nota}</p>
            </div>
          )}
          <dl>
            <dt>Marca</dt>
            <dd>
              {peca.marcas_possiveis.length > 1 && (!peca.marca || peca.marca_de_onde === "escolhida") ? (
                <select
                  aria-label="Marca desta peça"
                  value={peca.marca ?? ""}
                  onChange={(e) => {
                    escolherMarca(peca.id, e.target.value);
                    onMudou();
                  }}
                >
                  <option value="" disabled>
                    Sai em contas de marcas diferentes — escolhe
                  </option>
                  {peca.marcas_possiveis.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              ) : (
                <>
                  {peca.marca ?? "—"}
                  {peca.marca_de_onde === "contas" && <span className="mut"> · pelas contas onde sai</span>}
                </>
              )}
            </dd>
            <dt>Para onde vai</dt>
            <dd>
              {peca.destino ?? "—"}
              {peca.redes.length > 0 && ` · ${peca.redes.join(", ")}`}
              {peca.contas.length > 0 && ` · contas ${peca.contas.join(", ")}`}
            </dd>
            <dt>No Hub</dt>
            <dd>
              <a href={pecaNoHub(peca.id)} target="_blank" rel="noreferrer">abrir a peça no Hub</a>
            </dd>
            <dt>Pasta no Drive</dt>
            <dd>
              {peca.pasta_do_drive_url ? (
                <a href={peca.pasta_do_drive_url} target="_blank" rel="noreferrer">abrir a pasta</a>
              ) : (
                "ainda sem pasta (cria-se ao subir o primeiro ficheiro)"
              )}
            </dd>
            <dt>Tempo de edição</dt>
            <dd>
              {textoDoTempo(peca.tempo_de_edicao_segundos)} <span className="mut">· contado pelo cronómetro da peça no Hub</span>
            </dd>
            {peca.pedida_por && (
              <>
                <dt>Pedida por</dt>
                <dd>{peca.pedida_por}</dd>
              </>
            )}
          </dl>
          {peca.briefing && (
            <div>
              <b>Briefing</b>
              <p className="hub-texto">{peca.briefing}</p>
            </div>
          )}
          <div>
            <b>Texto da publicação</b>
            {peca.textos_da_publicacao.length === 0 && (
              <p className="hub-texto mut">Sem publicações no calendário do Hub para esta peça.</p>
            )}
            {peca.textos_da_publicacao.map((t) => (
              <div key={t.conta} className="hub-publicacao">
                <div className="mut">
                  {t.conta}
                  {t.redes.length > 0 && ` · ${t.redes.join(", ")}`}
                  {t.hora && ` · ${t.hora.slice(0, 5)}`}
                </div>
                <p className="hub-texto">{t.legenda ?? "(sem texto ainda)"}</p>
                {t.hashtags.length > 0 && <p className="hub-hashtags">{t.hashtags.join(" ")}</p>}
              </div>
            ))}
          </div>
          <div>
            <b>Roteiro</b>
            <p className="hub-texto">{peca.roteiro ?? "Sem roteiro no calendário do Hub."}</p>
          </div>

          <div className="hub-accoes">
            {podeEntregar && (
              <button
                className="hub-botao"
                disabled={!!aFazer}
                onClick={() => fazer("edicao", () => (emEdicao ? hub.pararEdicao(peca.id) : hub.comecarEdicao(peca.id)))}
              >
                {aFazer === "edicao" ? "…" : emEdicao ? "Parar a edição" : "Começar a edição"}
              </button>
            )}
            {podeEntregar && (
              <button
                className="hub-botao principal"
                disabled={!!aFazer}
                onClick={() => {
                  if (window.confirm(`Entregar «${peca.titulo}» para aprovação no Hub?`)) {
                    fazer("entregar", () => hub.entregar(peca.id), () => setAviso("Entregue. Fica «para aprovar» no Hub."));
                  }
                }}
              >
                {aFazer === "entregar" ? "A entregar…" : "Entregar para aprovar"}
              </button>
            )}
          </div>

          <div className="hub-subir">
            <b>Subir para a pasta da peça</b>
            <div className="hub-subir-linha">
              <input
                placeholder="Caminho do ficheiro no computador (ex.: D:\Davi\final.mp4)"
                value={caminho}
                onChange={(e) => setCaminho(e.target.value)}
              />
              <button
                className="hub-botao"
                disabled={!!aFazer}
                onClick={async () => {
                  const escolhido = await open({ multiple: false, directory: false }).catch(() => null);
                  if (typeof escolhido === "string") setCaminho(escolhido);
                }}
              >
                Escolher…
              </button>
              <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoDeFicheiro)}>
                <option value="final">Vídeo final</option>
                <option value="capa">Capa (imagem)</option>
                <option value="projecto">Ficheiro do projecto</option>
                <option value="bruto">Bruto comprimido</option>
              </select>
              <button
                className="hub-botao"
                disabled={!!aFazer || !caminho.trim()}
                onClick={() =>
                  fazer(
                    "subir",
                    () => hub.subirParaAPeca({ subidaId, pecaId: peca.id, caminho, tipo }),
                    (r) => {
                      const res = r as Awaited<ReturnType<typeof hub.subirParaAPeca>>;
                      setAviso(
                        `Subiu «${res.ficheiro.fileName ?? "ficheiro"}» para o Drive` +
                          (res.pasta.criada_agora ? " (pasta da peça criada agora)" : "") +
                          (res.passou_a_arte_da_peca ? " e passou a ser o vídeo da peça no Hub." : "."),
                      );
                      setCaminho("");
                    },
                  )
                }
              >
                {aFazer === "subir" ? "A subir…" : "Subir"}
              </button>
            </div>
            {progresso && progresso.total > 0 && (
              <div className="hub-progresso" aria-label="Progresso da subida">
                <span style={{ width: `${Math.round((progresso.enviados / progresso.total) * 100)}%` }} />
                <em>
                  {Math.round(progresso.enviados / 1048576)} de {Math.round(progresso.total / 1048576)} MB
                </em>
              </div>
            )}
          </div>
          {aviso && <p className="hub-ok">{aviso}</p>}
          {erro && <p className="hub-erro" role="alert">{erro}</p>}
        </div>
      )}
    </li>
  );
}

const TAMANHOS_DE_TESTE = [10, 100, 300, 600, 1000];

/** «Testar a subida»: mede até que tamanho a subida para o Drive aguenta (ver teste.rs). */
function TestarSubida() {
  const [aCorrer, setACorrer] = useState(false);
  const [resultados, setResultados] = useState<ResultadoDoTeste[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [progresso, setProgresso] = useState<ProgressoDaSubida | null>(null);
  const [subidaId] = useState(() => `teste-${Math.random().toString(36).slice(2)}`);

  useEffect(() => {
    let parar: (() => void) | undefined;
    ouvirSubidas((p) => p.subida_id === subidaId && setProgresso(p)).then((f) => (parar = f));
    return () => parar?.();
  }, [subidaId]);

  const rapido = resultados?.filter((r) => r.ok && r.mb_por_segundo).slice(-1)[0]?.mb_por_segundo ?? null;
  return (
    <div className="hub-subir">
      <b>Testar a subida para o Drive</b>
      <p className="mut">
        Sobe ficheiros de teste de {TAMANHOS_DE_TESTE.join(", ")} MB (sem dados nenhuns) para a pasta «HN Estúdio —
        testes de subida» do Drive do Marketing e manda-os para o lixo a seguir. Pára no primeiro que falhar. Pode
        demorar vários minutos e gasta internet.
      </p>
      <div className="hub-accoes">
        <button
          className="hub-botao"
          disabled={aCorrer}
          onClick={async () => {
            setACorrer(true);
            setErro(null);
            setResultados(null);
            try {
              setResultados(await hub.testarSubida(subidaId, TAMANHOS_DE_TESTE));
            } catch (e) {
              setErro(typeof e === "string" ? e : String(e));
            } finally {
              setACorrer(false);
              setProgresso(null);
            }
          }}
        >
          {aCorrer ? "A testar…" : "Testar a subida"}
        </button>
      </div>
      {aCorrer && progresso && progresso.total > 0 && (
        <div className="hub-progresso" aria-label="Progresso do teste">
          <span style={{ width: `${Math.round((progresso.enviados / progresso.total) * 100)}%` }} />
          <em>
            {Math.round(progresso.enviados / 1048576)} de {Math.round(progresso.total / 1048576)} MB
          </em>
        </div>
      )}
      {resultados && (
        <table className="hub-tabela">
          <thead>
            <tr><th>Tamanho</th><th>Resultado</th><th>Tempo</th><th>Velocidade</th></tr>
          </thead>
          <tbody>
            {resultados.map((r) => (
              <tr key={r.tamanho_mb}>
                <td>{r.tamanho_mb} MB</td>
                <td>
                  {r.ok ? (r.foi_para_o_lixo ? "subiu (já no lixo)" : "subiu (apagar à mão do Drive)") : r.erro ?? "falhou"}
                </td>
                <td>{r.segundos} s</td>
                <td>{r.mb_por_segundo ? `${r.mb_por_segundo} MB/s` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rapido && (
        <p className="mut">
          A esta velocidade, cabem num pedido até cerca de {maiorQueCabe(rapido, 150)} MB se o Hub tiver o limite de
          150 s, ou {maiorQueCabe(rapido, 400)} MB com o de 400 s. Copia esta tabela para o Diogo.
        </p>
      )}
      {erro && <p className="hub-erro" role="alert">{erro}</p>}
    </div>
  );
}

/** O cartão «No Hub»: as peças da fila com as acções sobre o Hub e o Drive. */
export function PecasNoHub({
  quem,
  fila,
  sair,
}: {
  quem: QuemEntrou;
  fila: { pecas: PecaNaFila[]; aCarregar: boolean; erro: string | null; lidaEm: Date | null; recarregar: () => void };
  sair: () => void;
}) {
  const [soVideos, setSoVideos] = useState(true);
  const pecas = soVideos ? fila.pecas.filter((p) => p.e_video) : fila.pecas;
  return (
    <section className="card hub-fila" aria-label="No Hub">
      <header>
        <h2>No Hub</h2>
        <span className="mut">{quem.nome ?? quem.email}</span>
        <span className="hub-espaco" />
        <label className="mut">
          <input type="checkbox" checked={soVideos} onChange={(e) => setSoVideos(e.target.checked)} /> só vídeos
        </label>
        <button className="hub-botao" onClick={fila.recarregar} disabled={fila.aCarregar}>
          {fila.aCarregar ? "A ler…" : "Actualizar"}
        </button>
        <button className="hub-botao" onClick={sair}>Sair do Hub</button>
      </header>
      {fila.erro && <p className="hub-erro" role="alert">{fila.erro}</p>}
      {!fila.aCarregar && pecas.length === 0 && !fila.erro && (
        <p className="mut">Não tens peças em teu nome por fazer no Hub.</p>
      )}
      <ul className="hub-lista">
        {pecas.map((p) => (
          <Peca key={p.id} peca={p} onMudou={fila.recarregar} />
        ))}
      </ul>
      <p className="mut">
        As tuas peças no Marketing do Hub, por prazo. A aprovação continua no Hub
        {fila.lidaEm ? ` · lida às ${fila.lidaEm.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}` : ""}.
      </p>
      <TestarSubida />
    </section>
  );
}
