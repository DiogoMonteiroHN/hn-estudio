// Guardar um trabalho como modelo: escolhe-se o trabalho, diz-se o que muda e o que fica preso. Fica neste computador;
// partilhar com a equipa é outro passo, no ecrã Modelos.
import { useEffect, useState } from "react";
import { paraErro, type ErroDoMotor } from "../../motores/erro";
import { Botao, Cabecalho, Cartao } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { useSessaoDoHub } from "../inicio/hub";
import { motor as motorDaFoto } from "../foto/motor";
import { useMarcas } from "../vetor/doHub";
import { motor as motorDoVetor } from "../vetor/motor";
import { DA_FERRAMENTA, EscolherMedidas, gravarSeAberto, Miniatura, useTextos } from "./comum";
import { naMesa, paraDataUrl } from "./mesa";
import { lerParaGuardar } from "./conjunto";
import { api, useModelos } from "./fontes";
import { comoEstava, marcar, medidaDaFolha, partesDoModelo } from "./partes";
import type { Aberto, Conjunto, Ferramenta, Ficha, IdDaMedida, ParteDoModelo } from "./tipos";
import "./modelos.css";

interface Recente { ferramenta: Ferramenta; caminho: string; mexido_ms: number; titulo: string; miniatura: string | null; marca: string | null }

export function Guardar() {
  const [escolhido, setEscolhido] = useState<Recente | null>(null);
  return escolhido ? <Preencher key={escolhido.caminho} trabalho={escolhido} voltar={() => setEscolhido(null)} /> : <EscolherTrabalho onEscolher={setEscolhido} />;
}

function EscolherTrabalho({ onEscolher }: { onEscolher: (r: Recente) => void }) {
  const { t, erro: dizer } = useTextos();
  const nav = useNavegacao();
  const [lista, setLista] = useState<Recente[] | null>(null);
  const [erros, setErros] = useState<ErroDoMotor[]>([]);
  const [quantos, setQuantos] = useState(24);
  useEffect(() => {
    let vivo = true;
    const ler = async (ferramenta: Ferramenta) => (await (ferramenta === "foto" ? motorDaFoto : motorDoVetor).trabalhos()).map((x): Recente => {
      const d = x.dados as { titulo?: string; miniatura?: string | null; peca?: { marca?: string | null } | null; conjunto?: Conjunto } | null;
      return { ferramenta, caminho: x.caminho, mexido_ms: x.mexido_ms, titulo: d?.titulo ?? x.caminho.split(/[\\/]/).pop() ?? "", miniatura: d?.miniatura ?? null, marca: d?.peca?.marca ?? d?.conjunto?.marca ?? null };
    });
    void Promise.allSettled([ler("foto"), ler("vetor")]).then((r) => {
      if (!vivo) return;
      setLista(r.flatMap((x) => (x.status === "fulfilled" ? x.value : [])).sort((a, b) => b.mexido_ms - a.mexido_ms));
      setErros(r.flatMap((x) => (x.status === "rejected" ? [paraErro(x.reason)] : [])));
    });
    return () => { vivo = false; };
  }, []);
  return (
    <div className="ecra modelos">
      <Cabecalho titulo={t("md.guardar_trabalho")} sobre={t("md.g.escolher")}><Botao onClick={() => nav.ir("modelos")}>{t("md.voltar")}</Botao></Cabecalho>
      {erros.map((e, i) => <p key={i} className="aviso-erro sem-espaco" role="alert">{t("md.g.nao_li")} {dizer(e)}</p>)}
      {!lista ? <p className="mut" role="status">{t("md.a_ler")}</p> : !lista.length ? !erros.length && <p className="mut">{t("md.g.nenhum")}</p> : (
        <>
          <ul className="modelos-grelha" aria-label={t("md.g.trabalhos")}>
            {lista.slice(0, quantos).map((x) => (
              <li key={x.caminho}><button type="button" className="modelos-cartao" onClick={() => onEscolher(x)}><Miniatura src={x.miniatura} /><b>{x.titulo}</b><span className="mut pequeno">{t(DA_FERRAMENTA[x.ferramenta])}</span></button></li>
            ))}
          </ul>
          {lista.length > quantos && <div><Botao onClick={() => setQuantos((n) => n + 24)}>{t("f.ver_mais")}</Botao></div>}
        </>
      )}
    </div>
  );
}

function Preencher({ trabalho, voltar }: { trabalho: Recente; voltar: () => void }) {
  const { t, erro: dizer } = useTextos();
  const nav = useNavegacao();
  const { quem } = useSessaoDoHub();
  const { marcas } = useMarcas();
  const { todos } = useModelos(quem, t);
  const [aberto, setAberto] = useState<Aberto | null>(null);
  const [imagem, setImagem] = useState<string | null>(null);
  const [partes, setPartes] = useState<ParteDoModelo[]>([]);
  const [nome, setNome] = useState(trabalho.titulo);
  const [marca, setMarca] = useState(trabalho.marca ?? "");
  const [medidas, setMedidas] = useState<IdDaMedida[]>([]);
  /** A chave do modelo de que isto é uma versão nova; vazio, é um modelo novo. */
  const [de, setDe] = useState("");
  /** O que se propôs ao abrir: cada escolha de «Guardar como» parte daqui, e não do que a escolha anterior deixou. */
  const [proposta, setProposta] = useState<{ partes: ParteDoModelo[]; medidas: IdDaMedida[] } | null>(null);
  const [vista, setVista] = useState<number | null>(null);
  const [erro, setErro] = useState<ErroDoMotor | null>(null);
  const [aGuardar, setAGuardar] = useState(false);
  const f = trabalho.ferramenta;
  useEffect(() => {
    let vivo = true;
    void (async () => {
      await gravarSeAberto(f, trabalho.caminho);
      const { aberto: a, imagem: i, conjunto } = await lerParaGuardar(f, trabalho.caminho);
      if (!vivo) return;
      setAberto(a);
      setImagem(i);
      const p = { partes: comoEstava(partesDoModelo(a.partes, a), conjunto?.partes ?? []), medidas: [medidaDaFolha(a) ?? "post"] as IdDaMedida[] };
      setProposta(p);
      setPartes(p.partes);
      setMedidas(p.medidas);
    })().catch((e) => vivo && setErro(paraErro(e)));
    return () => { vivo = false; };
  }, [f, trabalho.caminho]);

  const irmaos = todos.filter((m) => m.de !== "programa" && m.ficha?.ferramenta === f && m.caminho);
  const escolherVersao = (chave: string) => {
    setDe(chave);
    if (!proposta) return;
    const m = irmaos.find((x) => x.chave === chave);
    setPartes(comoEstava(proposta.partes, m?.ficha?.partes ?? []));
    setNome(m?.nome ?? trabalho.titulo);
    setMarca((m ? m.marca : trabalho.marca) ?? "");
    setMedidas(m?.ficha?.medidas ?? proposta.medidas);
  };
  async function guardar() {
    if (!aberto) return;
    setAGuardar(true);
    setErro(null);
    try {
      await gravarSeAberto(f, trabalho.caminho);
      // Tira-se outra vez: o trabalho pode ter mudado desde que se abriu este ecrã.
      const miniatura = await naMesa(f, async (m) => { await m.abrir(trabalho.caminho); return paraDataUrl(await m.imagem(360)); });
      const antes = irmaos.find((m) => m.chave === de);
      const ficha: Ficha = {
        nome: nome.trim(), ferramenta: f, marca: marca || null, medidas, largura: aberto.largura, altura: aberto.altura, partes, miniatura,
        versao: (antes?.ficha?.versao ?? 0) + 1, guardado_em: new Date().toISOString(), por: quem?.nome ?? null,
        ...((antes?.equipa || antes?.ficha?.equipa) && { equipa: antes.equipa ? { id: antes.equipa.id, ficheiro: antes.equipa.ficheiro, nome: antes.nome } : antes.ficha!.equipa }),
      };
      // De um da equipa faz-se uma cópia neste computador; o da equipa só muda quando alguém a partilhar.
      if (antes?.de === "computador") await api.novaVersao(f, trabalho.caminho, antes.caminho as string, ficha);
      else await api.guardar(f, trabalho.caminho, ficha);
      nav.ir("modelos");
    } catch (e) {
      setErro(paraErro(e));
      setAGuardar(false);
    }
  }
  const caixa = (id: number) => {
    const l = aberto?.partes.find((p) => p.id === id)?.limites;
    if (!aberto) return undefined;
    const [x, y, w, h] = l ?? [0, 0, aberto.largura, aberto.altura];
    return { left: `${(x / aberto.largura) * 100}%`, top: `${(y / aberto.altura) * 100}%`, width: `${(w / aberto.largura) * 100}%`, height: `${(h / aberto.altura) * 100}%` };
  };
  return (
    <div className="ecra modelos">
      <Cabecalho titulo={t("md.guardar_trabalho")} sobre={trabalho.titulo}><Botao disabled={aGuardar} onClick={voltar}>{t("md.g.outro")}</Botao></Cabecalho>
      {erro && <p className="aviso-erro sem-espaco" role="alert">{dizer(erro)}</p>}
      {!aberto ? !erro && <p className="mut" role="status">{t("f.a_abrir")}</p> : (
        <div className="modelos-corpo">
          <div className="modelos-palco cresce">
            <div className="modelos-arte" style={{ aspectRatio: `${aberto.largura} / ${aberto.altura}`, ["--forma" as string]: aberto.largura / aberto.altura }}>
              {imagem && <img src={imagem} alt={trabalho.titulo} />}
              {partes.filter((p) => p.papel !== "fundo" || p.id === vista).map((p) => <span key={p.id} className={`modelos-caixa ${p.muda ? "muda" : "presa"} ${p.id === vista ? "vista" : ""}`} style={caixa(p.id)} aria-hidden="true" />)}
            </div>
          </div>
          <form className="cartao modelos-detalhe modelos-forma" onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
            {irmaos.length > 0 && (
              <label className="modelos-linha">{t("md.g.como")}
                <select className="campo" value={de} onChange={(e) => escolherVersao(e.target.value)}>
                  <option value="">{t("md.g.novo")}</option>
                  {irmaos.map((m) => <option key={m.chave} value={m.chave}>{t("md.g.versao_de", { n: (m.ficha?.versao ?? 0) + 1, nome: m.nome })}</option>)}
                </select>
              </label>
            )}
            {de && <p className="mut sem-espaco">{t(irmaos.find((m) => m.chave === de)?.equipa ? "md.g.versao_equipa" : "md.g.versao_minha")}</p>}
            <label className="modelos-linha">{t("md.nome")}<input className="campo" value={nome} maxLength={120} disabled={!!de} onChange={(e) => setNome(e.target.value)} /></label>
            <label className="modelos-linha">{t("md.marca")}
              <select className="campo" value={marca} disabled={!!irmaos.find((m) => m.chave === de)?.marca} onChange={(e) => setMarca(e.target.value)}>
                <option value="">{t("md.sem_marca")}</option>
                {marca && !marcas.some((m) => m.codigo === marca) && <option value={marca}>{marca}</option>}
                {marcas.map((m) => <option key={m.codigo} value={m.codigo}>{m.nome}</option>)}
              </select>
            </label>
            <EscolherMedidas escolhidas={medidas} onMudar={setMedidas} />
            <Cartao titulo={t("md.partes")} className="modelos-dentro">
              {partes.length === 0 && <p className="mut sem-espaco">{t("md.g.sem_partes")}</p>}
              <ul className="modelos-partes">
                {partes.map((p, i) => (
                  <li key={p.id} onMouseEnter={() => setVista(p.id)} onMouseLeave={() => setVista(null)} onFocus={() => setVista(p.id)} onBlur={() => setVista(null)}>
                    <span className="cresce">{p.nome} <span className="mut pequeno">{t(`md.t.${p.tipo}`)}</span></span>
                    <select className="campo" aria-label={p.nome} value={p.muda ? "muda" : "preso"} disabled={p.tipo === "outra"} onChange={(e) => setPartes((v) => v.map((q, k) => (k === i ? marcar(q, e.target.value === "muda") : q)))}>
                      <option value="muda">{t("md.muda")}</option><option value="preso">{t("md.preso")}</option>
                    </select>
                  </li>
                ))}
              </ul>
            </Cartao>
            <p className="mut sem-espaco">{t("md.g.so_aqui")}</p>
            <div className="foto-linha foto-fim">
              <Botao disabled={aGuardar} onClick={() => nav.ir("modelos")}>{t("md.cancelar")}</Botao>
              <Botao type="submit" variante="principal" disabled={aGuardar || !nome.trim() || !medidas.length}>{t(aGuardar ? "f.a_gravar" : "md.g.guardar")}</Botao>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
