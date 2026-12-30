// Página › Documentos: começar um documento com medida, trazer um do InDesign, e os trabalhos deste computador.
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import type { Chave } from "../../lingua/textos";
import { Botao, Cabecalho, Cartao } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { testeGanchos } from "../corte/api";
import { Ic } from "../foto/icones";
import { Numero } from "../vetor/Janelas";
import { Demora } from "./Demora";
import { AntesDeAbrir } from "./Janelas";
import { fraseDoErro } from "./mensagens";
import { motor } from "./motor";
import type { Trabalho } from "./tipos";
import { abrirTrabalho, aceitarFicheiro, comecar, lerFicheiro, recusarFicheiro, usePagina } from "./trabalho";
import { emPt } from "./vista";
import "../foto/foto.css";
import "../vetor/vetor.css";
import "./pagina.css";

interface Medida { id: string; nome: Chave; largura: number; altura: number; paginas: number; frente: boolean; margens: number; colunas: number }
/** Em milímetros. Pontos de partida, com 3 mm de sangria; a gráfica de cada trabalho pode pedir outra coisa. */
const MEDIDAS: Medida[] = [
  { id: "folheto", nome: "pg.m.folheto", largura: 210, altura: 297, paginas: 2, frente: false, margens: 12, colunas: 2 },
  { id: "a5", nome: "pg.m.a5", largura: 148, altura: 210, paginas: 8, frente: true, margens: 12, colunas: 1 },
  { id: "catalogo", nome: "pg.m.catalogo", largura: 210, altura: 297, paginas: 16, frente: true, margens: 15, colunas: 3 },
  { id: "manual", nome: "pg.m.manual", largura: 210, altura: 297, paginas: 12, frente: false, margens: 20, colunas: 1 },
];

export function Pagina() {
  const { t, lingua } = useLingua();
  const nav = useNavegacao();
  const v = usePagina();
  const [trabalhos, setTrabalhos] = useState<Trabalho[] | null>(null);
  const [semLista, setSemLista] = useState<string | null>(null);
  const [quantos, setQuantos] = useState(24);
  const [sua, setSua] = useState<Medida>({ id: "sua", nome: "vt.g.tamanho_seu", largura: 210, altura: 297, paginas: 4, frente: true, margens: 12, colunas: 1 });
  useEffect(() => {
    let vivo = true;
    motor.trabalhos().then((x) => vivo && setTrabalhos(x), (x) => vivo && setSemLista(fraseDoErro(t, x)));
    return () => { vivo = false; };
  }, [t]);
  const ocupado = v.fase === "a_abrir";
  /** Abre-se aqui, e só se muda de ecrã se abrir: um erro lê-se ao lado do botão em que se carregou. */
  const abrir = async (f: () => Promise<boolean>) => { if (!ocupado && (await f())) nav.ir("paginaEditar"); };
  const trazer = async () => {
    const c = window.__hnTeste?.paginaAbrir ?? (await testeGanchos()).pagina ?? (await open({ multiple: false, filters: [{ name: "InDesign", extensions: ["indd", "indt", "idml"] }] }));
    if (typeof c === "string") await abrir(() => lerFicheiro(c));
  };
  const nova = (m: Medida) => void abrir(() => comecar({ titulo: t(m.id === "sua" ? "m.pagina" : m.nome), largura: emPt(m.largura), altura: emPt(m.altura), paginas: Math.round(m.paginas), frente: m.frente, margens: emPt(m.margens), colunas: Math.round(m.colunas), intervalo: emPt(5), sangria: emPt(3) }));
  const campo = (nome: Chave, k: "largura" | "altura" | "paginas" | "margens" | "colunas", min: number, max: number, unidade?: string) => <Numero nome={t(nome)} unidade={unidade} min={min} max={max} valor={sua[k]} onMudar={(n) => setSua((s) => ({ ...s, [k]: n }))} />;
  const dia = (ms: number) => new Date(ms).toLocaleDateString(lingua === "pt" ? "pt-PT" : lingua, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="ecra foto-pagina pagina-entrada">
      <Cabecalho titulo={t("m.pagina")}><Botao variante="principal" disabled={ocupado} onClick={() => void trazer()}>{t("pg.trazer")}</Botao></Cabecalho>
      <p className="mut sem-espaco">{t("pg.trazer_sobre")}</p>
      {v.erro && <p className="aviso-erro sem-espaco" role="alert">{fraseDoErro(t, v.erro)}</p>}
      {ocupado && <div className="vetor-a-abrir"><p className="mut sem-espaco" role="status">{t("f.a_abrir")}</p><Demora /></div>}
      <Cartao titulo={t("f.comecar")}>
        <div className="foto-medidas">
          {MEDIDAS.map((m) => (
            <button key={m.id} type="button" disabled={ocupado} data-medida={m.id} onClick={() => nova(m)}>
              <span className="foto-medida-forma"><span style={{ aspectRatio: `${m.largura * (m.frente ? 2 : 1)} / ${m.altura}`, [m.frente ? "width" : "height"]: "100%" }} /></span>
              <b>{t(m.nome)}</b><span className="mut">{m.largura} × {m.altura} mm · {t("pg.n_paginas", { n: m.paginas })}</span>
            </button>
          ))}
          <form className="vetor-medida-sua" onSubmit={(e) => { e.preventDefault(); nova(sua); }}>
            <b>{t("vt.g.tamanho_seu")}</b>
            <div className="vetor-dois">
              {campo("vt.x.largura", "largura", 5, 5000, "mm")}{campo("vt.x.altura", "altura", 5, 5000, "mm")}
              {campo("pg.menu.paginas", "paginas", 1, 999)}{campo("vt.x.colunas", "colunas", 1, 40)}{campo("pg.x.margens", "margens", 0, 500, "mm")}
            </div>
            <label className="foto-visto"><input type="checkbox" checked={sua.frente} onChange={(e) => setSua((s) => ({ ...s, frente: e.target.checked }))} />{t("pg.x.frente")}</label>
            <Botao type="submit" disabled={ocupado}>{t("vt.g.criar")}</Botao>
          </form>
        </div>
      </Cartao>
      <Cartao titulo={t("f.recentes")}>
        {semLista ? <p className="aviso-erro sem-espaco" role="alert">{semLista}</p> : trabalhos?.length === 0 ? <p className="mut sem-espaco">{t("vt.g.recentes_vazio")}</p> : (
          <div className="foto-recentes">
            {trabalhos?.slice(0, quantos).map((x) => (
              <button key={x.caminho} type="button" disabled={ocupado} onClick={() => void abrir(() => abrirTrabalho(x))}>
                <span className="foto-miniatura">{x.dados?.miniatura ? <img src={x.dados.miniatura} alt="" /> : <Ic n="texto" tamanho={28} />}</span>
                <b>{x.dados?.titulo ?? x.caminho.split(/[\\/]/).pop()?.replace(/\.hnpagina$/, "")}</b><span className="mut">{dia(x.mexido_ms)}</span>
              </button>
            ))}
          </div>
        )}
        {(trabalhos?.length ?? 0) > quantos && <div className="foto-linha"><Botao onClick={() => setQuantos((n) => n + 24)}>{t("f.ver_mais")}</Botao></div>}
      </Cartao>
      {v.espera && <AntesDeAbrir caminho={v.espera.caminho} leitura={v.espera.leitura} aceitar={() => void abrir(aceitarFicheiro)} recusar={() => void recusarFicheiro()} />}
    </div>
  );
}
