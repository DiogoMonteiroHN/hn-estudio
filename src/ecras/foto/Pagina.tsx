// Foto › Peças: começar uma imagem nova, trazer uma que já existe, as peças do Hub e os trabalhos deste computador.
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import { Botao, Cabecalho, Cartao } from "../base/componentes";
import { eDaFoto } from "../base/modulos";
import { useNavegacao } from "../base/navegacao";
import { testeGanchos } from "../corte/api";
import { useFilaDoHub, useSessaoDoHub } from "../inicio/hub";
import { Entrar } from "../inicio/LigacaoAoHub";
import { EntregaFalhada } from "./Dialogos";
import { IMAGENS } from "./Editor";
import { Ic } from "./icones";
import { medidaDaPeca, MEDIDAS, semForma } from "./medidas";
import { fraseDoErro } from "./mensagens";
import { motor } from "./motor";
import type { Trabalho } from "./tipos";
import { abrirFicheiro, abrirPeca, abrirTrabalho, comecar, daFoto, useFoto } from "./trabalho";
import "./foto.css";

const DA_IMAGEM = ["por_fazer", "em_edicao", "alteracoes_pedidas", "para_aprovar"];

export function Pagina() {
  const { t, lingua } = useLingua();
  const nav = useNavegacao();
  const foto = useFoto();
  const sessao = useSessaoDoHub();
  const fila = useFilaDoHub(!!sessao.quem);
  const [trabalhos, setTrabalhos] = useState<Trabalho[]>([]);
  useEffect(() => {
    let vivo = true;
    motor.trabalhos().then((v) => vivo && setTrabalhos(v), () => undefined);
    return () => { vivo = false; };
  }, []);
  const [quantos, setQuantos] = useState(24);
  const ocupado = foto.aSair || foto.fase === "a_abrir";
  /** Abre-se aqui, e só se muda de ecrã se abrir: um erro lê-se ao lado do botão em que se carregou. */
  const abrir = async (f: () => Promise<boolean>) => { if (!ocupado && (await f())) nav.ir("fotoEditar"); };
  const trazer = async () => {
    const c = (await testeGanchos()).foto ?? (await open({ multiple: false, filters: [{ name: t("f.imagens"), extensions: IMAGENS }] }));
    if (typeof c === "string") await abrir(() => abrirFicheiro(c));
  };
  const pecas = fila.pecas.filter((p) => eDaFoto(p) && DA_IMAGEM.includes(p.estado)).sort((a, b) => (a.prazo ?? "9999").localeCompare(b.prazo ?? "9999"));
  const dia = (ms: number) => new Date(ms).toLocaleDateString(lingua === "pt" ? "pt-PT" : lingua, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="ecra foto-pagina">
      <Cabecalho titulo={t("m.foto")}><Botao variante="principal" disabled={ocupado} onClick={() => void trazer()}>{t("f.trazer")}</Botao></Cabecalho>
      {foto.erro && <p className="aviso-erro sem-espaco" role="alert">{fraseDoErro(t, foto.erro)}</p>}
      <EntregaFalhada />
      {ocupado && <p className="mut sem-espaco" role="status">{t("f.a_abrir")}</p>}
      <Cartao titulo={t("f.comecar")}>
        <div className="foto-medidas">
          {MEDIDAS.map((m) => (
            <button key={m.id} type="button" disabled={ocupado} onClick={() => void abrir(() => comecar({ largura: m.largura, altura: m.altura, titulo: t(m.nome) }))}>
              <span className="foto-medida-forma"><span style={{ aspectRatio: `${m.largura} / ${m.altura}`, [m.largura > m.altura ? "width" : "height"]: "100%" }} /></span>
              <b>{t(m.nome)}</b><span className="mut">{m.largura} × {m.altura}</span>
            </button>
          ))}
        </div>
      </Cartao>
      <Cartao titulo={t("f.pecas")} contagem={sessao.quem ? pecas.length : undefined}>
        {!sessao.quem ? (sessao.aVerificar ? <p className="mut sem-espaco">{t("hub.a_ligar")}</p> : <Entrar onEntrar={sessao.entrar} erro={sessao.erro} />) : pecas.length === 0 ? (
          <p className="mut sem-espaco">{fila.erro ?? t(fila.aCarregar ? "hub.a_ligar" : "f.pecas.nenhuma")}</p>
        ) : (
          <ul className="foto-pecas">
            {pecas.map((p) => {
              const peca = daFoto(p);
              const m = medidaDaPeca(peca.destinos);
              return (
                <li key={p.id}>
                  <span className="cresce"><b>{p.titulo}</b><span className="mut">{[p.tipo, !semForma(peca.destinos) && `${m.largura} × ${m.altura}`, p.prazo && new Date(`${p.prazo}T12:00`).toLocaleDateString(lingua === "pt" ? "pt-PT" : lingua, { day: "numeric", month: "short" })].filter(Boolean).join(" · ")}</span></span>
                  <Botao disabled={ocupado} aria-label={t("f.abrir_isto", { nome: p.titulo })} onClick={() => void abrir(() => abrirPeca(peca))}>{t(trabalhos.some((x) => x.dados?.peca?.id === p.id) ? "f.continuar" : "f.abrir")}</Botao>
                </li>
              );
            })}
          </ul>
        )}
      </Cartao>
      <Cartao titulo={t("f.recentes")}>
        {trabalhos.length === 0 ? <p className="mut sem-espaco">{t("f.recentes.nenhum")}</p> : (
          <div className="foto-recentes">
            {trabalhos.slice(0, quantos).map((x) => {
              const nome = x.dados?.titulo ?? x.caminho.split(/[\\/]/).pop()?.replace(/\.hnfoto$/, "") ?? "";
              return (
                <button key={x.caminho} type="button" disabled={ocupado} onClick={() => void abrir(() => abrirTrabalho(x))}>
                  <span className="foto-miniatura">{x.dados?.miniatura ? <img src={x.dados.miniatura} alt="" /> : <Ic n="pixeis" tamanho={28} />}</span>
                  <b>{nome}</b><span className="mut">{dia(x.mexido_ms)}</span>
                </button>
              );
            })}
          </div>
        )}
        {trabalhos.length > quantos && <div className="foto-linha"><Botao onClick={() => setQuantos((n) => n + 24)}>{t("f.ver_mais")}</Botao></div>}
      </Cartao>
    </div>
  );
}
