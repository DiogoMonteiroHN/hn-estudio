// Vetor › Desenhos: começar uma folha com medida, trazer um ficheiro que já existe, e os trabalhos deste computador.
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import type { Chave } from "../../lingua/textos";
import { Botao, Cabecalho, Cartao } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import type { LogoDaMarca } from "../capa/marca";
import { testeGanchos } from "../corte/api";
import { Demora } from "./Demora";
import { Escolha } from "./Painel";
import { Ic } from "../foto/icones";
import { Numero } from "./Janelas";
import { ABRE, lerLogotipo } from "./Marca";
import { useMarcas, usePedidosDePlaca, type PedidoDePlaca } from "./doHub";
import { modeloDaPlaca } from "./placa";
import { fraseDoErro } from "./mensagens";
import { motor } from "./motor";
import type { Trabalho } from "./tipos";
import { abrirBytes, abrirFicheiro, abrirTrabalho, comecar, useVetor } from "./trabalho";
import { emPt } from "./vista";
import "../foto/foto.css";
import "./vetor.css";

/** Em milímetros. A placa é só um tamanho de partida: a medida da verdadeira ainda não a temos. */
export const MEDIDAS: { id: string; nome: Chave; largura: number; altura: number }[] = [
  { id: "a4", nome: "vt.g.a4", largura: 210, altura: 297 },
  { id: "logotipo", nome: "vt.g.quadrado", largura: 100, altura: 100 },
  { id: "placa", nome: "vt.g.placa", largura: 300, altura: 200 },
  { id: "cartao", nome: "vt.g.cartao", largura: 85, altura: 55 },
];

export function Pagina() {
  const { t, lingua } = useLingua();
  const nav = useNavegacao();
  const v = useVetor();
  const marcas = useMarcas();
  const placas = usePedidosDePlaca(marcas.quem);
  const [falhou, setFalhou] = useState<string | null>(null);
  const [trabalhos, setTrabalhos] = useState<Trabalho[]>([]);
  const [quantos, setQuantos] = useState(24);
  const [largura, setLargura] = useState(210);
  const [altura, setAltura] = useState(297);
  useEffect(() => {
    let vivo = true;
    motor.trabalhos().then((x) => vivo && setTrabalhos(x), () => undefined);
    return () => { vivo = false; };
  }, []);
  const ocupado = v.fase === "a_abrir";
  /** Abre-se aqui, e só se muda de ecrã se abrir: um erro lê-se ao lado do botão em que se carregou. */
  const abrir = async (f: () => Promise<boolean>) => { if (!ocupado && (await f())) nav.ir("vetorEditar"); };
  const trazer = async () => {
    const c = window.__hnTeste?.vetorAbrir ?? (await testeGanchos()).vetor ?? (await open({ multiple: false, filters: [{ name: t("vt.g.ficheiros"), extensions: ABRE }] }));
    if (typeof c === "string") await abrir(() => abrirFicheiro(c));
  };
  const nova = (l: number, a: number, titulo: string) => void abrir(() => comecar({ largura: emPt(l), altura: emPt(a), titulo }));
  const abrirLogotipo = (l: LogoDaMarca) =>
    void abrir(async () => {
      setFalhou(null);
      try { return await abrirBytes(await lerLogotipo(l), l.formato.toLowerCase(), l.nome); } catch (x) { setFalhou(String(x)); return false; }
    });
  const abrirPlaca = (p: PedidoDePlaca) =>
    void abrir(() => abrirBytes(new TextEncoder().encode(modeloDaPlaca(p, { parceiro: t("vt.g.placa_parceiro"), escalao: t("vt.g.placa_escalao"), ano: t("vt.g.placa_ano"), aviso: t("vt.g.placa_aviso") })), "svg", p.titulo));
  const logotipos = marcas.marca.tipo === "lida" ? marcas.marca.marca.logotipos.filter((l) => ABRE.includes(l.formato.toLowerCase())) : [];
  // Os que têm desenho por dentro primeiro: um PNG abre, mas é só uma imagem.
  const desenho = (l: LogoDaMarca) => ["SVG", "AI", "EPS", "PDF"].includes(l.formato.toUpperCase());
  const dia = (ms: number) => new Date(ms).toLocaleDateString(lingua === "pt" ? "pt-PT" : lingua, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="ecra foto-pagina">
      <Cabecalho titulo={t("m.vetor")}><Botao variante="principal" disabled={ocupado} onClick={() => void trazer()}>{t("f.trazer")}</Botao></Cabecalho>
      {v.erro && <p className="aviso-erro sem-espaco" role="alert">{fraseDoErro(t, v.erro)}</p>}
      {ocupado && <div className="vetor-a-abrir"><p className="mut sem-espaco" role="status">{t("f.a_abrir")}</p><Demora /></div>}
      <Cartao titulo={t("f.comecar")}>
        <div className="foto-medidas">
          {MEDIDAS.map((m) => (
            <button key={m.id} type="button" disabled={ocupado} data-medida={m.id} onClick={() => nova(m.largura, m.altura, t(m.nome))}>
              <span className="foto-medida-forma"><span style={{ aspectRatio: `${m.largura} / ${m.altura}`, [m.largura > m.altura ? "width" : "height"]: "100%" }} /></span>
              <b>{t(m.nome)}</b><span className="mut">{m.largura} × {m.altura} mm</span>
            </button>
          ))}
          <form className="vetor-medida-sua" onSubmit={(e) => { e.preventDefault(); nova(largura, altura, t("m.vetor")); }}>
            <b>{t("vt.g.tamanho_seu")}</b>
            <Numero nome={t("vt.x.largura")} unidade="mm" min={1} max={5000} valor={largura} onMudar={setLargura} />
            <Numero nome={t("vt.x.altura")} unidade="mm" min={1} max={5000} valor={altura} onMudar={setAltura} />
            <Botao type="submit" disabled={ocupado}>{t("vt.g.criar")}</Botao>
          </form>
        </div>
      </Cartao>
      <Cartao titulo={t("vt.g.logotipos")}>
        {!marcas.quem ? <p className="mut sem-espaco">{t("vt.g.sem_marca")}</p> : (
          <>
            {marcas.codigo && <div className="vetor-que-marca"><Escolha nome={t("vt.x.marca")} valor={marcas.codigo} de={marcas.marcas.map((m) => [m.codigo, m.nome])} onMudar={marcas.escolher} /></div>}
            {(falhou || marcas.erro || marcas.marca.tipo === "indisponivel") && <p className="aviso-erro sem-espaco" role="alert">{falhou ?? marcas.erro ?? (marcas.marca.tipo === "indisponivel" && marcas.marca.motivo)}</p>}
            <ul className="vetor-lista vetor-logotipos">{[...logotipos.filter(desenho), ...logotipos.filter((l) => !desenho(l))].map((l) => (
              <li key={l.id}><button type="button" disabled={ocupado} onClick={() => abrirLogotipo(l)}><span className="cresce">{l.nome}</span><span className="mut">{desenho(l) ? l.formato : `${l.formato} · ${t("vt.g.so_imagem")}`}</span></button></li>
            ))}</ul>
          </>
        )}
      </Cartao>
      {marcas.quem && (
        <Cartao titulo={t("vt.g.placas")}>
          {placas.erro ? <p className="aviso-erro sem-espaco" role="alert">{placas.erro}</p> : placas.lido?.length === 0 ? <p className="mut sem-espaco">{t("vt.g.placas_vazio")}</p> : (
            <>
              <p className="mut sem-espaco">{t("vt.g.modelo_exemplo")}</p>
              <ul className="vetor-lista">{placas.lido?.map((p) => (
                <li key={p.id}><button type="button" disabled={ocupado} data-placa={p.id} onClick={() => abrirPlaca(p)}><span className="cresce">{p.titulo}</span><span className="mut">{p.feito ? t("vt.g.placa_feita") : p.prazo && t("vt.g.placa_prazo", { dia: p.prazo.split("-").reverse().join("/") })}</span></button></li>
              ))}</ul>
            </>
          )}
        </Cartao>
      )}
      <Cartao titulo={t("f.recentes")}>
        {trabalhos.length === 0 ? <p className="mut sem-espaco">{t("vt.g.recentes_vazio")}</p> : (
          <div className="foto-recentes">
            {trabalhos.slice(0, quantos).map((x) => (
              <button key={x.caminho} type="button" disabled={ocupado} onClick={() => void abrir(() => abrirTrabalho(x))}>
                <span className="foto-miniatura">{x.dados?.miniatura ? <img src={x.dados.miniatura} alt="" /> : <Ic n="forma" tamanho={28} />}</span>
                <b>{x.dados?.titulo ?? x.caminho.split(/[\\/]/).pop()?.replace(/\.hnvetor$/, "")}</b><span className="mut">{dia(x.mexido_ms)}</span>
              </button>
            ))}
          </div>
        )}
        {trabalhos.length > quantos && <div className="foto-linha"><Botao onClick={() => setQuantos((n) => n + 24)}>{t("f.ver_mais")}</Botao></div>}
      </Cartao>
    </div>
  );
}
