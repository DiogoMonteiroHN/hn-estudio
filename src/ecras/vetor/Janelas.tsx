// As janelas do Vetor: os valores de um comando, e exportar.
import { save } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import type { Chave } from "../../lingua/textos";
import { paraErro, type ErroDoMotor } from "../../motores/erro";
import { Botao } from "../base/componentes";
import { TextoAMais } from "../base/TextoAMais";
import { testeGanchos } from "../corte/api";
import { nomeDeFicheiro } from "../entregar/entrega";
import { Janela } from "../foto/campos";
import { Avisos } from "../foto/Dialogos";
import { fraseDoErro, frasesDosAvisos } from "./mensagens";
import type { Campo, Entrada } from "./comandos";
import { motor, type Exportado } from "./motor";
import type { DadosDoTrabalho } from "./tipos";
import { Demora } from "./Demora";
import { calarErro, emDia, exportar, fazer, vetorAgora, type Estado } from "./trabalho";
import { emMm, emPt } from "./vista";

const UNIDADE: Partial<Record<Campo["tipo"], string>> = { mm: "mm", graus: "°", pct: "%" };
const arredondar = (n: number) => Math.round(n * 1000) / 1000;

/** Um número que se escreve com vírgula ou com ponto. Só conta ao sair do campo ou com Enter. */
export function Numero({ nome, valor, unidade = "", min, max, varios, onMudar, disabled }: {
  nome: string; valor: number | null; unidade?: string; min?: number; max?: number; varios?: string; onMudar: (v: number) => void; disabled?: boolean;
}) {
  const [escrito, setEscrito] = useState<string | null>(null);
  const mostrado = valor === null ? (varios ?? "") : String(arredondar(valor)).replace(".", ",");
  const acabar = () => {
    if (escrito === null) return;
    const n = Number(escrito.replace(",", ".").replace(/[^\d.+-]/g, ""));
    setEscrito(null);
    if (!escrito.trim() || !Number.isFinite(n)) return;
    const v = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
    if (valor === null || Math.abs(v - valor) > 1e-4) onMudar(v);
  };
  return (
    <label className="vetor-numero">
      <span>{nome}</span>
      <input
        inputMode="decimal" value={escrito ?? mostrado} disabled={disabled} aria-label={nome} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setEscrito(e.target.value)} onBlur={acabar}
        onKeyDown={(e) => {
          // No painel, o Enter acaba e o teclado volta ao desenho; numa janela, o Enter é o «Aplicar» dela.
          if (e.key === "Enter") { if (e.currentTarget.closest("dialog")) acabar(); else e.currentTarget.blur(); }
          if (e.key === "Escape") setEscrito(null);
          if ((e.key === "ArrowUp" || e.key === "ArrowDown") && valor !== null) {
            e.preventDefault();
            const passo = (e.shiftKey ? 10 : 1) * (e.key === "ArrowUp" ? 1 : -1);
            onMudar(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, valor + passo)));
          }
        }}
      />
      {unidade && <span className="mut">{unidade}</span>}
    </label>
  );
}

export function Valores({ entrada, fechar }: { entrada: Entrada; fechar: () => void }) {
  const { t } = useLingua();
  const [campos, setCampos] = useState(entrada.campos ?? []);
  const [v, setV] = useState<Record<string, unknown>>(() => Object.fromEntries((entrada.campos ?? []).map((c) => [c.id, c.valor])));
  const [aFazer, setAFazer] = useState(false);
  const [falhou, setFalhou] = useState<string | null>(null);
  // As predefinições de vectorizar são as que o motor tem.
  useEffect(() => {
    if (!entrada.id.startsWith("imageTrace.")) return;
    motor.ler<{ presets: { name: string }[] }>("imageTrace.presets").then(({ presets }) => {
      setCampos((cs) => cs.map((c) => (c.id === "preset" && c.tipo === "escolha" ? { ...c, de: presets.map((p) => ({ valor: p.name, nome: { diz: p.name } })) } : c)));
      setV((x) => ({ ...x, preset: presets[0]?.name }));
    }, () => undefined);
  }, [entrada.id]);
  const mudar = (id: string, x: unknown) => setV((a) => ({ ...a, [id]: x }));
  const aplicar = async () => {
    setAFazer(true);
    const q = await fazer(entrada.id, { ...entrada.p, ...(entrada.monta?.(v) ?? v) });
    setAFazer(false);
    if (q) return fechar();
    // O recado do ecrã fica por trás da janela: a razão diz-se aqui.
    const erro = vetorAgora().erro;
    setFalhou(erro ? fraseDoErro(t, erro) : t("vt.g.nao_deu", { detalhe: "" }));
    calarErro();
  };
  return (
    <Janela titulo={t(entrada.nome).replace("…", "")} fechar={fechar}>
      <form className="vetor-valores" onSubmit={(e) => { e.preventDefault(); void aplicar(); }}>
        {campos.map((c) => {
          const nome = t(c.nome);
          if (c.tipo === "sim_nao") return <label key={c.id} className="foto-visto"><input type="checkbox" checked={!!v[c.id]} onChange={(e) => mudar(c.id, e.target.checked)} />{nome}</label>;
          if (c.tipo === "escolha")
            return (
              <label key={c.id} className="foto-campo"><span>{nome}</span>
                <select value={String(v[c.id] ?? "")} onChange={(e) => mudar(c.id, e.target.value)}>{c.de.map((o) => <option key={o.valor} value={o.valor}>{typeof o.nome === "string" ? t(o.nome) : o.nome.diz}</option>)}</select>
              </label>
            );
          if (c.tipo === "texto") return <label key={c.id} className="foto-campo"><span>{nome}</span><input value={String(v[c.id] ?? "")} onChange={(e) => mudar(c.id, e.target.value)} /></label>;
          if (c.tipo === "tabela") return <label key={c.id} className="vetor-tabela"><span className="mut">{nome}</span><textarea rows={10} spellCheck={false} value={String(v[c.id] ?? "")} onChange={(e) => mudar(c.id, e.target.value)} /></label>;
          const pt = c.tipo === "mm";
          return <Numero key={c.id} nome={nome} unidade={UNIDADE[c.tipo]} valor={pt ? emMm(v[c.id] as number) : (v[c.id] as number)} min={pt && c.min !== undefined ? emMm(c.min) : c.min} max={pt && c.max !== undefined ? emMm(c.max) : c.max} onMudar={(n) => mudar(c.id, pt ? emPt(n) : n)} />;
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

const FORMATOS = [["pdf", "PDF"], ["svg", "SVG"], ["ai", "AI"], ["eps", "EPS"], ["png", "PNG"]] as const;
type Formato = (typeof FORMATOS)[number][0];
const igual = (a: string, b: string) => a.replace(/\\/g, "/").toLowerCase() === b.replace(/\\/g, "/").toLowerCase();

export function Exportar({ estado, dados, fechar }: { estado: Estado; dados: DadosDoTrabalho; fechar: () => void }) {
  const { t } = useLingua();
  const [formato, setFormato] = useState<Formato>("pdf");
  const [marcas, setMarcas] = useState(true);
  const [registo, setRegisto] = useState(false);
  const [barras, setBarras] = useState(false);
  const [sangria, setSangria] = useState(() => emMm(Math.max(...estado.sangria)));
  const [cmyk, setCmyk] = useState(false);
  const [transparente, setTransparente] = useState(true);
  const [ppi, setPpi] = useState(300);
  const [aGravar, setAGravar] = useState(false);
  const [erro, setErro] = useState<ErroDoMotor | null>(null);
  const [feito, setFeito] = useState<Exportado | null>(null);
  /** O que ficou à espera de um sim: para onde, os ficheiros que se perdiam, e se um deles é o que se abriu. */
  const [porCima, setPorCima] = useState<{ caminho: string; ficheiros: string[]; original: boolean; ditos: string[] } | null>(null);
  /** O que está escrito em cada caixa onde não cabe. `null`: ainda não se sabe. Se não se conseguiu ler, pode tentar-se: `gravar` lê outra vez, e sem saber não exporta. */
  const [aMais, setAMais] = useState<string[] | null>(null);
  const [aceite, setAceite] = useState(false);
  const lerAMais = async () => {
    await emDia();
    const v = (await motor.partes()).partes.filter((p) => p.naoCabe).map((p) => p.texto ?? "");
    setAMais(v);
    return v;
  };
  useEffect(() => void lerAMais().catch((x) => setErro(paraErro(x))), [estado.revisao]);
  const pranchetas = (estado.documento.artboards as unknown[]).length;

  const opcoes = (): Record<string, unknown> => {
    if (formato === "pdf") {
      const s = emPt(sangria);
      return {
        bleed: { useDocument: false, top: s, bottom: s, left: s, right: s },
        marks: { trim: marcas, registration: registo, colorBars: barras, pageInfo: false, offset: Math.max(emPt(2), s) },
        cmyk,
      };
    }
    // Com várias pranchetas sai um ficheiro por cada uma; o AI leva-as todas no mesmo.
    const varias = pranchetas > 1;
    if (formato === "png") return { ppi, background: transparente ? "transparent" : "white", ...(varias && { useArtboards: true }) };
    if (formato === "eps" && varias) return { useArtboards: true };
    if (formato === "svg" && varias) return { range: "all" };
    return {};
  };
  /** `ditos`: os ficheiros por cima dos quais já se disse que sim. */
  async function gravar(caminho: string, ditos: string[]) {
    setErro(null);
    setPorCima(null);
    setAGravar(true);
    try {
      if ((await lerAMais()).length && !aceite) return; // o aviso aparece, e decide-se
      setFeito(await exportar({ caminho, opcoes: opcoes(), sobrepor: ditos }));
    } catch (e) {
      const x = paraErro(e);
      const ficheiros = (x.detalhe ?? "").split("\n").filter(Boolean);
      // Com várias pranchetas saem vários ficheiros, e a janela do sistema só perguntou pelo que se escreveu.
      if (x.codigo === "ja_existe" && ficheiros.length === 1 && igual(ficheiros[0], caminho) && !ditos.length) return await gravar(caminho, ficheiros);
      if (x.codigo === "e_o_original" || x.codigo === "ja_existe") setPorCima({ caminho, ficheiros, original: x.codigo === "e_o_original", ditos });
      else setErro(x);
    } finally {
      setAGravar(false);
    }
  }
  async function escolher() {
    const nome = `${nomeDeFicheiro(dados.titulo)}.${formato}`;
    const pasta = (await testeGanchos()).exportar; // só nos testes automáticos
    const caminho = pasta ? `${pasta.replace(/[\\/]+$/, "")}/${nome}` : await save({ defaultPath: nome, filters: [{ name: formato.toUpperCase(), extensions: [formato] }] });
    if (caminho) await gravar(caminho, []);
  }
  const visto = (nome: Chave, v: boolean, por: (b: boolean) => void) => <label className="foto-visto"><input type="checkbox" checked={v} onChange={(e) => por(e.target.checked)} />{t(nome)}</label>;
  const avisos = feito ? frasesDosAvisos(t, feito.avisos) : [];
  return (
    <Janela titulo={t("f.exportar")} fechar={fechar}>
      <div className="segmentos" role="group" aria-label={t("f.formato")}>
        {FORMATOS.map(([id, nome]) => <button key={id} type="button" aria-pressed={formato === id} onClick={() => { setFormato(id); setFeito(null); setErro(null); setPorCima(null); }}>{nome}</button>)}
      </div>
      <p className="mut sem-espaco">{t(`vt.g.${formato}`)}</p>
      {formato === "pdf" && (
        <div className="vetor-valores">
          <Numero nome={t("vt.g.sangria")} unidade="mm" valor={sangria} min={0} max={25} onMudar={setSangria} />
          {visto("vt.g.marcas_de_corte", marcas, setMarcas)}
          {visto("vt.g.marcas_de_registo", registo, setRegisto)}
          {visto("vt.g.barras_de_cor", barras, setBarras)}
          {visto("vt.g.passar_cmyk", cmyk, setCmyk)}
        </div>
      )}
      {formato === "png" && <div className="vetor-valores"><Numero nome={t("vt.x.resolucao")} unidade="ppi" valor={ppi} min={36} max={1200} onMudar={setPpi} />{visto("vt.g.fundo_transparente", transparente, setTransparente)}</div>}
      {!feito && <TextoAMais textos={aMais ?? []} aceite={aceite} onAceitar={setAceite} />}
      {porCima && (
        <div className="foto-pergunta" role="alert">
          <p className="sem-espaco">{t(porCima.original ? "f.original.sobre" : "vt.g.ja_existem")}</p>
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
      {!porCima && <div className="foto-linha foto-fim"><Botao onClick={fechar}>{t("f.fechar")}</Botao><Botao variante={feito ? "secundario" : "principal"} disabled={aGravar || (!aMais && !erro) || (!!aMais?.length && !aceite)} onClick={() => void escolher()}>{t(aGravar ? "f.a_gravar" : "f.escolher_onde")}</Botao></div>}
    </Janela>
  );
}
