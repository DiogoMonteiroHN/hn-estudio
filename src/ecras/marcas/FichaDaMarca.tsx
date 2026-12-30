// A ficha de uma marca: cores, ficheiros por secção e tom de voz, com procura, filtros e selecção para descarregar.
import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Botao } from "../base/componentes";
import { pedirDescarga, useDescarga } from "./api";
import { CartaoDoFicheiro } from "./CartaoDoFicheiro";
import { Emblema, Rodape, useTextos } from "./Marcas";
import { contagens, coresEmTexto, descarregaveis, filtrar, formatosDe, ordemDaSeccao, paraPintar, SECCOES, SEM_FILTROS, tamanhoDe, VALORES, vistaDe, type Cor, type Ficha, type Ficheiro, type Seccao } from "./dados";

const FUNDOS = ["xadrez", "claro", "escuro"] as const;
export type Copiar = (texto: string, oQue?: string) => void;

export function FichaDaMarca({ ficha, lidaEm, accoes }: { ficha: Ficha; lidaEm: number; accoes: ReactNode }) {
  const rodape = useContext(Rodape);
  const { t, n, seccao, lingua, doHub } = useTextos();
  const [filtros, setFiltros] = useState(SEM_FILTROS);
  const [fundo, setFundo] = useState<(typeof FUNDOS)[number]>("xadrez");
  const [frase, setFrase] = useState<string | null>(null);
  const [marcados, setMarcados] = useState<ReadonlySet<string>>(new Set());
  const [aviso, setAviso] = useState<{ texto: string; mau?: boolean } | null>(null);
  // Durante uma pergunta não se desliga: ela já tapa o resto, e um botão desligado não recebe o foco de volta.
  const aDescarregar = useDescarga()?.fase === "a_correr";
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => titulo.current?.focus(), []);
  useEffect(() => {
    if (!aviso) return;
    const r = setTimeout(() => setAviso(null), 4000);
    return () => clearTimeout(r);
  }, [aviso]);

  const conta = useMemo(() => contagens(ficha), [ficha]);
  const visto = useMemo(() => filtrar(ficha, filtros), [ficha, filtros]);
  const comConteudo = Object.keys(conta).filter((s) => conta[s] > 0).sort((a, b) => ordemDaSeccao(a) - ordemDaSeccao(b));
  const vazias = SECCOES.filter((s) => !conta[s]);
  const formatos = formatosDe(ficha, filtros.seccao);
  const todos = descarregaveis(ficha.ficheiros);
  // Só conta o que ainda está na ficha: ao ler outra vez do Hub, um ficheiro pode ter saído.
  const escolhidos = todos.filter((f) => marcados.has(f.id));
  const vistos = visto.cores.length + visto.voz.length + visto.porSeccao.reduce((s, x) => s + x.ficheiros.length, 0);
  const filtrado = filtros.procura.trim() !== "" || filtros.seccao !== null || filtros.formato !== null;

  const copiar: Copiar = (texto, oQue = texto) =>
    void navigator.clipboard.writeText(texto).then(() => setAviso({ texto: t("mc.copiado", { o_que: oQue }) }), () => setAviso({ texto: t("mc.nao_copiei"), mau: true }));
  const descarregar = (ficheiros: Ficheiro[]) =>
    pedirDescarga({ marca: ficha, ficheiros, seccoes: Object.fromEntries([...new Set(ficheiros.map((f) => f.seccao))].map((s) => [s, seccao(s)])), tituloDaPasta: t("mc.pasta") });
  const marcar = (fs: Ficheiro[], sim: boolean) =>
    setMarcados((antes) => {
      const novo = new Set(antes);
      for (const f of fs) sim ? novo.add(f.id) : novo.delete(f.id);
      return novo;
    });

  return (
    <>
      <header className="cabecalho">
        <Emblema marca={ficha} grande />
        <h1 ref={titulo} tabIndex={-1}>{ficha.nome}</h1>
        <div className="cabecalho-accoes mc-accoes">{accoes}</div>
      </header>

      {ficha.ficheiros.length === 0 && <p className="mut sem-espaco">{t("mc.sem_ficheiros")}</p>}
      {todos.length > 0 && (
        <div className="mc-toda">
          <Botao variante="principal" onClick={() => descarregar(todos)} disabled={aDescarregar}>{t("mc.descarregar_marca")}</Botao>
          <span className="mut">{n("mc.marca_toda", todos.length, { tamanho: tamanhoDe(todos, lingua) })}</span>
        </div>
      )}

      {comConteudo.length > 0 && (
        <div className="mc-filtros">
          <div className="mc-seccoes" role="group" aria-label={t("mc.seccoes")}>
            {[null, ...comConteudo].map((s) => (
              <button key={s ?? ""} type="button" aria-pressed={filtros.seccao === s} onClick={() => setFiltros((f) => ({ ...f, seccao: s as Seccao | null, formato: f.formato && formatosDe(ficha, s).includes(f.formato) ? f.formato : null }))}>
                {s ? seccao(s) : t("mc.tudo")} <span className="mc-conta">{s ? conta[s] : comConteudo.reduce((x, y) => x + conta[y], 0)}</span>
              </button>
            ))}
          </div>
          <div className="mc-linha">
            <input className="mc-campo" type="search" value={filtros.procura} onChange={(e) => setFiltros({ ...filtros, procura: e.target.value })} placeholder={t("mc.procurar")} aria-label={t("mc.procurar")} />
            {formatos.length > 1 && (
              <select className="botao botao-secundario" aria-label={t("mc.formato")} value={filtros.formato ?? ""} onChange={(e) => setFiltros({ ...filtros, formato: e.target.value || null })}>
                <option value="">{t("mc.formato.todos")}</option>
                {formatos.map((f) => <option key={f}>{f}</option>)}
              </select>
            )}
            {filtrado && <Botao variante="fantasma" onClick={() => setFiltros(SEM_FILTROS)}>{t("mc.limpar_filtros")}</Botao>}
            <span className="mut" role="status">{filtrado && (vistos ? n("mc.resultados", vistos) : t("mc.nada_encontrado"))}</span>
            <span className="cresce" />
            {visto.porSeccao.some((s) => s.ficheiros.some((f) => vistaDe(f) === "imagem")) && (
              <>
                <span className="mut" aria-hidden="true">{t("mc.fundo")}</span>
                <div className="segmentos mc-fundos" role="group" aria-label={t("mc.fundo")}>
                  {FUNDOS.map((f) => <button key={f} type="button" aria-pressed={fundo === f} onClick={() => setFundo(f)}>{t(`mc.fundo.${f}`)}</button>)}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {SECCOES.concat(visto.porSeccao.map((s) => s.seccao).filter((s) => !SECCOES.includes(s as Seccao)) as Seccao[]).map((s) => {
        if (s === "cores") return visto.cores.length > 0 && <Cores key={s} cores={visto.cores} copiar={copiar} />;
        if (s === "voz") {
          return visto.voz.length > 0 && (
            <Parte key={s} titulo={seccao(s)}>
              <div className="mc-voz">
                {visto.voz.map((v) => {
                  const nome = doHub(`mc.voz.${v.codigo}`, v.nome);
                  return (
                    <article key={v.codigo} className="cartao">
                      <div className="cartao-topo"><h3>{nome}</h3><Botao variante="fantasma" aria-label={`${t("mc.copiar")}: ${nome}`} onClick={() => copiar(v.texto, nome)}>{t("mc.copiar")}</Botao></div>
                      <p>{v.texto}</p>
                    </article>
                  );
                })}
              </div>
            </Parte>
          );
        }
        const fs = visto.porSeccao.find((x) => x.seccao === s)?.ficheiros;
        if (!fs) return null;
        const daqui = descarregaveis(fs);
        const todosMarcados = daqui.length > 0 && daqui.every((f) => marcados.has(f.id));
        return (
          <Parte key={s} titulo={seccao(s)} accoes={
            <>
              {s === "fontes" && <input className="mc-campo" value={frase ?? t("mc.amostra.texto")} maxLength={80} onChange={(e) => setFrase(e.target.value)} aria-label={t("mc.amostra")} title={t("mc.amostra")} />}
              {daqui.length > 1 && (
                <label className="mc-todos">
                  <input type="checkbox" checked={todosMarcados} aria-label={t("mc.seleccionar_seccao", { seccao: seccao(s) })} onChange={(e) => marcar(daqui, e.target.checked)} />
                  {t("mc.seleccionar_tudo")}
                </label>
              )}
            </>
          }>
            <ul className={`mc-ficheiros fundo-${fundo}`}>
              {fs.map((f) => (
                <CartaoDoFicheiro key={`${f.id} ${lidaEm}`} /* lida outra vez do Hub: as miniaturas também */ ficheiro={f} frase={frase?.trim() || t("mc.amostra.texto")} marcado={marcados.has(f.id)} marcar={(sim) => marcar([f], sim)}
                  descarregar={() => descarregar([f])} aDescarregar={aDescarregar} copiar={copiar} />
              ))}
            </ul>
          </Parte>
        );
      })}

      {!filtrado && vazias.length > 0 && <p className="mut pequeno">{t("mc.sem_nada_em", { seccoes: vazias.map(seccao).join(", ") })}</p>}

      {rodape && createPortal(<>
        <div role="status">{aviso && <span className={`mc-copiado ${aviso.mau ? "mau" : ""}`}>{aviso.texto}</span>}</div>
        {escolhidos.length > 0 && (
          <div className="mc-seleccao">
            <b>{n("mc.seleccionados", escolhidos.length, { tamanho: tamanhoDe(escolhidos, lingua) })}</b>
            <Botao variante="principal" onClick={() => descarregar(escolhidos)} disabled={aDescarregar}>{t("mc.descarregar_seleccao")}</Botao>
            <Botao onClick={() => setMarcados(new Set())}>{t("mc.largar_seleccao")}</Botao>
          </div>
        )}
      </>, rodape)}
    </>
  );
}

function Parte({ titulo, accoes, children }: { titulo: string; accoes?: ReactNode; children: ReactNode }) {
  return (
    <section className="mc-parte" aria-label={titulo}>
      <div className="mc-parte-topo"><h2>{titulo}</h2><span className="cresce" />{accoes}</div>
      {children}
    </section>
  );
}

function Cores({ cores, copiar }: { cores: Cor[]; copiar: Copiar }) {
  const { t, seccao, doHub } = useTextos();
  return (
    <Parte titulo={seccao("cores")} accoes={<Botao onClick={() => copiar(coresEmTexto(cores), t("mc.cor.todas"))}>{t("mc.cor.copiar_todas")}</Botao>}>
      <ul className="mc-cores">
        {cores.map((c) => {
          const cor = paraPintar(c.hex);
          return (
            <li key={c.id} className="mc-cor">
              <span className={`mc-tinta ${cor ? "" : "sem-cor"}`} style={cor ? { background: cor } : undefined} aria-hidden="true" />
              <div className="mc-cor-nome">
                <b>{c.nome?.trim() || t("mc.cor.sem_nome")}</b>
                {c.grupo && <span className="mut pequeno">{doHub(`mc.cor.${c.grupo}`, c.grupo)}</span>}
              </div>
              <dl>
                {VALORES.map(([tipo, k]) => {
                  const v = c[k]?.trim();
                  return (
                    <div key={k}>
                      <dt>{tipo}</dt>
                      <dd>
                        {v
                          ? <button type="button" className="mc-valor" onClick={() => copiar(v)} aria-label={t("mc.cor.copiar", { tipo, valor: v })} title={t("mc.copiar")}>{v}</button>
                          : <span className="mut pequeno">{t("mc.cor.falta")}</span>}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </li>
          );
        })}
      </ul>
    </Parte>
  );
}
