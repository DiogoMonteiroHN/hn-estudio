// As janelas do Vetor: os valores de um comando, e exportar.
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
import { fraseDoErro, frasesDosAvisos } from "./mensagens";
import type { Campo, Entrada } from "./comandos";
import { motor, type Exportado } from "./motor";
import type { DadosDoTrabalho } from "./tipos";
import { emDia, fazer, type Estado } from "./trabalho";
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
          if (e.key === "Enter") acabar();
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
    if (q) fechar();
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
          const pt = c.tipo === "mm";
          return <Numero key={c.id} nome={nome} unidade={UNIDADE[c.tipo]} valor={pt ? emMm(v[c.id] as number) : (v[c.id] as number)} min={c.min} max={c.max} onMudar={(n) => mudar(c.id, pt ? emPt(n) : n)} />;
        })}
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
const igual = (a: string | null, b: string) => !!a && a.replace(/\\/g, "/").toLowerCase() === b.replace(/\\/g, "/").toLowerCase();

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
  const [original, setOriginal] = useState<string | null>(null);

  const opcoes = (): Record<string, unknown> => {
    if (formato === "pdf") {
      const s = emPt(sangria);
      return {
        bleed: { useDocument: false, top: s, bottom: s, left: s, right: s },
        marks: { trim: marcas, registration: registo, colorBars: barras, pageInfo: false, offset: Math.max(emPt(2), s) },
        ...(cmyk && { output: { conversion: "convertToDestination" } }),
      };
    }
    if (formato === "png") return { ppi, transparent: transparente };
    return {};
  };
  async function gravar(caminho: string, porCima: boolean) {
    setErro(null);
    setOriginal(null);
    if (!porCima && igual(dados.origem, caminho)) return setOriginal(caminho);
    setAGravar(true);
    try {
      await emDia();
      const pedido = { caminho, opcoes: opcoes() };
      // Se já existe outro com este nome, a janela do sistema já perguntou. O original é outra conversa.
      setFeito(await motor.exportar({ ...pedido, sobrepor: porCima }).catch((e) => {
        if (paraErro(e).codigo === "ja_existe") return motor.exportar({ ...pedido, sobrepor: true });
        throw e;
      }));
    } catch (e) {
      const x = paraErro(e);
      if (x.codigo === "e_o_original") setOriginal(caminho);
      else setErro(x);
    } finally {
      setAGravar(false);
    }
  }
  async function escolher() {
    const nome = `${nomeDeFicheiro(dados.titulo)}.${formato}`;
    const pasta = (await testeGanchos()).exportar; // só nos testes automáticos
    const caminho = pasta ? `${pasta.replace(/[\\/]+$/, "")}/${nome}` : await save({ defaultPath: nome, filters: [{ name: formato.toUpperCase(), extensions: [formato] }] });
    if (caminho) await gravar(caminho, false);
  }
  const visto = (nome: Chave, v: boolean, por: (b: boolean) => void) => <label className="foto-visto"><input type="checkbox" checked={v} onChange={(e) => por(e.target.checked)} />{t(nome)}</label>;
  const avisos = feito ? frasesDosAvisos(t, feito.avisos) : [];
  return (
    <Janela titulo={t("f.exportar")} fechar={fechar}>
      <div className="segmentos" role="group" aria-label={t("f.formato")}>
        {FORMATOS.map(([id, nome]) => <button key={id} type="button" aria-pressed={formato === id} onClick={() => { setFormato(id); setFeito(null); setErro(null); setOriginal(null); }}>{nome}</button>)}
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
      {original && (
        <div className="foto-pergunta" role="alert">
          <p className="sem-espaco">{t("f.original.sobre")}</p>
          <div className="foto-linha"><Botao variante="principal" onClick={() => void escolher()}>{t("f.original.outro")}</Botao><Botao onClick={() => void gravar(original, true)}>{t("f.original.por_cima")}</Botao></div>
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
      {!original && <div className="foto-linha foto-fim"><Botao onClick={fechar}>{t("f.fechar")}</Botao><Botao variante={feito ? "secundario" : "principal"} disabled={aGravar} onClick={() => void escolher()}>{t(aGravar ? "f.a_gravar" : "f.escolher_onde")}</Botao></div>}
    </Janela>
  );
}
