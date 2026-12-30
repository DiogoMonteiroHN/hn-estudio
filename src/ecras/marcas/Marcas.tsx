// O módulo Marcas: as marcas do Hub que a pessoa pode ver, e a ficha de cada uma. Só lê; as marcas gerem-se no Hub.
import { createContext, Fragment, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useLingua } from "../../lingua/lingua";
import { PT, type Chave } from "../../lingua/textos";
import { Botao, Cabecalho } from "../base/componentes";
import { Icone } from "../base/Icone";
import { HUB_NO_NAVEGADOR, useSessaoDoHub } from "../inicio/hub";
import { Entrar } from "../inicio/LigacaoAoHub";
import { esquecerAmostras, lerErro, lerFicha, lerLista, type Erro, type MarcaResumida } from "./api";
import { Descargas } from "./Descargas";
import { FichaDaMarca } from "./FichaDaMarca";
import { condiz, paraPintar, SECCOES, type Ficha } from "./dados";
import "./marcas.css";

export type Leitura<T> = { dados: T | null; aLer: boolean; erro: Erro | null; lidoEm: Date | null };
const POR_LER = { dados: null, aLer: true, erro: null, lidoEm: null };

/** Lê e deixa ler outra vez. Uma leitura que falha não apaga o que já se via: diz-se que é de antes. */
export function useLeitura<T>(ler: (() => Promise<T>) | null): Leitura<T> & { recarregar: () => void } {
  const [estado, mudar] = useState<Leitura<T>>(POR_LER);
  const vez = useRef(0);
  const recarregar = useCallback(() => {
    if (!ler) return;
    const esta = ++vez.current;
    mudar((e) => ({ ...e, aLer: true }));
    ler().then(
      (dados) => esta === vez.current && mudar({ dados, aLer: false, erro: null, lidoEm: new Date() }),
      (e) => esta === vez.current && mudar((antes) => ({ ...antes, aLer: false, erro: lerErro(e) })),
    );
  }, [ler]);
  useEffect(() => {
    mudar(POR_LER);
    recarregar();
    return () => void vez.current++;
  }, [recarregar]);
  return { ...estado, recarregar };
}

export function useTextos() {
  const l = useLingua();
  /** «1 ficheiro» ou «{n} ficheiros». */
  const n = (chave: Chave, quantos: number, valores: Record<string, string> = {}) =>
    l.t((quantos === 1 && `${chave}.um` in PT ? `${chave}.um` : chave) as Chave, { n: quantos, ...valores });
  /** Um nome vindo do Hub que pode não estar traduzido. */
  const doHub = (chave: string, senao: string) => (chave in PT ? l.t(chave as Chave) : senao);
  const erro = (e: Erro) => doHub(`mc.e.${e.codigo}`, e.detalhe);
  return { ...l, n, doHub, erro, seccao: (s: string) => doHub(`mc.s.${s}`, s) };
}

/** O que falhou, sempre como falha: nunca como «não há». */
export function Falha({ erro, tentar, deAntes, frase }: { erro: Erro; tentar: () => void; deAntes?: boolean; /** Outro módulo diz o mesmo erro à sua maneira. */ frase?: string }) {
  const { t, erro: dizer } = useTextos();
  return (
    <div className="aviso-erro mc-falha" role="alert">
      <p>
        <b>{t("mc.e.nao_li")}</b> {frase ?? dizer(erro)} {deAntes && t("mc.e.de_antes")}
        {erro.codigo === "hub" && erro.detalhe && <span className="mc-detalhe">{erro.detalhe}</span>}
      </p>
      {/* Uma marca que já não existe não volta por se tentar. */}
      {erro.codigo !== "nao_existe" && <Botao onClick={tentar}>{t("mc.tentar")}</Botao>}
    </div>
  );
}

export function Emblema({ marca, grande }: { marca: { nome: string; sigla: string | null; cor_fundo: string | null; cor_letra: string | null }; grande?: boolean }) {
  const [fundo, letra] = [paraPintar(marca.cor_fundo), paraPintar(marca.cor_letra)];
  // Sem as duas cores no Hub usa-se as do Estúdio: uma letra ao calhas podia não se ler.
  const estilo: CSSProperties | undefined = fundo && letra ? { background: fundo, color: letra } : undefined;
  return <span className={`mc-emblema ${grande ? "grande" : ""}`} style={estilo} aria-hidden="true">{(marca.sigla?.trim() || marca.nome.slice(0, 2)).toUpperCase()}</span>;
}

/** A faixa colada ao fundo do ecrã: a descarga, e por cima dela a selecção da ficha. */
export const Rodape = createContext<HTMLElement | null>(null);

export function Marcas() {
  const { t } = useLingua();
  useEffect(() => esquecerAmostras, []);
  return <ComHub titulo={t("m.marcas")} descargas={<Descargas />}>{(p) => <ComSessao {...p} />}</ComHub>;
}

/** Um módulo que precisa da conta do Hub: pede para entrar, ou mostra o que é dele. Serve também à Biblioteca. */
export function ComHub({ titulo, descargas, children }: { titulo: string; descargas: ReactNode; children: (p: PropsDeEntrar) => ReactNode }) {
  const [rodape, setRodape] = useState<HTMLElement | null>(null);
  const { t } = useLingua();
  const sessao = useSessaoDoHub();
  const quem = sessao.quem?.utilizador_id;
  // Muda ao entrar outra vez depois de a sessão acabar: volta-se a ler.
  const [entradas, setEntradas] = useState(0);
  const entrar = async (e: string, p: string) => {
    const ok = await sessao.entrar(e, p);
    if (ok) setEntradas((n) => n + 1);
    return ok;
  };
  return (
    <Rodape.Provider value={rodape}>
      {quem ? (
        <Fragment key={`${quem}-${entradas}`}>{children({ entrar, erroAoEntrar: sessao.erro, quem })}</Fragment>
      ) : (
        <div className="ecra">
          <Cabecalho titulo={titulo} />
          {sessao.aVerificar ? (
            <p className="mut">{t("hub.a_ligar")}</p>
          ) : sessao.semRede ? (
            <p className="aviso-erro" role="alert">{t("mc.e.sem_rede")} {t("entrar.outra_vez")}</p>
          ) : (
            <Entrar onEntrar={entrar} erro={sessao.erro} />
          )}
        </div>
      )}
      <div className="mc-rodape" ref={setRodape}>{descargas}</div>
    </Rodape.Provider>
  );
}

export type PropsDeEntrar = { entrar: (e: string, p: string) => Promise<boolean>; erroAoEntrar: string | null; quem: string };

function ComSessao({ entrar, erroAoEntrar }: PropsDeEntrar) {
  const [codigo, setCodigo] = useState<string | null>(null);
  const [ultima, setUltima] = useState<string | null>(null);
  const lista = useLeitura(lerLista);
  const reentrar = <Reentrar entrar={entrar} erroAoEntrar={erroAoEntrar} />;
  if (codigo) return <UmaMarca key={codigo} codigo={codigo} voltar={() => { setUltima(codigo); setCodigo(null); }} reentrar={reentrar} />;
  return <Lista lista={lista} abrir={setCodigo} focar={ultima} reentrar={reentrar} />;
}

/** A sessão acabou enquanto o ecrã estava aberto. */
export function Reentrar({ entrar, erroAoEntrar }: Omit<PropsDeEntrar, "quem">) {
  const { t } = useLingua();
  return (
    <>
      <p className="aviso-erro sem-espaco" role="alert">{t("mc.e.sem_sessao")}</p>
      <Entrar onEntrar={entrar} erro={erroAoEntrar} />
    </>
  );
}

export function LidoDoHub({ leitura, caminho }: { leitura: Leitura<unknown> & { recarregar: () => void }; caminho: string }) {
  const { t, lingua } = useLingua();
  return (
    <>
      {leitura.lidoEm && <span className="mut pequeno">{t("mc.lido_as", { hora: leitura.lidoEm.toLocaleTimeString(lingua, { hour: "2-digit", minute: "2-digit" }) })}</span>}
      <Botao onClick={leitura.recarregar} disabled={leitura.aLer}>{t(leitura.aLer ? "mc.a_ler" : "mc.actualizar")}</Botao>
      <a className="botao botao-secundario" href={HUB_NO_NAVEGADOR + caminho} target="_blank" rel="noreferrer">{t("mc.no_hub")}</a>
    </>
  );
}

function Lista({ lista, abrir, focar, reentrar }: { lista: Leitura<MarcaResumida[]> & { recarregar: () => void }; abrir: (codigo: string) => void; focar: string | null; reentrar: JSX.Element }) {
  const { t, n, seccao } = useTextos();
  const [procura, setProcura] = useState("");
  const marcas = lista.dados;
  // De volta de uma ficha, o foco fica na marca de onde se veio; só ao chegar, nunca enquanto se procura.
  const aFocar = useRef<HTMLButtonElement>(null);
  useEffect(() => aFocar.current?.focus(), []);
  const vistas = marcas?.filter((m) => condiz(procura, m.nome, m.sigla, m.contas)) ?? [];
  return (
    <div className="ecra">
      <Cabecalho titulo={t("m.marcas")} sobre={t("mc.sobre")}><LidoDoHub leitura={lista} caminho="/marketing/marcas" /></Cabecalho>
      {lista.erro?.codigo === "sem_sessao" ? reentrar : lista.erro && <Falha erro={lista.erro} tentar={lista.recarregar} deAntes={!!marcas} />}
      {!marcas && lista.aLer && <p className="mut" role="status">{t("mc.a_ler")}</p>}
      {marcas?.length === 0 && !lista.erro && <p className="mut">{t("mc.sem_marcas")}</p>}
      {!!marcas?.length && (
        <>
          <input className="mc-campo" type="search" value={procura} onChange={(e) => setProcura(e.target.value)} placeholder={t("mc.procurar_marca")} aria-label={t("mc.procurar_marca")} />
          {vistas.length === 0 && <p className="mut" role="status">{t("mc.nenhuma_marca", { texto: procura })}</p>}
          <ul className="mc-marcas" aria-label={t("mc.lista")}>
            {vistas.map((m) => {
              const cores = m.cores.map(paraPintar).filter((c) => c !== null);
              const seccoes = SECCOES.filter((s) => m.seccoes_com_ficheiros.includes(s)).map(seccao);
              return (
                <li key={m.codigo}>
                  <button type="button" className="mc-marca" ref={m.codigo === focar ? aFocar : undefined} onClick={() => abrir(m.codigo)}>
                    <span className="mc-marca-topo">
                      <Emblema marca={m} />
                      <span className="cresce">
                        <b>{m.nome}</b>
                        {m.contas && <span className="mut pequeno">{m.contas}</span>}
                      </span>
                    </span>
                    {cores.length > 0 && <span className="mc-faixa" aria-hidden="true">{cores.map((c, i) => <span key={i} style={{ background: c }} />)}</span>}
                    <span className="mut pequeno">{seccoes.join(" · ") || t("mc.vazia")}</span>
                    {m.licencas_caducadas > 0 && <span className="chip mc-aviso-mau">{n("mc.licencas_passadas", m.licencas_caducadas)}</span>}
                    {m.licencas_a_caducar > 0 && <span className="chip mc-aviso">{n("mc.licencas_a_acabar", m.licencas_a_caducar)}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

function UmaMarca({ codigo, voltar, reentrar }: { codigo: string; voltar: () => void; reentrar: JSX.Element }) {
  const { t } = useLingua();
  const ler = useCallback(async (): Promise<Ficha> => {
    const ficha = await lerFicha(codigo);
    esquecerAmostras();
    return ficha;
  }, [codigo]);
  const leitura = useLeitura(ler);
  const ficha = leitura.dados;
  return (
    <div className="ecra mc-ficha">
      <button type="button" className="mc-voltar" onClick={voltar}><Icone nome="marcas" tamanho={16} />{t("mc.voltar")}</button>
      {leitura.erro?.codigo === "sem_sessao" ? reentrar : leitura.erro && <Falha erro={leitura.erro} tentar={leitura.recarregar} deAntes={!!ficha} />}
      {!ficha && leitura.aLer && <p className="mut" role="status">{t("mc.a_ler")}</p>}
      {ficha && <FichaDaMarca ficha={ficha} lidaEm={leitura.lidoEm?.getTime() ?? 0} accoes={<LidoDoHub leitura={leitura} caminho={`/marketing/marcas/${encodeURIComponent(codigo)}`} />} />}
    </div>
  );
}
