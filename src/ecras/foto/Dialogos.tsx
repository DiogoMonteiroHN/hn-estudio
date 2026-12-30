// Gravar uma cópia no computador, e entregar na peça.
import { save } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import { TextoAMais } from "../base/TextoAMais";
import { Botao } from "../base/componentes";
import { testeGanchos } from "../corte/api";
import { nomeDeFicheiro } from "../entregar/entrega";
import { pecaNoHub } from "../inicio/hub";
import { Barra, BotaoIc, Janela } from "./campos";
import { aEntregar, calarEntrega, entregarFoto, medidaDaEntrega, recomecarEntrega, useEntregaDaFoto } from "./entregar";
import { medidaDaPeca, MEDIDAS, mesmaForma } from "./medidas";
import { fraseDoErro, frasesDosAvisos } from "./mensagens";
import { motor, paraErro, type ErroDaFoto, type Exportado } from "./motor";
import { textosAMais } from "./textoAMais";
import type { DadosDoTrabalho, Documento } from "./tipos";
import { emDia, versaoDe } from "./trabalho";

const FORMATOS = [["jpg", "JPG"], ["png", "PNG"], ["webp", "WebP"], ["psd", "PSD"]] as const;
type Formato = (typeof FORMATOS)[number][0];
/** O Windows não distingue maiúsculas nem o lado das barras. */
const igual = (a: string | null, b: string) => !!a && a.replace(/\\/g, "/").toLowerCase() === b.replace(/\\/g, "/").toLowerCase();

export function Exportar({ doc, dados, fechar }: { doc: Documento; dados: DadosDoTrabalho; fechar: () => void }) {
  const { t } = useLingua();
  const [formato, setFormato] = useState<Formato>("jpg");
  const [qualidade, setQualidade] = useState(90);
  const outras = MEDIDAS.filter((m) => mesmaForma(m.largura, m.altura, doc.largura, doc.altura) && m.largura !== doc.largura);
  const [largura, setLargura] = useState(doc.largura);
  const [aGravar, setAGravar] = useState(false);
  const [erro, setErro] = useState<ErroDaFoto | null>(null);
  const [feito, setFeito] = useState<Exportado | null>(null);
  /** O sítio escolhido é o do ficheiro original: pergunta-se antes. */
  const [original, setOriginal] = useState<string | null>(null);
  const aMais = textosAMais(doc.camadas);
  const [aceite, setAceite] = useState(false);
  const medida = formato === "psd" ? doc : (outras.find((m) => m.largura === largura) ?? doc);

  async function gravar(caminho: string, porCimaDoOriginal: boolean) {
    setErro(null);
    setOriginal(null);
    if (!porCimaDoOriginal && igual(dados.origem, caminho)) return setOriginal(caminho);
    setAGravar(true);
    try {
      await emDia();
      const pedido = { caminho, qualidade, ...(medida !== doc && { largura: medida.largura, altura: medida.altura }) };
      // Se já existe outro com este nome, a janela do sistema já perguntou; o original é outra conversa.
      const r = await motor.exportar({ ...pedido, sobrepor: porCimaDoOriginal }).catch((e) => {
        if (paraErro(e).codigo === "ja_existe") return motor.exportar({ ...pedido, sobrepor: true });
        throw e;
      });
      setFeito(r);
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

  const avisos = feito ? frasesDosAvisos(t, feito.avisos) : [];
  return (
    <Janela titulo={t("f.exportar")} fechar={fechar}>
      <div className="segmentos" role="group" aria-label={t("f.formato")}>
        {FORMATOS.map(([id, nome]) => <button key={id} type="button" aria-pressed={formato === id} onClick={() => { setFormato(id); setFeito(null); setErro(null); }}>{nome}</button>)}
      </div>
      <p className="mut sem-espaco">{t(`f.formato.${formato}`)}</p>
      {(formato === "jpg" || formato === "webp") && <Barra nome={t("f.qualidade")} valor={qualidade} min={40} max={100} base={90} unidade="%" onMudar={setQualidade} />}
      {outras.length > 0 && formato !== "psd" && (
        <label className="foto-campo"><span>{t("f.medida")}</span>
          <select value={largura} onChange={(e) => setLargura(Number(e.target.value))}>
            <option value={doc.largura}>{doc.largura} × {doc.altura}</option>
            {outras.map((m) => <option key={m.id} value={m.largura}>{t(m.nome)}, {m.largura} × {m.altura}</option>)}
          </select>
        </label>
      )}
      {!feito && <TextoAMais textos={aMais} aceite={aceite} onAceitar={setAceite} />}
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
          <span className="mut foto-caminho">{feito.caminho}</span>
          <span className="mut">{feito.largura} × {feito.altura}, {feito.bytes >= 1e6 ? `${(feito.bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(feito.bytes / 1e3))} KB`}</span>
          {avisos.length > 0 && <Avisos titulo={t("f.avisos.gravar")} frases={avisos} />}
        </div>
      )}
      {!original && <div className="foto-linha foto-fim"><Botao onClick={fechar}>{t("f.fechar")}</Botao><Botao variante={feito ? "secundario" : "principal"} disabled={aGravar || (aMais.length > 0 && !aceite)} onClick={() => void escolher()}>{t(aGravar ? "f.a_gravar" : "f.escolher_onde")}</Botao></div>}
    </Janela>
  );
}

export function Avisos({ titulo, frases }: { titulo?: string; frases: string[] }) {
  return (
    <div className="foto-avisos">
      {titulo && <b>{titulo}</b>}
      <ul>{frases.map((f) => <li key={f}>{f}</li>)}</ul>
    </div>
  );
}

/** Uma entrega que falhou com a janela fechada, ou já com outra peça aberta, também tem de se ver. */
export function EntregaFalhada() {
  const { t } = useLingua();
  const { erro, peca } = useEntregaDaFoto();
  if (!erro) return null;
  return <div className="aviso-erro foto-recado" role="alert"><span className="cresce">{peca && <b>{peca.titulo}: </b>}{t(erro.chave)}{erro.detalhe && ` ${erro.detalhe}`}</span><BotaoIc n="fechar" nome={t("f.fechar")} onClick={calarEntrega} /></div>;
}

export function Entregar({ doc, dados, fechar, recortar }: { doc: Documento; dados: DadosDoTrabalho; fechar: () => void; recortar: (proporcao: number) => void }) {
  const { t } = useLingua();
  const estado = useEntregaDaFoto();
  const [formato, setFormato] = useState<"jpg" | "png">("jpg");
  useEffect(() => void recomecarEntrega(), []);
  const aMais = textosAMais(doc.camadas);
  const [aceite, setAceite] = useState(false);
  const { peca, entrega } = dados;
  if (!peca) return null;
  const medida = medidaDaEntrega(doc.largura, doc.altura, peca.destinos);
  const pedida = medidaDaPeca(peca.destinos);
  const deOutra = !!estado.peca && estado.peca.id !== peca.id;
  const e = deOutra ? { ...estado, passo: "parado" as const, erro: null } : estado;
  const aCorrer = aEntregar(e);
  const espera = deOutra && aEntregar(estado) ? estado.peca : null;
  return (
    <Janela titulo={t("f.entregar")} fechar={fechar}>
      <p className="sem-espaco"><b>{peca.titulo}</b><br /><span className="mut">{medida ? `${medida.largura} × ${medida.altura}` : `${doc.largura} × ${doc.altura}`}</span></p>
      {!medida ? (
        <>
          <p className="aviso-erro sem-espaco" role="alert">{t("f.ent.forma.sobre", { l: doc.largura, a: doc.altura, medida: `${t(pedida.nome)}, ${pedida.largura} × ${pedida.altura}` })}</p>
          <div className="foto-linha foto-fim"><Botao onClick={fechar}>{t("f.fechar")}</Botao><Botao variante="principal" onClick={() => recortar(pedida.largura / pedida.altura)}>{t("f.ent.recortar")}</Botao></div>
        </>
      ) : e.passo === "feito" ? (
        <>
          <p className="sem-espaco" role="status">{t("f.ent.feito")}</p>
          <div className="foto-linha foto-fim"><a className="botao botao-secundario" href={pecaNoHub(peca.id)} target="_blank" rel="noreferrer">{t("f.ent.ver")}</a><Botao variante="principal" onClick={fechar}>{t("f.fechar")}</Botao></div>
        </>
      ) : (
        <>
          <div className="segmentos" role="group" aria-label={t("f.formato")}>
            {(["jpg", "png"] as const).map((f) => <button key={f} type="button" disabled={aCorrer} aria-pressed={formato === f} onClick={() => setFormato(f)}>{f.toUpperCase()}</button>)}
          </div>
          <p className="mut sem-espaco">{t("f.ent.sobre")}</p>
          {doc.largura < medida.largura * 0.9 && <Avisos frases={[t("f.ent.pequena", { l: doc.largura, a: doc.altura })]} />}
          {!aCorrer && <TextoAMais textos={aMais} aceite={aceite} onAceitar={setAceite} />}
          {entrega?.paraAprovar && <p className="mut sem-espaco">{t(entrega.versao === versaoDe(doc) ? "f.ent.ja_igual" : "f.ent.ja_outra")}</p>}
          {espera && <p className="mut sem-espaco" role="status">{t("f.ent.outra", { nome: espera.titulo })}</p>}
          {e.erro && <p className="aviso-erro sem-espaco" role="alert">{t(e.erro.chave)}{e.erro.detalhe && ` ${e.erro.detalhe}`}</p>}
          {aCorrer && <div className="foto-progresso" role="status"><progress value={e.passo === "subir" ? e.fraccao : undefined} max={1} /><span className="mut">{t(`f.ent.${e.passo as "exportar" | "subir" | "aprovar"}`)}</span></div>}
          <div className="foto-linha foto-fim"><Botao onClick={fechar}>{t("f.fechar")}</Botao><Botao variante="principal" disabled={aCorrer || !!espera || (aMais.length > 0 && !aceite)} onClick={() => void entregarFoto(formato, aceite)}>{t("f.entregar")}</Botao></div>
        </>
      )}
    </Janela>
  );
}
