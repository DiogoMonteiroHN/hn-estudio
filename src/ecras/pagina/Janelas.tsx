// As janelas da Página: os valores de um comando, procurar e substituir, o que muda num ficheiro do InDesign, e exportar.
import { save } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import type { Chave } from "../../lingua/textos";
import { paraErro, type ErroDoMotor } from "../../motores/erro";
import { Botao } from "../base/componentes";
import { testeGanchos } from "../corte/api";
import { nomeDeFicheiro } from "../entregar/entrega";
import { Janela } from "../foto/campos";
import { Avisos } from "../foto/Dialogos";
import { Numero } from "../vetor/Janelas";
import type { Exportado } from "../vetor/motor";
import type { Contexto, Entrada } from "./comandos";
import { Demora } from "./Demora";
import { fraseDoErro, fraseDoGrupo, frasesDaEspera, frasesDosAvisos, frasesDoIdml, frasesDosLeves, gruposDeProblemas } from "./mensagens";
import { emDia, exportar, tentar, verificar } from "./trabalho";
import type { DadosDoTrabalho, EmEspera, Estado, Problema, Verificacao } from "./tipos";
import { emMm, emPt } from "./vista";

const UNIDADE: Record<string, string> = { mm: "mm", graus: "°", pct: "%" };

export function Valores({ entrada, contexto, fechar }: { entrada: Entrada; contexto: Contexto; fechar: () => void }) {
  const { t } = useLingua();
  const [campos] = useState(() => entrada.campos!(contexto));
  const [v, setV] = useState<Record<string, unknown>>(() => Object.fromEntries(campos.map((c) => [c.id, c.valor])));
  const [aFazer, setAFazer] = useState(false);
  const [falhou, setFalhou] = useState<string | null>(null);
  const mudar = (id: string, x: unknown) => setV((a) => ({ ...a, [id]: x }));
  const aplicar = async () => {
    setAFazer(true);
    const r = await tentar(entrada.id, { ...entrada.p, ...(entrada.monta?.(v, contexto) ?? v) });
    setAFazer(false);
    if ("feito" in r) return fechar();
    setFalhou(fraseDoErro(t, r.erro));
  };
  return (
    <Janela titulo={t(entrada.nome).replace("…", "")} fechar={fechar}>
      <form className="vetor-valores" onSubmit={(e) => { e.preventDefault(); void aplicar(); }}>
        {campos.map((c) => {
          const nome = t(c.nome);
          if (c.tipo === "sim_nao") return <label key={c.id} className="foto-visto"><input type="checkbox" checked={!!v[c.id]} onChange={(e) => mudar(c.id, e.target.checked)} />{nome}</label>;
          if (c.tipo === "escolha")
            return <label key={c.id} className="foto-campo"><span>{nome}</span><select value={String(v[c.id] ?? "")} onChange={(e) => mudar(c.id, e.target.value)}>{c.de.map((o) => <option key={o.valor} value={o.valor}>{typeof o.nome === "string" ? t(o.nome) : o.nome.diz}</option>)}</select></label>;
          if (c.tipo === "texto" || c.tipo === "tabela") return <label key={c.id} className="foto-campo"><span>{nome}</span><input value={String(v[c.id] ?? "")} onChange={(e) => mudar(c.id, e.target.value)} /></label>;
          const mm = c.tipo === "mm";
          const em = (n?: number) => (mm && n !== undefined ? emMm(n) : n);
          return <Numero key={c.id} nome={nome} unidade={UNIDADE[c.tipo]} valor={em(v[c.id] as number)!} min={em(c.min)} max={em(c.max)} onMudar={(n) => mudar(c.id, mm ? emPt(n) : n)} />;
        })}
        {falhou && <p className="aviso-erro" role="alert">{falhou}</p>}
        <div className="foto-linha foto-fim">
          <Botao type="button" onClick={fechar}>{t("vt.x.cancelar")}</Botao>
          {/* Carregar aqui tira o foco do campo, que é quando o número escrito conta. */}
          <Botao type="submit" variante="principal" disabled={aFazer}>{t("vt.x.aplicar")}</Botao>
        </div>
      </form>
    </Janela>
  );
}

/** Procurar e substituir no documento todo. Não é uma janela que tape a página: o que se acha vê-se atrás. Por isso as teclas não
    passam daqui: com texto marcado, uma letra a mais escrevia por cima dele. */
export function Procurar({ fechar }: { fechar: () => void }) {
  const { t } = useLingua();
  const [find, setFind] = useState("");
  const [change, setChange] = useState("");
  const [inteira, setInteira] = useState(false);
  const [iguais, setIguais] = useState(false);
  const [diz, setDiz] = useState<{ erro?: boolean; frase: string } | null>(null);
  const p = { find: find.replace(/\^/g, "^^"), wholeWord: inteira, caseSensitive: iguais };
  const correr = async <T,>(id: string, mais: Record<string, unknown>, frase: (r: T) => string | null) => {
    if (!find) return;
    const r = await tentar<T>(id, { ...p, ...mais });
    const f = "feito" in r ? frase(r.feito) : fraseDoErro(t, r.erro);
    setDiz(f ? { erro: "erro" in r, frase: f } : null);
  };
  const seguinte = () => correr<unknown>("find.next", {}, (r) => (r ? null : t("pg.sem_encontrar", { texto: find })));
  const trocar = (first: boolean) => correr<{ count: number }>("find.change", { change: change.replace(/\^/g, "^^"), first }, (r) => (r.count ? t("pg.trocados", { n: r.count }) : t("pg.sem_encontrar", { texto: find })));
  return (
    <form className="pagina-procurar" role="search" onSubmit={(e) => { e.preventDefault(); void seguinte(); }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") fechar(); }}>
      <label className="foto-campo"><span>{t("pg.procurar")}</span><input autoFocus value={find} onChange={(e) => { setFind(e.target.value); setDiz(null); }} /></label>
      <label className="foto-campo"><span>{t("pg.trocar_por")}</span><input value={change} onChange={(e) => setChange(e.target.value)} /></label>
      <div className="foto-linha">
        <label className="foto-visto"><input type="checkbox" checked={inteira} onChange={(e) => setInteira(e.target.checked)} />{t("pg.palavra_inteira")}</label>
        <label className="foto-visto"><input type="checkbox" checked={iguais} onChange={(e) => setIguais(e.target.checked)} />{t("pg.maiusculas_iguais")}</label>
      </div>
      {diz && <p className={diz.erro ? "aviso-erro sem-espaco" : "mut sem-espaco"} role={diz.erro ? "alert" : "status"}>{diz.frase}</p>}
      <div className="foto-linha foto-fim">
        <Botao type="button" onClick={fechar}>{t("f.fechar")}</Botao><Botao type="button" disabled={!find} onClick={() => void trocar(false)}>{t("pg.trocar_todas")}</Botao><Botao type="submit" variante="principal" disabled={!find}>{t("pg.seguinte")}</Botao>
      </div>
    </form>
  );
}

/** Antes de abrir um ficheiro do InDesign: o que muda e o que se perde. Só com um sim é que se abre. */
export function AntesDeAbrir({ caminho, leitura, aceitar, recusar }: { caminho: string; leitura: EmEspera; aceitar: () => void; recusar: () => void }) {
  const { t } = useLingua();
  const graves = leitura.problemas.filter((p) => p.grave);
  const muda = [...frasesDaEspera(t, leitura), ...frasesDosLeves(t, leitura.problemas.filter((p) => !p.grave))];
  return (
    <Janela titulo={t("pg.antes")} fechar={recusar}>
      <span className="mut foto-caminho">{caminho.split(/[\\/]/).pop()}</span>
      {graves.length > 0 && <div className="aviso-erro sem-espaco" role="alert"><Avisos titulo={t("pg.antes.graves")} frases={gruposDeProblemas(graves).map((g) => fraseDoGrupo(t, g))} /></div>}
      {muda.length > 0 && <Avisos titulo={t("pg.antes.muda")} frases={muda} />}
      {graves.length + muda.length === 0 && <p className="sem-espaco">{t("pg.antes.nada")}</p>}
      <p className="mut sem-espaco">{t("pg.antes.copia")}</p>
      <div className="foto-linha foto-fim"><Botao onClick={recusar}>{t("vt.x.cancelar")}</Botao><Botao variante="principal" onClick={aceitar}>{t(graves.length ? "pg.antes.mesmo_assim" : "f.abrir")}</Botao></div>
    </Janela>
  );
}

const FORMATOS = [["pdf_ecra", "pg.x.pdf_ecra", "pdf"], ["pdf_grafica", "pg.x.pdf_grafica", "pdf"], ["idml", "pg.x.idml", "idml"], ["png", "pg.x.png", "png"], ["jpg", "pg.x.jpg", "jpg"]] as const;
type Formato = (typeof FORMATOS)[number][0];
const igual = (a: string, b: string) => a.replace(/\\/g, "/").toLowerCase() === b.replace(/\\/g, "/").toLowerCase();

export function Exportar({ estado, dados, ir, fechar }: { estado: Estado; dados: DadosDoTrabalho; ir: (p: Problema) => void; fechar: () => void }) {
  const { t } = useLingua();
  const [formato, setFormato] = useState<Formato>("pdf_ecra");
  const [ppi, setPpi] = useState(150);
  const [aGravar, setAGravar] = useState(false);
  const [erro, setErro] = useState<ErroDoMotor | null>(null);
  const [feito, setFeito] = useState<Exportado | null>(null);
  const [v, setV] = useState<Verificacao | null>(null);
  /** Cada problema grave aceita-se um a um; se o documento mudar, a chave muda e volta a perguntar-se. */
  const [aceites, setAceites] = useState<string[]>([]);
  const [porCima, setPorCima] = useState<{ caminho: string; ficheiros: string[]; original: boolean; ditos: string[] } | null>(null);
  useEffect(() => {
    let vivo = true;
    verificar().then((x) => vivo && setV(x), (x) => vivo && setErro(paraErro(x)));
    return () => { vivo = false; };
  }, [estado.revisao]);
  const ext = FORMATOS.find((f) => f[0] === formato)![2];
  const graves = v?.problemas.filter((p) => p.grave) ?? [];
  const leves = v ? [...v.problemas.filter((p) => !p.grave), ...v.avisos.filter((p) => formato === "pdf_grafica" || p.codigo === "sinal_em_falta")] : [];
  const perde = v ? frasesDoIdml(t, v.idml) : [];
  const faltam = graves.filter((p) => !aceites.includes(p.chave));

  async function gravar(caminho: string, ditos: string[]) {
    setErro(null);
    setPorCima(null);
    setAGravar(true);
    try {
      await emDia();
      const opcoes = formato === "pdf_grafica" ? { impressao: true } : ext === "png" || ext === "jpg" ? { ppi } : {};
      setFeito(await exportar({ caminho, opcoes, aceites, sobrepor: ditos }));
    } catch (e) {
      const x = paraErro(e);
      const ficheiros = (x.detalhe ?? "").split("\n").filter(Boolean);
      // Com várias páginas em imagem saem vários ficheiros, e a janela do sistema só perguntou pelo que se escreveu.
      if (x.codigo === "ja_existe" && ficheiros.length === 1 && igual(ficheiros[0], caminho) && !ditos.length) return await gravar(caminho, ficheiros);
      if (x.codigo === "e_o_original" || x.codigo === "ja_existe") setPorCima({ caminho, ficheiros, original: x.codigo === "e_o_original", ditos });
      else setErro(x);
    } finally {
      setAGravar(false);
    }
  }
  async function escolher() {
    const nome = `${nomeDeFicheiro(dados.titulo)}.${ext}`;
    const pasta = (await testeGanchos()).exportar; // só nos testes automáticos
    const caminho = pasta ? `${pasta.replace(/[\\/]+$/, "")}/${nome}` : await save({ defaultPath: nome, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (caminho) await gravar(caminho, []);
  }
  const avisos = feito ? frasesDosAvisos(t, feito.avisos) : [];
  return (
    <Janela titulo={t("f.exportar")} fechar={fechar}>
      <label className="foto-campo"><span>{t("f.formato")}</span>
        <select value={formato} data-formato onChange={(e) => { setFormato(e.target.value as Formato); setFeito(null); setErro(null); setPorCima(null); }}>{FORMATOS.map(([id, nome]) => <option key={id} value={id}>{t(nome)}</option>)}</select>
      </label>
      <p className="mut sem-espaco">{t(`pg.g.${formato}` as Chave)}</p>
      {formato === "idml" && !feito && perde.length > 0 && <Avisos titulo={t("f.avisos.gravar")} frases={perde} />}
      {(ext === "png" || ext === "jpg") && <div className="vetor-valores"><Numero nome={t("vt.x.resolucao")} unidade="ppi" valor={ppi} min={36} max={600} onMudar={setPpi} /></div>}
      {!v && !erro && <p className="mut sem-espaco" role="status">{t("pg.a_verificar")}</p>}
      {graves.length > 0 && !feito && (
        <fieldset className="pagina-graves" data-graves={faltam.length}>
          <legend>{t("pg.graves")}</legend>
          {gruposDeProblemas(graves).map((g) => {
            const chaves = g.map((p) => p.chave);
            return (
              <div key={chaves[0]} className="pagina-grave">
                <label className="foto-visto"><input type="checkbox" checked={chaves.every((k) => aceites.includes(k))} onChange={(e) => setAceites((a) => [...a.filter((k) => !chaves.includes(k)), ...(e.target.checked ? chaves : [])])} />{fraseDoGrupo(t, g)}</label>
                {g[0].objecto !== null && <Botao onClick={() => { fechar(); ir(g[0]); }}>{t("pg.ver_onde")}</Botao>}
              </div>
            );
          })}
          <p className="mut sem-espaco">{t("pg.graves_sobre")}</p>
        </fieldset>
      )}
      {leves.length > 0 && !feito && <Avisos titulo={t("pg.leves")} frases={frasesDosLeves(t, leves)} />}
      {porCima && (
        <div className="foto-pergunta" role="alert">
          <p className="sem-espaco">{t(porCima.original ? "pg.original" : "vt.g.ja_existem")}</p>
          {porCima.ficheiros.map((f) => <span key={f} className="mut foto-caminho">{f}</span>)}
          <div className="foto-linha"><Botao variante="principal" onClick={() => void escolher()}>{t("f.original.outro")}</Botao><Botao onClick={() => void gravar(porCima.caminho, [...porCima.ditos, ...porCima.ficheiros])}>{t("f.original.por_cima")}</Botao></div>
        </div>
      )}
      {erro && <p className="aviso-erro sem-espaco" role="alert">{fraseDoErro(t, erro)}</p>}
      {feito && (
        <div role="status" className="foto-feito">
          <b>{t("f.exportado")}</b>
          {feito.caminhos.map((c) => <span key={c} className="mut foto-caminho">{c}</span>)}
          {avisos.length > 0 && <Avisos titulo={t("f.avisos.gravar")} frases={avisos} />}
        </div>
      )}
      {aGravar && <Demora />}
      {!porCima && <div className="foto-linha foto-fim"><Botao onClick={fechar}>{t("f.fechar")}</Botao><Botao variante={feito ? "secundario" : "principal"} disabled={aGravar || !v || faltam.length > 0} onClick={() => void escolher()}>{t(aGravar ? "f.a_gravar" : "f.escolher_onde")}</Botao></div>}
    </Janela>
  );
}
