// F2 · Filmar: a lista de planos de cada peça, o telemóvel do Davi
// (emparelhar pela rede local), importar brutos que se arrumam pelo QR da claquete, e «Falta filmar».

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useNavegacao } from "../base/navegacao";
import "./claquete.css";
import { hub, prazoEmPalavras } from "../inicio/hub"; // F3: a fila do Hub traz o roteiro de cada peça
import {
  Dados,
  FaltaFilmar,
  InfoTelemovel,
  ListaDePlanos,
  Plano,
  RefClaquete,
  ResultadoBruto,
  nomeDoFicheiro,
  TITULO_APOIO,
  BrutoPorArrumar,
  Trecho,
  trechoEmTexto,
} from "./tipos";

const EXTENSOES_VIDEO = /\.(mp4|mov|mxf|m4v|avi|mkv|mts|m2ts)$/i;

function erroEmTexto(e: unknown): string {
  return typeof e === "string" ? e : e instanceof Error ? e.message : JSON.stringify(e);
}

export default function Claquete({ children }: { children?: ReactNode }) {
  const daFila = useNavegacao().peca?.id ?? null; // «Filmar» em «O meu trabalho» abre já a lista da peça escolhida
  const [dados, setDados] = useState<Dados | null>(null);
  const [falta, setFalta] = useState<FaltaFilmar[]>([]);
  const [pecaId, setPecaId] = useState<string | null>(daFila);
  const [verTudo, setVerTudo] = useState(false);
  const [tel, setTel] = useState<InfoTelemovel | null>(null);
  const [resultados, setResultados] = useState<ResultadoBruto[]>([]);
  const [aLer, setALer] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const [qrAberto, setQrAberto] = useState<{ ref: RefClaquete; svg: string } | null>(null);

  const carregar = useCallback(async () => {
    try {
      const [d, f] = await Promise.all([
        invoke<Dados>("claquete_dados"),
        invoke<FaltaFilmar[]>("claquete_falta_filmar"),
      ]);
      setDados(d);
      setFalta(f);
      const visiveis = d.listas.filter((l) => !l.fora_da_fila);
      setPecaId((atual) => (atual && visiveis.some((l) => l.peca_id === atual) ? atual : visiveis[0]?.peca_id ?? null));
      setErro(null);
    } catch (e) {
      setErro("Este ecrã só funciona dentro do HN Estúdio (" + erroEmTexto(e) + ").");
    }
  }, []);

  const actualizarTelemovel = useCallback(async () => {
    try {
      setTel(await invoke<InfoTelemovel>("claquete_telemovel_info"));
    } catch {
      /* fora da aplicação */
    }
  }, []);

  // As peças de vídeo da fila do Hub entram na lista (uma cena por parágrafo do roteiro).
  // Sem sessão no Hub fica o que já havia (ou os exemplos).
  const [doHub, setDoHub] = useState<"a_ler" | "ok" | "sem_hub">("a_ler");
  const juntarDoHub = useCallback(async () => {
    setDoHub("a_ler");
    try {
      const fila = await hub.fila();
      const pecas = fila.filter((p) => p.e_video).map((p) => ({ id: p.id, titulo: p.titulo, roteiro: p.roteiro, prazo: p.prazo }));
      await invoke<Dados>("claquete_juntar_pecas", { pecas });
      setDoHub("ok");
    } catch {
      setDoHub("sem_hub");
    }
    carregar();
  }, [carregar]);

  useEffect(() => {
    juntarDoHub();
  }, [juntarDoHub]);

  useEffect(() => {
    carregar();
    actualizarTelemovel();
    let parar: (() => void) | undefined;
    listen<string>("claquete-mudou", (ev) => {
      if (ev.payload === "emparelhamento") actualizarTelemovel();
      else carregar();
    })
      .then((f) => (parar = f))
      .catch(() => {});
    return () => parar?.();
  }, [carregar, actualizarTelemovel]);

  const lerBrutos = useCallback(
    async (caminhos: string[]) => {
      const videos = caminhos.filter((c) => EXTENSOES_VIDEO.test(c));
      if (!videos.length) {
        setErro("Nenhum vídeo entre os ficheiros largados (.mp4, .mov, .mxf…).");
        return;
      }
      setErro(null);
      setALer((n) => n + videos.length);
      try {
        const r = await invoke<ResultadoBruto[]>("claquete_ler_brutos", { caminhos: videos });
        setResultados((antes) => [...r, ...antes].slice(0, 50));
      } catch (e) {
        setErro(erroEmTexto(e));
      } finally {
        setALer((n) => n - videos.length);
        carregar();
      }
    },
    [carregar],
  );

  // Arrastar os brutos do disco externo para a janela.
  const [porCima, setPorCima] = useState(false);
  useEffect(() => {
    let parar: (() => void) | undefined;
    try {
      getCurrentWebview()
        .onDragDropEvent((ev) => {
          const p = ev.payload;
          if (p.type === "enter" || p.type === "over") setPorCima(true);
          else if (p.type === "leave") setPorCima(false);
          else if (p.type === "drop") {
            setPorCima(false);
            lerBrutos(p.paths);
          }
        })
        .then((f) => (parar = f))
        .catch(() => {});
    } catch {
      /* fora da aplicação */
    }
    return () => parar?.();
  }, [lerBrutos]);

  const lista = dados?.listas.find((l) => l.peca_id === pecaId) ?? null;
  // O que falta na peça aberta já se vê na lista dela.
  const faltaNasOutras = falta.filter((f) => f.peca_id !== pecaId);

  async function telemovel(acao: "ligar" | "desligar" | "esquecer") {
    try {
      setTel(await invoke<InfoTelemovel>(`claquete_telemovel_${acao}`));
      setErro(null);
    } catch (e) {
      setErro(erroEmTexto(e));
    }
  }

  async function verQr(ref: RefClaquete) {
    try {
      setQrAberto({ ref, svg: await invoke<string>("claquete_qr_svg", { claquete: ref }) });
    } catch (e) {
      setErro(erroEmTexto(e));
    }
  }

  async function arrumarAMao(b: BrutoPorArrumar, valor: string) {
    if (!valor) return;
    const caminho = b.caminho;
    const [peca_id, cena, plano] = valor.split("|");
    const l = dados?.listas.find((x) => x.peca_id === peca_id);
    const p = l?.cenas.find((c) => c.numero === +cena)?.planos.find((x) => x.numero === +plano);
    if (!p) return;
    // O take do nome do ficheiro, se o plano escolhido é da peça proposta; senão o take seguinte.
    const take =
      b.proposta && b.proposta.peca_id === peca_id ? b.proposta.take : p.takes.reduce((m, t) => Math.max(m, t.numero), 0) + 1;
    try {
      await invoke("claquete_arrumar_a_mao", { caminho, claquete: { peca_id, cena: +cena, plano: +plano, take } });
      carregar();
    } catch (e) {
      setErro(erroEmTexto(e));
    }
  }

  const opcoesDePlano = useMemo(
    () =>
      (dados?.listas ?? []).flatMap((l) =>
        l.cenas.flatMap((c) =>
          c.planos.map((p) => ({
            valor: `${l.peca_id}|${c.numero}|${p.numero}`,
            texto: `${l.peca_titulo} · cena ${c.numero} · plano ${p.numero} (${p.descricao})`,
          })),
        ),
      ),
    [dados],
  );

  return (
    <div className="cq">
      <header className="cq-topo">
        <div>
          <h1>Filmar{lista ? ` «${lista.peca_titulo}»` : ""}</h1>
          <div className="mut">A lista de planos de cada peça e a claquete QR que arruma os brutos sozinha.</div>
        </div>
        {dados && dados.listas.filter((l) => !l.fora_da_fila).length > 1 && (
          <div className="cq-pecas" role="tablist" aria-label="Peça">
            {dados.listas.filter((l) => !l.fora_da_fila).map((l) => (
              <button
                key={l.peca_id}
                role="tab"
                aria-selected={l.peca_id === pecaId}
                className={l.peca_id === pecaId ? "ativo" : ""}
                onClick={() => setPecaId(l.peca_id)}
              >
                {l.peca_titulo}
              </button>
            ))}
          </div>
        )}
      </header>

      {erro && <div className="cq-aviso erro" role="alert">{erro}</div>}
      {children}

      <div className="cq-grelha">
        <section className="card cq-lista">
          {lista ? (
            <ListaDaPeca lista={lista} amostras={dados?.amostras_de_ruido ?? {}} onQr={verQr} onMudou={carregar} onErro={setErro} />
          ) : (
            <p className="mut">Nenhuma peça de vídeo na fila.</p>
          )}
          <p className="mut cq-nota">
            {doHub === "a_ler"
              ? "A ler a fila do Hub…"
              : doHub === "sem_hub"
                ? "Sem ligação ao Hub: entra no Hub, em «O meu trabalho», para ver as tuas peças. "
                : "As cenas saem do roteiro da peça no Hub, uma por parágrafo; acrescenta ou corrige à mão. "}
            {lista?.peca_id.startsWith("exemplo-") && "Esta peça é um exemplo inventado. "}
            {doHub !== "a_ler" && (
              <button className="cq-ligacao" onClick={juntarDoHub}>
                Ler outra vez do Hub
              </button>
            )}
          </p>
        </section>

        <div className="cq-coluna">
          <section className="card cq-bloco">
            <div className="cq-titulo">
              <h2>Telemóvel do Davi</h2>
              {tel?.ligado && (
                <span className="estado">
                  <span className="ponto ok" />
                  {tel.emparelhados === 0
                    ? "à espera"
                    : tel.emparelhados === 1
                      ? "1 emparelhado"
                      : `${tel.emparelhados} emparelhados`}
                </span>
              )}
            </div>
            {!tel?.ligado ? (
              <>
                <p className="mut">
                  O telemóvel mostra a lista de planos e a claquete QR. Funciona só na mesma rede Wi-Fi que este
                  computador; nada vai para a internet.
                  {tel && tel.emparelhados > 0 &&
                    ` ${tel.emparelhados === 1 ? "1 telemóvel continua emparelhado" : `${tel.emparelhados} telemóveis continuam emparelhados`}: ao ligar, entra sem código.`}
                </p>
                <button className="cq-principal" onClick={() => telemovel("ligar")}>
                  Ligar o telemóvel
                </button>
              </>
            ) : (
              <>
                <div className="cq-emparelhar">
                  {tel.qr_svg && (
                    <div className="cq-qr" role="img" aria-label="QR para abrir no telemóvel" dangerouslySetInnerHTML={{ __html: tel.qr_svg }} />
                  )}
                  <div className="cq-emparelhar-texto">
                    <span className="mut">Aponta a câmara do telemóvel ao QR, ou abre</span>
                    <span className="cq-mono">{tel.endereco ?? "(sem rede)"}</span>
                    <span className="mut">e escreve o código</span>
                    <span className="cq-codigo">{tel.codigo}</span>
                  </div>
                </div>
                {tel.aviso && <div className="cq-aviso">{tel.aviso}</div>}
                <p className="mut">
                  Fica ligado quando fechas e voltas a abrir o editor. Sem rede, o telemóvel guarda os takes e
                  envia-os quando a ligação voltar.
                </p>
                <div className="cq-botoes">
                  <button className="cq-secundario" onClick={() => telemovel("desligar")}>
                    Desligar o telemóvel
                  </button>
                  {tel.emparelhados > 0 && (
                    <button
                      className="cq-secundario"
                      title="Os telemóveis emparelhados deixam de entrar e o código muda (ex.: telemóvel perdido)"
                      onClick={() => telemovel("esquecer")}
                    >
                      Esquecer telemóveis
                    </button>
                  )}
                </div>
              </>
            )}
          </section>

          <section className={"card cq-bloco cq-largar" + (porCima ? " por-cima" : "")}>
            <div className="cq-titulo">
              <h2>Importar brutos</h2>
              {aLer > 0 && <span className="mut">a ler {aLer}…</span>}
            </div>
            <p className="mut">
              Arrasta para esta janela os brutos do disco externo. O editor procura a claquete nos primeiros 8 s de
              cada um e arruma-o na cena, plano e take certos.
            </p>
            {resultados.map((r, i) => (
              <div key={r.caminho + i} className="cq-resultado">
                <span className={"ponto " + (r.estado === "arrumado" ? "ok" : r.estado === "erro" ? "erro" : "aviso")} />
                <span className="cq-nome" title={r.caminho}>
                  {nomeDoFicheiro(r.caminho)}
                </span>
                <span className="mut">
                  {r.mensagem}
                  {r.amostra_ruido && ` · silêncio da sala ${trechoEmTexto(r.amostra_ruido)}`}
                </span>
              </div>
            ))}
            {(dados?.por_arrumar.length ?? 0) > 0 && (
              <>
                <h3>Por arrumar à mão</h3>
                {dados!.por_arrumar.map((b) => (
                  <div key={b.caminho} className="cq-por-arrumar">
                    <div>
                      <span className="cq-nome" title={b.caminho}>
                        {nomeDoFicheiro(b.caminho)}
                      </span>{" "}
                      <span className="mut">· {b.motivo}</span>
                    </div>
                    {b.proposta ? (
                      <div className="cq-proposta">
                        Pelo nome do ficheiro: <b>{b.proposta.peca_titulo}</b> · take {b.proposta.take}. Escolhe o plano.
                      </div>
                    ) : (
                      b.nome && (
                        <div className="mut">
                          Pelo nome: peça «{b.nome.peca}», take {b.nome.take} — nenhuma peça da fila (ou mais do que uma)
                          corresponde.
                        </div>
                      )
                    )}
                    <select defaultValue="" onChange={(e) => arrumarAMao(b, e.target.value)} aria-label="Plano deste bruto">
                      <option value="">Escolher o plano…</option>
                      {(b.proposta
                        ? [
                            ...opcoesDePlano.filter((o) => o.valor.startsWith(b.proposta!.peca_id + "|")),
                            ...opcoesDePlano.filter((o) => !o.valor.startsWith(b.proposta!.peca_id + "|")),
                          ]
                        : opcoesDePlano
                      ).map((o) => (
                        <option key={o.valor} value={o.valor}>
                          {o.texto}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </>
            )}
          </section>

          <section className="card cq-bloco">
            <div className="cq-titulo">
              <h2>Falta filmar noutras peças</h2>
              <span className="mut">{faltaNasOutras.length}</span>
            </div>
            {faltaNasOutras.length === 0 && <p className="mut">Nada em falta.</p>}
            {(verTudo ? faltaNasOutras : faltaNasOutras.slice(0, 4)).map((f) => {
              const prazo = prazoEmPalavras(f.prazo);
              const urgente = /hoje|atrasada/.test(prazo);
              return (
                <button
                  key={`${f.peca_id}|${f.cena}|${f.plano}`}
                  className="cq-falta"
                  onClick={() => setPecaId(f.peca_id)}
                  title="Abrir a lista de planos desta peça"
                >
                  <div className="cq-falta-topo">
                    <span className="cq-falta-titulo">
                      {f.peca_titulo} · cena {f.cena} · {f.descricao}
                    </span>
                    <span className={"cq-prazo" + (urgente ? " urgente" : "")}>{prazo}</span>
                  </div>
                  <div className="mut">
                    {f.cena_titulo} · {f.estado === "por filmar" ? "por filmar" : "gravado no telemóvel · bruto por importar"}
                  </div>
                </button>
              );
            })}
            {faltaNasOutras.length > 4 && (
              <button className="cq-ligacao" onClick={() => setVerTudo((v) => !v)}>
                {verTudo ? "Mostrar menos" : `Mostrar os ${faltaNasOutras.length}`}
              </button>
            )}
          </section>
        </div>
      </div>

      {qrAberto && (
        <div className="cq-fundo" role="dialog" aria-label="Claquete" onClick={() => setQrAberto(null)}>
          <div className="cq-janela" onClick={(e) => e.stopPropagation()}>
            <div className="cq-qr grande" dangerouslySetInnerHTML={{ __html: qrAberto.svg }} />
            <div className="cq-ref">
              Cena {qrAberto.ref.cena} · plano {qrAberto.ref.plano} · take {qrAberto.ref.take}
            </div>
            <p className="mut">Para quando não houver telemóvel: mostra este ecrã à câmara 1 s antes de gravar.</p>
            <button className="cq-secundario" onClick={() => setQrAberto(null)}>
              Fechar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

type Edicao = { onMudou: () => void; onErro: (e: string | null) => void };

/** Chama um comando de edição da lista; mostra o erro em cima se falhar. */
async function editar(ed: Edicao, comando: string, args: Record<string, unknown>) {
  try {
    await invoke(comando, args);
    ed.onErro(null);
    ed.onMudou();
    return true;
  } catch (e) {
    ed.onErro(erroEmTexto(e));
    return false;
  }
}

/** Campo de texto que aparece no lugar do botão; Enter grava, Esc cancela. */
function CampoNovo({ rotulo, inicial = "", onGravar, onFechar }: { rotulo: string; inicial?: string; onGravar: (t: string) => Promise<boolean>; onFechar: () => void }) {
  const [t, setT] = useState(inicial);
  return (
    <form
      className="cq-campo"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await onGravar(t)) onFechar();
      }}
    >
      <input autoFocus value={t} onChange={(e) => setT(e.target.value)} aria-label={rotulo} placeholder={rotulo} onKeyDown={(e) => e.key === "Escape" && onFechar()} />
      <button type="submit" className="cq-mini">Gravar</button>
      <button type="button" className="cq-mini" onClick={onFechar}>Cancelar</button>
    </form>
  );
}

function ListaDaPeca({
  lista,
  amostras,
  onQr,
  ...ed
}: { lista: ListaDePlanos; amostras: Record<string, Trecho>; onQr: (r: RefClaquete) => void } & Edicao) {
  const [aEditar, setAEditar] = useState<string | null>(null); // "cena-nova" | "titulo-2" | "plano-novo-2" | "plano-2-1"
  const peca_id = lista.peca_id;
  const [aMexer, setAMexer] = useState(false);
  useEffect(() => {
    setAMexer(false);
    setAEditar(null);
  }, [peca_id]);
  const planos = lista.cenas.flatMap((c) => c.planos);
  const comBruto = planos.filter((p) => p.takes.some((t) => t.bruto)).length;
  return (
    <>
      <div className="cq-titulo">
        <h2>{comBruto} de {planos.length} planos filmados</h2>
        <button className="cq-mini" aria-pressed={aMexer} onClick={() => { setAMexer(!aMexer); setAEditar(null); }}>
          {aMexer ? "Acabei de editar" : "Editar lista"}
        </button>
      </div>
      <div className="cq-barra">
        <div style={{ width: planos.length ? `${(100 * comBruto) / planos.length}%` : 0 }} />
      </div>
      {lista.cenas.every((c) => c.titulo === TITULO_APOIO) && (
        <p className="mut">
          Esta peça não tem roteiro no Hub (ou está vazio). Acrescenta as cenas em «Editar lista»
          {lista.cenas.length > 0 && "; os planos de apoio já cá estão"}.
        </p>
      )}
      {lista.cenas.map((c) => {
        const semTakes = c.planos.every((p) => p.takes.length === 0);
        return (
          <div key={c.numero} className="cq-cena">
            {aEditar === `titulo-${c.numero}` ? (
              <CampoNovo
                rotulo="Título da cena"
                inicial={c.titulo}
                onGravar={(texto) => editar(ed, "claquete_mudar_texto", { pecaId: peca_id, cena: c.numero, plano: null, texto })}
                onFechar={() => setAEditar(null)}
              />
            ) : (
              <div className="cq-cena-titulo">
                <span>
                  {c.numero} · {c.titulo}
                </span>
                {aMexer && <button className="cq-ligacao" onClick={() => setAEditar(`titulo-${c.numero}`)}>mudar</button>}
                {aMexer && semTakes && (
                  <button className="cq-ligacao" onClick={() => editar(ed, "claquete_remover", { pecaId: peca_id, cena: c.numero, plano: null })}>
                    apagar cena
                  </button>
                )}
              </div>
            )}
            {c.planos.map((p) =>
              aEditar === `plano-${c.numero}-${p.numero}` ? (
                <CampoNovo
                  key={p.numero}
                  rotulo="O que se filma neste plano"
                  inicial={p.descricao}
                  onGravar={(texto) => editar(ed, "claquete_mudar_texto", { pecaId: peca_id, cena: c.numero, plano: p.numero, texto })}
                  onFechar={() => setAEditar(null)}
                />
              ) : (
                <LinhaDoPlano
                  amostras={amostras}
                  key={p.numero}
                  plano={p}
                  aMexer={aMexer}
                  onQr={() => onQr({ peca_id, cena: c.numero, plano: p.numero, take: proximoTake(p) })}
                  onMudar={() => setAEditar(`plano-${c.numero}-${p.numero}`)}
                  onApagar={
                    p.takes.length === 0 && c.planos.length > 1
                      ? () => editar(ed, "claquete_remover", { pecaId: peca_id, cena: c.numero, plano: p.numero })
                      : undefined
                  }
                />
              ),
            )}
            {aEditar === `plano-novo-${c.numero}` ? (
              <CampoNovo
                rotulo="O que se filma neste plano"
                onGravar={(descricao) => editar(ed, "claquete_adicionar_plano", { pecaId: peca_id, cena: c.numero, descricao })}
                onFechar={() => setAEditar(null)}
              />
            ) : aMexer && (
              <button className="cq-ligacao cq-mais" onClick={() => setAEditar(`plano-novo-${c.numero}`)}>
                + plano
              </button>
            )}
          </div>
        );
      })}
      {aEditar === "cena-nova" ? (
        <CampoNovo
          rotulo="Título da cena nova"
          onGravar={(titulo) => editar(ed, "claquete_adicionar_cena", { pecaId: peca_id, titulo })}
          onFechar={() => setAEditar(null)}
        />
      ) : aMexer && (
        <button className="cq-secundario" onClick={() => setAEditar("cena-nova")}>
          Acrescentar cena
        </button>
      )}
    </>
  );
}

const proximoTake = (p: Plano) => p.takes.reduce((m, t) => Math.max(m, t.numero), 0) + 1;

function LinhaDoPlano({
  plano,
  amostras,
  aMexer,
  onQr,
  onMudar,
  onApagar,
}: {
  plano: Plano;
  amostras: Record<string, Trecho>;
  aMexer: boolean;
  onQr: () => void;
  onMudar: () => void;
  onApagar?: () => void;
}) {
  const temBruto = plano.takes.some((t) => t.bruto);
  const gravado = plano.takes.length > 0;
  return (
    <div className="cq-plano">
      <span className={"cq-caixa" + (temBruto ? " ok" : gravado ? " meio" : "")} aria-hidden="true">
        {temBruto ? "✓" : gravado ? "•" : ""}
      </span>
      <span className="cq-plano-desc">{plano.descricao}</span>
      {aMexer ? (
        <>
          <span className="cq-takes">
            {plano.takes.map((t) => (
              <span
                key={t.numero}
                className={"cq-take" + (t.bruto ? " ok" : "")}
                title={
                  t.bruto
                    ? t.bruto + (amostras[t.bruto] ? ` · silêncio da sala ${trechoEmTexto(amostras[t.bruto])} (amostra de ruído)` : "")
                    : "gravado no telemóvel, bruto por importar"
                }
              >
                {t.bruto && amostras[t.bruto] && "🎙 "}
                T{t.numero}
                {t.bruto ? ` · ${nomeDoFicheiro(t.bruto)}` : ""}
              </span>
            ))}
          </span>
          <button className="cq-ligacao" onClick={onMudar}>mudar</button>
          {onApagar && <button className="cq-ligacao" onClick={onApagar}>apagar</button>}
        </>
      ) : (
        <>
          <span className={"cq-estado" + (temBruto ? " ok" : gravado ? " meio" : "")}>
            {temBruto ? "Filmado" : gravado ? "Gravado, falta o bruto" : "Por filmar"}
            {plano.takes.length > 1 ? `, ${plano.takes.length} takes` : ""}
          </span>
          <button className="cq-mini" onClick={onQr} title="Mostra neste ecrã a claquete do próximo take, com o QR">
            {gravado ? "Repetir" : "Claquete"}
          </button>
        </>
      )}
    </div>
  );
}
