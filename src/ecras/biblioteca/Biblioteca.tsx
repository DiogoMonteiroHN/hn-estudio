// O módulo Biblioteca: as pastas do Marketing no Drive, como o Hub as dá. Só lê; carregar, mover e apagar faz-se no Hub.
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Botao, Cabecalho } from "../base/componentes";
import { Icone } from "../base/Icone";
import { lerErro, type Erro } from "../marcas/api";
import { Vista } from "../marcas/CartaoDoFicheiro";
import { tamanho } from "../marcas/dados";
import { ComHub, Falha, LidoDoHub, Reentrar, Rodape, useLeitura, useTextos, type PropsDeEntrar } from "../marcas/Marcas";
import { amostra, chaveDaImagem, copiar, descarregar, esquecerAmostras, lerPasta, ocupada, percorrer, useTarefa, type Destino, type Pasta, type Percurso } from "./api";
import { aindaEscolhidos, comAPasta, descarregaSe, filtrar, ORDENS, ordenar, semRepetidos, temImagem, TIPOS, trilhoAte, type Item, type Ordem, type Passo, type PorVer, type Tipo } from "./dados";
import { FichaDoFicheiro, PerguntaDoVideo } from "./Ficha";
import { Tarefas } from "./Tarefas";
import { PT, type Chave } from "../../lingua/textos";
import "./biblioteca.css";

/** Quantos se põem no ecrã de cada vez. */
const PARTE = 120;

/** Os textos das Marcas, com os erros que aqui se dizem de outra maneira. */
export function useTextosDaBiblioteca() {
  const x = useTextos();
  const { t, erro } = x;
  const dizer = useCallback((e: Erro) => { const k = `bl.e.${e.codigo}`; return k in PT ? t(k as Chave) : erro(e); }, [t]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...x, dizer };
}

export function Biblioteca() {
  const { t } = useTextosDaBiblioteca();
  useEffect(() => esquecerAmostras, []);
  return <ComHub titulo={t("m.biblioteca")} descargas={<Tarefas />}>{(p) => <Navegador {...p} />}</ComHub>;
}

/** Onde se estava, para voltar ao mesmo sítio depois de abrir um ficheiro noutro módulo. */
let lembrado: { quem: string; passos: Passo[]; ordem: Ordem } | null = null;

function Navegador({ entrar, erroAoEntrar, quem }: PropsDeEntrar) {
  const { t } = useTextosDaBiblioteca();
  const [passos, setPassos] = useState<Passo[]>(() => (lembrado?.quem === quem ? lembrado.passos : [{ id: null, nome: "" }]));
  const [ordem, setOrdem] = useState<Ordem>(() => lembrado?.ordem ?? "nome");
  /** A pasta de onde se veio: ao subir, o foco fica nela; ao descer, no título. */
  const [deOnde, setDeOnde] = useState<string | null | undefined>(undefined);
  useEffect(() => { lembrado = { quem, passos, ordem }; }, [quem, passos, ordem]);
  const ir = (novos: Passo[]) => {
    setDeOnde(novos.length < passos.length ? passos[novos.length].id : null);
    setPassos(novos);
  };
  const nomes = passos.map((p) => (p.id === null ? t("bl.raiz") : p.nome));
  return (
    <UmaPasta key={passos.map((p) => p.id).join("/")} passos={passos} nomes={nomes} ir={ir} deOnde={deOnde} ordem={ordem} setOrdem={setOrdem}
      reentrar={<Reentrar entrar={entrar} erroAoEntrar={erroAoEntrar} />} />
  );
}

type Percorrido = { fase: "nao" } | { fase: "a_ler"; pastas: number; ficheiros: number } | { fase: "lido"; dados: Percurso } | { fase: "erro"; erro: Erro };

/** Lê também as subpastas, se se pedir; volta a ler quando a pasta se lê outra vez. */
function useSubpastas(id: string | null, ligado: boolean, lidoEm: number) {
  const [estado, mudar] = useState<Percorrido>({ fase: "nao" });
  const [vez, setVez] = useState(0);
  const emCurso = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!ligado) return mudar({ fase: "nao" });
    let vivo = true;
    mudar({ fase: "a_ler", pastas: 0, ficheiros: 0 });
    const p = percorrer(id, (a) => vivo && mudar({ fase: "a_ler", pastas: a.pastas, ficheiros: a.ficheiros }));
    emCurso.current = p.parar;
    p.percurso.then((dados) => vivo && mudar({ fase: "lido", dados }), (e) => vivo && mudar({ fase: "erro", erro: lerErro(e) }));
    return () => { vivo = false; p.parar(); };
  }, [id, ligado, lidoEm, vez]);
  return { estado, parar: () => emCurso.current?.(), outraVez: () => setVez((v) => v + 1) };
}

function UmaPasta({ passos, nomes, ir, deOnde, ordem, setOrdem, reentrar }: {
  passos: Passo[]; nomes: string[]; ir: (p: Passo[]) => void; deOnde: string | null | undefined; ordem: Ordem; setOrdem: (o: Ordem) => void; reentrar: JSX.Element;
}) {
  const { t, n, dizer, lingua } = useTextosDaBiblioteca();
  const rodape = useContext(Rodape);
  const aqui = passos[passos.length - 1];
  const ler = useCallback(() => lerPasta(aqui.id), [aqui.id]);
  const leitura = useLeitura<Pasta>(ler);
  const lida = leitura.dados;
  const lidoEm = leitura.lidoEm?.getTime() ?? 0;
  const [procura, setProcura] = useState("");
  const [tipo, setTipo] = useState<Tipo | null>(null);
  const [fundas, setFundas] = useState(false);
  const sub = useSubpastas(aqui.id, fundas, lidoEm);
  const percurso = sub.estado.fase === "lido" ? sub.estado.dados : null;
  const [quantos, setQuantos] = useState(PARTE);
  const [marcados, setMarcados] = useState<Map<string, Item>>(new Map());
  const [aVer, setAVer] = useState<Item | null>(null);
  const [video, setVideo] = useState<Item | null>(null);
  const tarefa = useTarefa();
  const ocupado = ocupada(tarefa);

  const fonte = useMemo((): { pastas: Item[]; ficheiros: Item[] } | null => (percurso?.parado && lida ? comAPasta(percurso, lida) : percurso ?? lida), [percurso, lida]);
  const pastas = fonte?.pastas ?? NADA;
  const ficheiros = fonte?.ficheiros ?? NADA;
  const vistos = useMemo(() => {
    const f = filtrar(pastas, ficheiros, { procura, tipo });
    // As pastas não têm tamanho nem tipo: aí ficam pelo nome.
    return { ...f, pastas: ordenar(f.pastas, ordem === "recentes" || ordem === "antigos" ? ordem : "nome", lingua), ficheiros: ordenar(f.ficheiros, ordem, lingua) };
  }, [pastas, ficheiros, procura, tipo, ordem, lingua]);
  useEffect(() => setQuantos(PARTE), [procura, tipo, ordem, fundas]);
  // O que deixou de lá estar deixa de estar escolhido. Só se decide com a lista toda na mão, e não a meio de a ler.
  const { fase } = sub.estado;
  useEffect(() => {
    if (!fonte || fase === "a_ler") return;
    const completa = percurso ? !percurso.parado && percurso.por_ver.length === 0 : fase !== "erro" && !lida?.pastas_cortadas && !lida?.ficheiros_cortados;
    setMarcados((m) => aindaEscolhidos(m, [...fonte.pastas, ...fonte.ficheiros], completa));
  }, [fonte, fase, percurso, lida]);

  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (deOnde === undefined) return; // acabou de se abrir a Biblioteca
    const h = caixa.current?.querySelector("h1");
    h?.setAttribute("tabindex", "-1");
    h?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const jaFocou = useRef(false);
  useEffect(() => {
    if (!lida || !deOnde || jaFocou.current) return;
    jaFocou.current = true;
    // Só se o foco ainda está no título: a pessoa pode já estar a escrever na procura.
    if (document.activeElement?.tagName === "H1") caixa.current?.querySelector<HTMLElement>(`[data-pasta="${deOnde}"]`)?.focus();
  }, [lida, deOnde]);

  const marcar = (i: Item, sim: boolean) => setMarcados((m) => { const novo = new Map(m); if (sim) novo.set(i.id, i); else novo.delete(i.id); return novo; });
  const daVista = [...vistos.pastas, ...vistos.ficheiros].filter(descarregaSe);
  const todos = daVista.length > 0 && daVista.every((i) => marcados.has(i.id));
  const escolhidos = [...marcados.values()];
  const soma = escolhidos.reduce((s, i) => s + (i.tamanho ?? 0), 0);
  const falta = escolhidos.some((i) => i.tamanho === null);
  const baixar = (itens: { id: string; nome: string }[]) => descarregar(itens, t("mc.pasta"));
  const usar = (i: Item, destino: Destino | "video") => {
    setAVer(null);
    if (destino === "video") setVideo(i);
    else void copiar(i, destino);
  };
  const filtrado = !!procura.trim() || tipo !== null;
  const nada = vistos.pastas.length + vistos.ficheiros.length === 0;
  const aLerSub = sub.estado.fase === "a_ler";
  const cortadas: Chave[] = !percurso && lida ? [...(lida.pastas_cortadas ? ["bl.cortadas_pastas" as const] : []), ...(lida.ficheiros_cortados ? ["bl.cortados_ficheiros" as const] : [])] : [];

  return (
    <div className="ecra bl" ref={caixa}>
      <Cabecalho titulo={passos.length > 1 ? aqui.nome : t("m.biblioteca")} sobre={passos.length > 1 ? undefined : t("bl.sobre")}><LidoDoHub leitura={leitura} caminho="/marketing/library" /></Cabecalho>
      {passos.length > 1 && (
        <nav className="bl-caminho" aria-label={t("bl.caminho")}>
          <ol>{passos.map((p, i) => <li key={i}>{i < passos.length - 1 ? <button type="button" onClick={() => ir(passos.slice(0, i + 1))}>{nomes[i]}</button> : <span aria-current="page">{nomes[i]}</span>}</li>)}</ol>
        </nav>
      )}
      {leitura.erro?.codigo === "sem_sessao" ? reentrar : leitura.erro && <Falha erro={leitura.erro} frase={dizer(leitura.erro)} tentar={leitura.recarregar} deAntes={!!lida} />}
      {!lida && leitura.aLer && <p className="mut" role="status">{t("mc.a_ler")}</p>}
      {lida && (
        <>
          <div className="mc-filtros">
            <div className="mc-linha">
              <input className="mc-campo" type="search" value={procura} onChange={(e) => setProcura(e.target.value)} placeholder={t("bl.procurar")} aria-label={t("bl.procurar")} />
              <label className="bl-opcao"><input type="checkbox" checked={fundas} onChange={(e) => setFundas(e.target.checked)} />{t("bl.subpastas")}</label>
              <label className="bl-opcao">{t("bl.ordenar")}
                <select className="mc-campo" value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)}>{ORDENS.map((o) => <option key={o} value={o}>{t(`bl.ordem.${o}`)}</option>)}</select>
              </label>
              <span className="cresce" />
              <a className="botao botao-secundario" href={lida.no_drive} target="_blank" rel="noreferrer">{t("mc.ver_no_drive")}</a>
              {aqui.id && <Botao onClick={() => baixar([{ id: aqui.id!, nome: aqui.nome }])} disabled={ocupado}>{t("bl.descarregar_pasta")}</Botao>}
            </div>
            <div className="mc-seccoes" role="group" aria-label={t("bl.tipo")}>
              <button type="button" aria-pressed={tipo === null} onClick={() => setTipo(null)}>{t("mc.tudo")}</button>
              {TIPOS.filter((x) => vistos.conta[x] > 0 || tipo === x).map((x) => (
                <button key={x} type="button" aria-pressed={tipo === x} onClick={() => setTipo(tipo === x ? null : x)}>{t(`bl.tipo.${x}`)} <span className="mc-conta">{vistos.conta[x]}</span></button>
              ))}
            </div>
          </div>
          {sub.estado.fase === "a_ler" && (
            <div className="bl-recado" role="status"><span className="cresce">{t("bl.a_percorrer", { pastas: sub.estado.pastas, ficheiros: sub.estado.ficheiros })}</span><Botao onClick={sub.parar}>{t("mc.d.parar")}</Botao></div>
          )}
          {sub.estado.fase === "erro" && (sub.estado.erro.codigo === "sem_sessao" ? reentrar : <Falha erro={sub.estado.erro} frase={`${t("bl.sem_subpastas")} ${dizer(sub.estado.erro)}`} tentar={sub.outraVez} />)}
          {percurso?.parado && <div className="bl-recado" role="status"><span className="cresce">{t("bl.percurso_parado")}</span><Botao onClick={sub.outraVez}>{t("mc.tentar")}</Botao></div>}
          {percurso && percurso.por_ver.length > 0 && <PorLer porVer={percurso.por_ver} />}
          {cortadas.map((k) => <p key={k} className="bl-recado">{t(k)}</p>)}

          {!aLerSub && (
            <>
              <div className="mc-linha">
                {daVista.length > 0 && <label className="mc-todos"><input type="checkbox" checked={todos} onChange={(e) => setMarcados((m) => { const novo = new Map(m); for (const i of daVista) if (e.target.checked) novo.set(i.id, i); else novo.delete(i.id); return novo; })} />{t("mc.seleccionar_tudo")}</label>}
                <span className="mut" role="status">{nada ? "" : `${n("bl.pastas", vistos.pastas.length)} · ${n("bl.ficheiros", vistos.ficheiros.length)}`}</span>
              </div>
              {nada && (filtrado ? (
                <div className="mc-linha">
                  <p className="mut sem-espaco">{t("mc.nada_encontrado")}</p>
                  <Botao onClick={() => { setProcura(""); setTipo(null); }}>{t("mc.limpar_filtros")}</Botao>
                  {!fundas && lida.pastas.length > 0 && <Botao onClick={() => setFundas(true)}>{t("bl.procurar_fundo")}</Botao>}
                </div>
              ) : !leitura.erro && !percurso?.parado && !percurso?.por_ver.length && <p className="mut">{t("bl.vazia")}</p>)}

              {vistos.pastas.length > 0 && (
                <ul className="bl-pastas" aria-label={t("bl.lista_pastas")}>
                  {vistos.pastas.map((p) => (
                    <li key={p.id} className={marcados.has(p.id) ? "marcado" : ""}>
                      <input type="checkbox" checked={marcados.has(p.id)} aria-label={t("bl.seleccionar_pasta", { nome: p.nome })} onChange={(e) => marcar(p, e.target.checked)} />
                      <button type="button" data-pasta={p.id} onClick={() => ir(trilhoAte(p, pastas, passos))}>
                        <Icone nome="biblioteca" tamanho={18} />
                        <span><b>{p.nome}</b>{p.caminho.length > 0 && <span className="mut pequeno">{p.caminho.join(" › ")}</span>}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {vistos.ficheiros.length > 0 && (
                <ul className="mc-ficheiros bl-ficheiros fundo-xadrez" aria-label={t("bl.lista_ficheiros")}>
                  {vistos.ficheiros.slice(0, quantos).map((i) => <Cartao key={`${i.id} ${lidoEm}`} item={i} marcado={marcados.has(i.id)} marcar={marcar} ver={setAVer} />)}
                </ul>
              )}
              {vistos.ficheiros.length > quantos && <Mais falta={vistos.ficheiros.length - quantos} mostrar={() => setQuantos((q) => q + PARTE)} />}
            </>
          )}
        </>
      )}
      {aVer && <FichaDoFicheiro item={aVer} onde={[...nomes, ...aVer.caminho]} fechar={() => setAVer(null)} usar={usar} descarregar={() => { setAVer(null); baixar([aVer]); }} ocupado={ocupado} />}
      {video && <PerguntaDoVideo item={video} fechar={() => setVideo(null)} responder={(projecto) => { setVideo(null); void copiar(video, { em: "video", projecto }); }} />}
      {rodape && escolhidos.length > 0 && createPortal(
        <div className="mc-seleccao">
          <b>{t("bl.seleccionados", { n: escolhidos.length })}{soma > 0 && ` · ${tamanho(soma, lingua)}${falta ? "+" : ""}`}</b>
          <Botao variante="principal" disabled={ocupado} onClick={() => baixar(semRepetidos(escolhidos, pastas))}>{t("mc.descarregar_seleccao")}</Botao>
          <Botao onClick={() => setMarcados(new Map())}>{t("mc.largar_seleccao")}</Botao>
        </div>, rodape)}
    </div>
  );
}
const NADA: Item[] = [];

function Cartao({ item: i, marcado, marcar, ver }: { item: Item; marcado: boolean; marcar: (i: Item, sim: boolean) => void; ver: (i: Item) => void }) {
  const { t, lingua, dizer } = useTextosDaBiblioteca();
  const formato = i.especie === "do_google" ? "Google" : i.especie === "atalho" ? t("bl.atalho") : i.formato;
  return (
    <li className={`mc-ficheiro ${marcado ? "marcado" : ""}`}>
      <div className="bl-vista" onClick={(e) => !(e.target as Element).closest("button") && ver(i)}><Vista id={chaveDaImagem(i)} formato={formato} vista={temImagem(i) ? "imagem" : "nada"} nome="" ler={amostra} dizer={dizer} /></div>
      {descarregaSe(i) && <input type="checkbox" className="mc-marcar" checked={marcado} aria-label={t("mc.seleccionar", { nome: i.nome })} onChange={(e) => marcar(i, e.target.checked)} />}
      <div className="mc-dados">
        <button type="button" className="bl-nome" title={i.nome} onClick={() => ver(i)}>{i.nome || t("mc.sem_nome")}</button>
        <span className="mc-etiquetas"><span className="chip">{formato === "?" ? "—" : formato}</span>{i.tamanho !== null && <span className="mut pequeno">{tamanho(i.tamanho, lingua)}</span>}</span>
        {i.caminho.length > 0 && <span className="mut pequeno">{i.caminho.join(" › ")}</span>}
      </div>
    </li>
  );
}

/** Mostra mais ao chegar ao fim; o botão serve a quem anda com o teclado. */
function Mais({ falta, mostrar }: { falta: number; mostrar: () => void }) {
  const { t } = useTextosDaBiblioteca();
  const sitio = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const o = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && mostrar(), { rootMargin: "600px" });
    if (sitio.current) o.observe(sitio.current);
    return () => o.disconnect();
  }, [falta]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={sitio} className="bl-mais"><Botao onClick={mostrar}>{t("bl.mostrar_mais", { n: falta })}</Botao></div>;
}

/** As pastas de que não se sabe tudo, cada uma com o motivo. */
export function PorLer({ porVer }: { porVer: PorVer[] }) {
  const { t, dizer, n } = useTextosDaBiblioteca();
  const motivo = (v: PorVer) => (v.codigo === "cortada" ? t("bl.por_ver.cortada") : v.codigo === "limite" ? t("bl.por_ver.limite") : dizer({ codigo: v.codigo, detalhe: "" }));
  return (
    <div className="bl-por-ler" role="status">
      <b>{n("bl.por_ver", porVer.length)}</b>
      <ul className="mc-falhas">{porVer.map((v) => <li key={v.id}><b>{v.caminho.join(" › ") || t("bl.esta_pasta")}</b> {motivo(v)}</li>)}</ul>
    </div>
  );
}
