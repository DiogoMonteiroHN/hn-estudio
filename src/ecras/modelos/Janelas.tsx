// As janelas do módulo: começar um trabalho, mudar o nome, apagar ou retirar, e partilhar com a equipa.
import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { paraErro, type ErroDoMotor } from "../../motores/erro";
import { Botao } from "../base/componentes";
import { eDaFoto } from "../base/modulos";
import { useNavegacao } from "../base/navegacao";
import { Janela } from "../foto/campos";
import { medidaDaPeca, semForma } from "../foto/medidas";
import { motor as motorDaFoto } from "../foto/motor";
import type { PecaDaFoto, Trabalho } from "../foto/tipos";
import { abrirPeca, daFoto, fotoAgora } from "../foto/trabalho";
import { useFilaDoHub, useSessaoDoHub } from "../inicio/hub";
import { Entrar } from "../inicio/LigacaoAoHub";
import { EscolherMedidas, useAbrirNoEditor, useTextos } from "./comum";
import { abrirConjunto, comecarDoModelo } from "./conjunto";
import { api } from "./fontes";
import type { IdDaMedida, Modelo, TrabalhoDoConjunto } from "./tipos";

const ABERTAS = ["por_fazer", "em_edicao", "alteracoes_pedidas"];

export function Comecar({ modelo, comPeca, fechar }: { modelo: Modelo; comPeca: boolean; fechar: () => void }) {
  const { t, erro: dizer, medida: aMedida } = useTextos();
  const nav = useNavegacao();
  const abrirNoEditor = useAbrirNoEditor();
  const [peca, setPeca] = useState<PecaDaFoto | null>(null);
  const [titulo, setTitulo] = useState(comPeca ? "" : modelo.nome);
  const [medidas, setMedidas] = useState<IdDaMedida[]>(modelo.ficha?.medidas.slice(0, 1) ?? []);
  const [trabalhos, setTrabalhos] = useState<Trabalho[] | null>(null);
  const [erro, setErro] = useState<ErroDoMotor | null>(null);
  const [aFazer, setAFazer] = useState(false);
  useEffect(() => { if (comPeca) motorDaFoto.trabalhos().then(setTrabalhos, (e) => setErro(paraErro(e))); }, [comPeca]);
  /** Já se criou e só faltou abrir: carregar outra vez não cria outro. */
  const [criado, setCriado] = useState<TrabalhoDoConjunto | null>(null);
  const daPeca = peca && !semForma(peca.destinos) ? medidaDaPeca(peca.destinos).id : null;
  const jaTem = peca ? trabalhos?.find((x) => x.dados?.peca?.id === peca.id) : undefined;
  const escolher = (p: PecaDaFoto) => {
    setPeca(p);
    setTitulo(p.titulo);
    setMedidas(semForma(p.destinos) ? (modelo.ficha?.medidas.slice(0, 1) ?? []) : [medidaDaPeca(p.destinos).id]);
  };
  async function abrir(f: () => Promise<ErroDoMotor | null>) {
    setAFazer(true);
    setErro(null);
    const e = await f().catch(paraErro);
    setAFazer(false);
    if (e) setErro(e);
    else fechar();
  }
  const comecar = () => abrir(async () => {
    const f = modelo.ficha!.ferramenta;
    // Sem medida certa (site, impressos), a peça fica no trabalho da primeira.
    const { feitos, erro: falhou } = await comecarDoModelo({ modelo, medidas, titulo: titulo.trim(), peca, medidaDaPeca: daPeca ?? medidas[0], t });
    if (medidas.length === 1) { setCriado(feitos[0]); return abrirNoEditor(f, feitos[0]); }
    void abrirConjunto(feitos, falhou);
    nav.ir("modelosMedidas");
    return null;
  });
  // O trabalho continua o mesmo, mas com a peça como está agora no Hub: o destino pode ter mudado.
  const continuar = () => abrir(async () => {
    if (!(await abrirPeca(peca!))) return fotoAgora().erro ?? paraErro({ codigo: "editor_ocupado", detalhe: "" });
    nav.ir("fotoEditar");
    return null;
  });
  return (
    <Janela titulo={t(comPeca ? "md.comecar_peca" : "md.comecar")} fechar={() => !aFazer && fechar()}>
      <p className="mut sem-espaco">{t("md.comecar.sobre", { nome: modelo.nome })}</p>
      {criado ? (
        <div className="foto-pergunta" role="alert">
          <p className="sem-espaco">{t("md.criado", { nome: criado.dados?.titulo ?? titulo })}</p>
          <div className="foto-linha"><Botao variante="principal" disabled={aFazer} onClick={() => void abrir(() => abrirNoEditor(modelo.ficha!.ferramenta, criado))}>{t("f.continuar")}</Botao></div>
        </div>
      ) : comPeca && !peca ? <EscolherPeca onEscolher={escolher} /> : jaTem ? (
        <div className="foto-pergunta" role="alert">
          <p className="sem-espaco">{t("md.ja_tem", { nome: peca!.titulo })}</p>
          <div className="foto-linha"><Botao variante="principal" disabled={aFazer} onClick={() => void continuar()}>{t("f.continuar")}</Botao><Botao onClick={() => setPeca(null)}>{t("md.outra_peca")}</Botao></div>
        </div>
      ) : (
        <>
          <label className="modelos-linha">{t("md.titulo")}<input className="campo" value={titulo} maxLength={120} onChange={(e) => setTitulo(e.target.value)} /></label>
          <EscolherMedidas escolhidas={medidas} fixa={daPeca} onMudar={setMedidas} />
          {daPeca && <p className="mut sem-espaco">{t("md.medida_da_peca", { medida: aMedida(daPeca).nome })}</p>}
          {medidas.length > 1 && <p className="mut sem-espaco">{t("md.varias.sobre")}</p>}
        </>
      )}
      {erro && <p className="aviso-erro sem-espaco" role="alert">{dizer(erro)}</p>}
      {aFazer && <p className="mut sem-espaco" role="status">{t("md.a_fazer")}</p>}
      {!criado && (!comPeca || (peca && !jaTem)) && (
        <div className="foto-linha foto-fim">
          <Botao disabled={aFazer} onClick={fechar}>{t("md.cancelar")}</Botao>
          <Botao variante="principal" disabled={aFazer || !titulo.trim() || !medidas.length || (comPeca && !trabalhos)} onClick={() => void comecar()}>{t("md.comecar")}</Botao>
        </div>
      )}
    </Janela>
  );
}

function EscolherPeca({ onEscolher }: { onEscolher: (p: PecaDaFoto) => void }) {
  const { t } = useTextos();
  const sessao = useSessaoDoHub();
  const fila = useFilaDoHub(!!sessao.quem);
  if (!sessao.quem) return sessao.aVerificar ? <p className="mut sem-espaco">{t("hub.a_ligar")}</p> : <Entrar onEntrar={sessao.entrar} erro={sessao.erro} />;
  const pecas = fila.pecas.filter((p) => eDaFoto(p) && ABERTAS.includes(p.estado)).sort((a, b) => (a.prazo ?? "9999").localeCompare(b.prazo ?? "9999"));
  if (fila.erro) return <p className="aviso-erro sem-espaco" role="alert">{fila.erro}</p>;
  if (!pecas.length) return <p className="mut sem-espaco">{t(fila.aCarregar ? "hub.a_ligar" : "f.pecas.nenhuma")}</p>;
  return (
    <ul className="modelos-pecas" aria-label={t("f.pecas")}>
      {pecas.map((p) => <li key={p.id}><button type="button" onClick={() => onEscolher(daFoto(p))}><b>{p.titulo}</b><span className="mut">{[p.tipo, p.prazo && new Date(`${p.prazo}T12:00`).toLocaleDateString()].filter(Boolean).join(" · ")}</span></button></li>)}
    </ul>
  );
}

/** Um pedido de uma janela: corre, e só fecha se correu bem. */
function usePedido() {
  const [erro, setErro] = useState<ErroDoMotor | null>(null);
  const [aFazer, setAFazer] = useState(false);
  const correr = async (f: () => Promise<unknown>) => {
    setAFazer(true);
    setErro(null);
    try {
      await f();
    } catch (e) {
      setErro(paraErro(e));
      setAFazer(false);
    }
  };
  return { erro, aFazer, correr };
}

export function MudarNome({ modelo, fechar, feito }: { modelo: Modelo; fechar: () => void; feito: (nome: string, chave: string) => void }) {
  const { t, erro: dizer } = useTextos();
  const [nome, setNome] = useState(modelo.nome);
  const { erro, aFazer, correr } = usePedido();
  const gravar = () => correr(async () => {
    const novo = nome.trim();
    if (!modelo.equipa) return feito(novo, `c:${(await api.mudarNome(modelo.caminho as string, novo)).caminho}`);
    await api.mudarNomeDaEquipa(modelo.equipa.id, modelo.equipa.ficheiro, novo);
    feito(novo, modelo.chave);
  });
  return (
    <Janela titulo={t("md.mudar_nome")} fechar={() => !aFazer && fechar()}>
      <form className="modelos-forma" onSubmit={(e) => { e.preventDefault(); void gravar(); }}>
        <label className="modelos-linha">{t("md.nome")}<input className="campo" autoFocus value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} /></label>
        {modelo.equipa && <p className="mut sem-espaco">{t("md.nome_equipa")}</p>}
        {erro && <p className="aviso-erro sem-espaco" role="alert">{dizer(erro)}</p>}
        <div className="foto-linha foto-fim"><Botao disabled={aFazer} onClick={fechar}>{t("md.cancelar")}</Botao><Botao type="submit" variante="principal" disabled={aFazer || !nome.trim() || nome.trim() === modelo.nome}>{t("md.guardar")}</Botao></div>
      </form>
    </Janela>
  );
}

export function Apagar({ modelo, fechar, feito }: { modelo: Modelo; fechar: () => void; feito: () => void }) {
  const { t, erro: dizer } = useTextos();
  const { erro, aFazer, correr } = usePedido();
  const apagar = () => correr(async () => {
    await (modelo.equipa ? api.retirar(modelo.equipa.id, modelo.equipa.ficheiro) : api.apagar(modelo.caminho as string));
    feito();
  });
  return (
    <Janela titulo={t(modelo.equipa ? "md.retirar.titulo" : "md.apagar.titulo", { nome: modelo.nome })} fechar={() => !aFazer && fechar()}>
      <p className="sem-espaco">{t(modelo.equipa ? "md.retirar.sobre" : "md.apagar.sobre")}</p>
      {erro && <p className="aviso-erro sem-espaco" role="alert">{dizer(erro)}</p>}
      <div className="foto-linha foto-fim"><Botao disabled={aFazer} onClick={fechar}>{t("md.cancelar")}</Botao><Botao variante="principal" disabled={aFazer} onClick={() => void apagar()}>{t(modelo.equipa ? "md.retirar.sim" : "md.apagar.sim")}</Botao></div>
    </Janela>
  );
}

/** Um passo à parte de guardar, com o aviso de quem consegue abrir o ficheiro (condição do Diogo, 30/12/2026). */
/** `usoDeAgora`: a frase que a versão da equipa já tem; sem se saber qual é, não se lhe mexe. */
export function Partilhar({ modelo, marca, usoDeAgora, fechar, feito }: { modelo: Modelo; marca: string; usoDeAgora: string | null | undefined; fechar: () => void; feito: () => void }) {
  const { t, erro: dizer } = useTextos();
  /** `null`: não se mexeu. A frase da equipa pode chegar com a janela já aberta. */
  const [escrito, setUso] = useState<string | null>(null);
  const uso = escrito ?? usoDeAgora ?? "";
  const [li, setLi] = useState(false);
  const { erro, aFazer, correr } = usePedido();
  const id = useRef(crypto.randomUUID());
  const [parte, setParte] = useState<number | null>(null);
  useEffect(() => {
    const largar = listen<{ subida_id: string; enviados: number; total: number }>("hub://subida", ({ payload: p }) => p.subida_id === id.current && p.total > 0 && setParte(p.enviados / p.total));
    return () => void largar.then((f) => f(), () => undefined);
  }, []);
  const nova = modelo.ficha?.equipa;
  return (
    <Janela titulo={t("md.partilhar.titulo", { nome: modelo.nome })} fechar={() => !aFazer && fechar()}>
      {!modelo.marca ? <><p className="sem-espaco" role="alert">{t("md.partilhar.sem_marca")}</p><div className="foto-linha foto-fim"><Botao onClick={fechar}>{t("f.fechar")}</Botao></div></> : (
        <>
          <p className="sem-espaco">{t(nova ? "md.partilhar.nova" : "md.partilhar.sobre", { marca })}</p>
          <label className="modelos-linha">{t("md.uso")}<input className="campo" value={uso} maxLength={200} placeholder={t("md.uso.exemplo")} onChange={(e) => setUso(e.target.value)} /></label>
          <div className="foto-pergunta" role="note">
            <b>{t("md.partilhar.link")}</b>
            <p className="sem-espaco">{t("md.partilhar.link.sobre")}</p>
            <label className="foto-visto"><input type="checkbox" checked={li} onChange={(e) => setLi(e.target.checked)} />{t("md.partilhar.li")}</label>
          </div>
          {erro && <p className="aviso-erro sem-espaco" role="alert">{dizer(erro)}</p>}
          {aFazer && <div className="foto-progresso" role="status"><progress value={parte ?? undefined} max={1} /><span className="mut">{t("md.a_partilhar")}</span></div>}
          <div className="foto-linha foto-fim">
            <Botao disabled={aFazer} onClick={fechar}>{t("md.cancelar")}</Botao>
            <Botao variante="principal" disabled={aFazer || !li} onClick={() => void correr(async () => { await api.partilhar(id.current, modelo.caminho as string, nova && (escrito === null || (usoDeAgora === undefined && !uso.trim())) ? null : uso.trim()); feito(); })}>{t("md.partilhar.sim")}</Botao>
          </div>
        </>
      )}
    </Janela>
  );
}
