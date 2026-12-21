// F2 · Ecrã «Lista de planos»: a lista de planos de cada peça, o telemóvel do Davi
// (emparelhar pela rede local), importar brutos que se arrumam pelo QR da claquete, e «Falta filmar».

import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import "./claquete.css";
import {
  Dados,
  FaltaFilmar,
  InfoTelemovel,
  ListaDePlanos,
  Plano,
  RefClaquete,
  ResultadoBruto,
  nomeDoFicheiro,
} from "./tipos";

const EXTENSOES_VIDEO = /\.(mp4|mov|mxf|m4v|avi|mkv|mts|m2ts)$/i;

function erroEmTexto(e: unknown): string {
  return typeof e === "string" ? e : e instanceof Error ? e.message : JSON.stringify(e);
}

export default function Claquete() {
  const [dados, setDados] = useState<Dados | null>(null);
  const [falta, setFalta] = useState<FaltaFilmar[]>([]);
  const [pecaId, setPecaId] = useState<string | null>(null);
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
      setPecaId((atual) => (atual && d.listas.some((l) => l.peca_id === atual) ? atual : d.listas[0]?.peca_id ?? null));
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

  async function telemovel(acao: "ligar" | "desligar") {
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

  async function arrumarAMao(caminho: string, valor: string) {
    if (!valor) return;
    const [peca_id, cena, plano] = valor.split("|");
    const l = dados?.listas.find((x) => x.peca_id === peca_id);
    const p = l?.cenas.find((c) => c.numero === +cena)?.planos.find((x) => x.numero === +plano);
    if (!p) return;
    const take = p.takes.reduce((m, t) => Math.max(m, t.numero), 0) + 1;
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
          <div className="mut">Claquete QR</div>
          <h1>Lista de planos</h1>
        </div>
        {dados && dados.listas.length > 1 && (
          <div className="cq-pecas" role="tablist" aria-label="Peça">
            {dados.listas.map((l) => (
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

      {erro && <div className="cq-aviso erro">{erro}</div>}

      <div className="cq-grelha">
        <section className="card cq-lista">
          {lista ? <ListaDaPeca lista={lista} onQr={verQr} /> : <p className="mut">Sem lista de planos.</p>}
          <p className="mut cq-nota">
            Dados de exemplo, inventados. A lista verdadeira vem do roteiro da peça no Hub (ligação da F3).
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
                <button className="cq-secundario" onClick={() => telemovel("desligar")}>
                  Desligar o telemóvel
                </button>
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
                <span className="mut">{r.mensagem}</span>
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
                    <select defaultValue="" onChange={(e) => arrumarAMao(b.caminho, e.target.value)} aria-label="Plano deste bruto">
                      <option value="">Escolher o plano…</option>
                      {opcoesDePlano.map((o) => (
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
              <h2>Falta filmar</h2>
              <span className="mut">{falta.length}</span>
            </div>
            {falta.length === 0 && <p className="mut">Todos os planos têm bruto.</p>}
            {falta.slice(0, 8).map((f) => (
              <div key={`${f.peca_id}|${f.cena}|${f.plano}`} className="cq-falta">
                <div className="cq-falta-titulo">
                  {f.peca_titulo} · cena {f.cena} · {f.descricao}
                </div>
                <div className="mut">{f.estado === "por filmar" ? "sem bruto · por filmar" : "gravado no telemóvel · bruto por importar"}</div>
              </div>
            ))}
            {falta.length > 8 && <p className="mut">e mais {falta.length - 8}.</p>}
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

function ListaDaPeca({ lista, onQr }: { lista: ListaDePlanos; onQr: (r: RefClaquete) => void }) {
  const planos = lista.cenas.flatMap((c) => c.planos);
  const comBruto = planos.filter((p) => p.takes.some((t) => t.bruto)).length;
  return (
    <>
      <div className="cq-titulo">
        <h2>{lista.peca_titulo}</h2>
        <span className="mut">
          {comBruto} de {planos.length} planos com bruto
        </span>
      </div>
      <div className="cq-barra">
        <div style={{ width: planos.length ? `${(100 * comBruto) / planos.length}%` : 0 }} />
      </div>
      {lista.cenas.map((c) => (
        <div key={c.numero} className="cq-cena">
          <div className="cq-cena-titulo">
            {c.numero} · {c.titulo}
          </div>
          {c.planos.map((p) => (
            <LinhaDoPlano key={p.numero} plano={p} onQr={() => onQr({ peca_id: lista.peca_id, cena: c.numero, plano: p.numero, take: proximoTake(p) })} />
          ))}
        </div>
      ))}
    </>
  );
}

const proximoTake = (p: Plano) => p.takes.reduce((m, t) => Math.max(m, t.numero), 0) + 1;

function LinhaDoPlano({ plano, onQr }: { plano: Plano; onQr: () => void }) {
  const temBruto = plano.takes.some((t) => t.bruto);
  const gravado = plano.takes.length > 0;
  return (
    <div className="cq-plano">
      <span className={"cq-caixa" + (temBruto ? " ok" : gravado ? " meio" : "")} aria-hidden="true">
        {temBruto ? "✓" : gravado ? "•" : ""}
      </span>
      <span className="cq-plano-desc">
        {plano.numero}. {plano.descricao}
      </span>
      <span className="cq-takes">
        {plano.takes.map((t) => (
          <span key={t.numero} className={"cq-take" + (t.bruto ? " ok" : "")} title={t.bruto ?? "gravado no telemóvel, bruto por importar"}>
            T{t.numero}
            {t.bruto ? ` · ${nomeDoFicheiro(t.bruto)}` : ""}
          </span>
        ))}
      </span>
      <button className="cq-mini" onClick={onQr} title="Mostrar a claquete do próximo take neste ecrã">
        QR
      </button>
    </div>
  );
}
