// O módulo Modelos: os da equipa, os deste computador e os que vêm com o programa. Começar um trabalho nunca mexe no modelo.
import { useEffect, useMemo, useState } from "react";
import { paraErro, type ErroDoMotor } from "../../motores/erro";
import { Botao, Cabecalho } from "../base/componentes";
import { Icone } from "../base/Icone";
import { useNavegacao } from "../base/navegacao";
import { useSessaoDoHub } from "../inicio/hub";
import { MEDIDAS } from "../foto/medidas";
import { useMarcas } from "../vetor/doHub";
import { DA_FERRAMENTA, Miniatura, useTextos } from "./comum";
import { filtrar, nomeDaCopia, type Filtros } from "./lista";
import { api, useModelos } from "./fontes";
import { Apagar, Comecar, MudarNome, Partilhar } from "./Janelas";
import type { Modelo } from "./tipos";
import "./modelos.css";

const SEM_FILTROS: Filtros = { nome: "", marca: "", medida: "", ferramenta: "" };
type Aberta = "comecar" | "peca" | "nome" | "apagar" | "partilhar";

export function Modelos() {
  const { t, n, erro: dizer, medida } = useTextos();
  const nav = useNavegacao();
  const { quem } = useSessaoDoHub();
  const { marcas, erro: semMarcas } = useMarcas();
  const { meus, equipa, porTrazer, semTrazer, reler, todos } = useModelos(quem, t);
  const [filtros, setFiltros] = useState(SEM_FILTROS);
  const [chave, setChave] = useState<string | null>(null);
  const [aberta, setAberta] = useState<{ qual: Aberta; m: Modelo } | null>(null);
  /** A janela trata do modelo em que se carregou, mesmo que a lista mude por trás dela. */
  const abrir = (qual: Aberta, m: Modelo) => () => setAberta({ qual, m });
  const [erro, setErro] = useState<ErroDoMotor | null>(null);
  const [dito, setDito] = useState<string | null>(null);
  const [pode, setPode] = useState({ partilhar: false, retirar: false });
  useEffect(() => {
    setPode({ partilhar: false, retirar: false });
    // Sem resposta fica-se sem os botões, que é o lado seguro; o Hub volta a confirmar ao gravar.
    if (quem) void api.pode().then(setPode, () => undefined);
  }, [quem]);
  const vistos = useMemo(() => filtrar(todos, filtros), [todos, filtros]);
  const escolhido = vistos.find((m) => m.chave === chave) ?? vistos[0] ?? null;
  const nomeDaMarca = (c: string | null) => (c ? (marcas.find((m) => m.codigo === c)?.nome ?? c) : t("md.sem_marca"));
  const comFiltros = Object.values(filtros).some(Boolean);
  const mudar = (m: Partial<Filtros>) => setFiltros((f) => ({ ...f, ...m }));

  async function duplicar(m: Modelo) {
    if (!m.ficha || !m.caminho) return;
    setErro(null);
    try {
      const nome = nomeDaCopia(m.nome, todos.map((x) => x.nome), t("md.copia"));
      const { equipa: _, ...ficha } = m.ficha;
      const novo = await api.duplicar(m.caminho, { ...ficha, nome, versao: 1, guardado_em: new Date().toISOString(), por: quem?.nome ?? null });
      setFiltros(SEM_FILTROS);
      setChave(`c:${novo.caminho}`);
      setDito(t("md.duplicado", { nome }));
      reler();
    } catch (e) {
      setErro(paraErro(e));
    }
  }
  const feito = (frase: string, outra?: string | null) => { setAberta(null); setErro(null); setDito(frase); if (outra !== undefined) setChave(outra); reler(); };
  const etiqueta = (m: Modelo) => <span className={`chip ${m.de === "equipa" ? "chip-ok" : ""}`.trim()}>{t(`md.de.${m.de}`)}</span>;

  return (
    <div className="ecra modelos">
      <Cabecalho titulo={t("m.modelos")} sobre={t("md.sobre")}><Botao variante="principal" onClick={() => nav.ir("modelosGuardar")}>{t("md.guardar_trabalho")}</Botao></Cabecalho>
      <div className="modelos-filtros" role="search">
        <input className="campo cresce" type="search" value={filtros.nome} onChange={(e) => mudar({ nome: e.target.value })} placeholder={t("md.procurar")} aria-label={t("md.procurar")} />
        <select className="campo" aria-label={t("md.marca")} value={filtros.marca} onChange={(e) => mudar({ marca: e.target.value })}>
          <option value="">{t("md.todas_marcas")}</option>
          {marcas.map((m) => <option key={m.codigo} value={m.codigo}>{m.nome}</option>)}
        </select>
        <select className="campo" aria-label={t("md.destino")} value={filtros.medida} onChange={(e) => mudar({ medida: e.target.value as Filtros["medida"] })}>
          <option value="">{t("md.todos_destinos")}</option>
          {MEDIDAS.map((m) => <option key={m.id} value={m.id}>{t(m.nome)}</option>)}
        </select>
        <select className="campo" aria-label={t("md.ferramenta")} value={filtros.ferramenta} onChange={(e) => mudar({ ferramenta: e.target.value as Filtros["ferramenta"] })}>
          <option value="">{t("md.todas_ferramentas")}</option>
          <option value="foto">{t("m.foto")}</option><option value="vetor">{t("m.vetor")}</option>
        </select>
      </div>

      {!quem && <p className="mut sem-espaco">{t("md.sem_sessao")}</p>}
      {semMarcas && <p className="aviso-erro sem-espaco" role="alert">{t("md.nao_li_marcas")}</p>}
      {equipa?.erro && <p className="aviso-erro sem-espaco" role="alert">{t("md.nao_li_equipa")} {dizer(equipa.erro)} <Botao onClick={reler}>{t("md.tentar")}</Botao></p>}
      {meus?.erro && <p className="aviso-erro sem-espaco" role="alert">{t("md.nao_li_meus")} {dizer(meus.erro)} <Botao onClick={reler}>{t("md.tentar")}</Botao></p>}
      {equipa?.deAntes && equipa.lista.length > 0 && <p className="mut sem-espaco">{t("md.equipa_de_antes")}</p>}
      {quem && (!equipa || (equipa.deAntes && !equipa.erro)) && <p className="mut sem-espaco" role="status">{t("md.a_ler_equipa")}</p>}
      {porTrazer > 0 && <p className="mut sem-espaco" role="status">{n("md.a_trazer", porTrazer)}</p>}
      {semTrazer && <p className="aviso-erro sem-espaco" role="alert">{t("md.nao_trouxe")} {dizer(semTrazer)}</p>}
      {erro && <p className="aviso-erro sem-espaco" role="alert">{dizer(erro)}</p>}
      {dito && <p className="modelos-dito sem-espaco" role="status">{dito}</p>}

      <div className="modelos-corpo">
        <div className="cresce">
          {vistos.length === 0 && <p className="mut" role="status">{t("md.nenhum")} {comFiltros && <Botao onClick={() => setFiltros(SEM_FILTROS)}>{t("md.limpar")}</Botao>}</p>}
          <ul className="modelos-grelha" aria-label={t("m.modelos")}>
            {vistos.map((m) => (
              <li key={m.chave}>
                <button type="button" className="modelos-cartao" aria-pressed={m === escolhido} onClick={() => { setChave(m.chave); setErro(null); setDito(null); }}>
                  <Miniatura src={m.ficha?.miniatura} />
                  <b>{m.nome}</b>
                  <span className="mut pequeno">{m.ficha ? m.ficha.medidas.map((x) => medida(x).nome).join(" · ") : t("md.por_trazer")}</span>
                  <span className="modelos-pe">{etiqueta(m)}{m.ficha && <span className="modelos-ferramenta" title={t(DA_FERRAMENTA[m.ficha.ferramenta])}><Icone nome={m.ficha.ferramenta} tamanho={16} /><span className="so-leitor">{t(DA_FERRAMENTA[m.ficha.ferramenta])}</span></span>}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        {escolhido && (
          <aside className="cartao modelos-detalhe" aria-label={escolhido.nome}>
            <Miniatura src={escolhido.ficha?.miniatura} tamanho={40} />
            <h2>{escolhido.nome}</h2>
            <Versao m={escolhido} marca={nomeDaMarca(escolhido.marca)} />
            {escolhido.ficha ? (
              <>
                <ul className="modelos-partes" aria-label={t("md.partes")}>
                  {escolhido.ficha.partes.map((p, i) => <li key={i}><span className="cresce">{p.nome}</span><span className={`chip ${p.muda ? "chip-ok" : ""}`.trim()}>{t(p.muda ? "md.muda" : "md.preso")}</span></li>)}
                </ul>
                <Botao variante="principal" onClick={abrir("comecar", escolhido)}>{t("md.comecar")}</Botao>
                {escolhido.ficha.ferramenta === "foto" && <Botao onClick={abrir("peca", escolhido)}>{t("md.comecar_peca")}</Botao>}
              </>
            ) : <p className="mut sem-espaco">{t(escolhido.de === "computador" ? "md.e.modelo_estragado" : "md.por_trazer.sobre")}</p>}
            <div className="foto-linha">
              {escolhido.de === "computador" && pode.partilhar && escolhido.ficha && <Botao onClick={abrir("partilhar", escolhido)}>{t("md.partilhar")}</Botao>}
              {escolhido.de !== "programa" && escolhido.ficha && <Botao onClick={() => void duplicar(escolhido)}>{t("md.duplicar")}</Botao>}
              {(escolhido.de === "computador" || (escolhido.de === "equipa" && pode.partilhar)) && <Botao onClick={abrir("nome", escolhido)}>{t("md.mudar_nome")}</Botao>}
              {escolhido.de === "computador" && <Botao onClick={abrir("apagar", escolhido)}>{t("md.apagar")}</Botao>}
              {escolhido.de === "equipa" && pode.retirar && <Botao onClick={abrir("apagar", escolhido)}>{t("md.retirar")}</Botao>}
            </div>
          </aside>
        )}
      </div>

      {(aberta?.qual === "comecar" || aberta?.qual === "peca") && <Comecar modelo={aberta.m} comPeca={aberta.qual === "peca"} fechar={() => setAberta(null)} />}
      {aberta?.qual === "nome" && <MudarNome modelo={aberta.m} fechar={() => setAberta(null)} feito={(nome, c) => feito(t("md.nome_mudado", { nome }), c)} />}
      {aberta?.qual === "apagar" && <Apagar modelo={aberta.m} fechar={() => setAberta(null)} feito={() => feito(t(aberta.m.de === "equipa" ? "md.retirado" : "md.apagado", { nome: aberta.m.nome }), null)} />}
      {aberta?.qual === "partilhar" && <Partilhar modelo={aberta.m} marca={nomeDaMarca(aberta.m.marca)} usoDeAgora={equipa?.deAntes ? undefined : todos.find((x) => x.equipa && x.equipa.id === aberta.m.ficha?.equipa?.id)?.equipa?.uso} fechar={() => setAberta(null)} feito={() => feito(t("md.partilhado", { nome: aberta.m.nome }), null)} />}
    </div>
  );
}

function Versao({ m, marca }: { m: Modelo; marca: string }) {
  const { t, dia } = useTextos();
  if (m.de === "programa") return <p className="mut sem-espaco">{t("md.de.programa.sobre")}</p>;
  const quando = dia(m.ficha?.guardado_em ?? m.equipa?.em);
  // O Hub só diz quem partilhou a primeira: numa versão nova, dizer esse nome era enganar.
  const por = m.equipa ? (m.ficha && m.ficha.versao > 1 ? null : m.equipa.por) : m.ficha?.por;
  return (
    <p className="mut sem-espaco">
      {m.ficha && t("md.versao", { n: m.ficha.versao })}{quando && ` · ${quando}`}{por && ` · ${t("md.guardado_por", { nome: por })}`}<br />
      {marca}{m.de === "computador" && m.ficha?.equipa && <><br />{t("md.versao_por_partilhar")}</>}
    </p>
  );
}
