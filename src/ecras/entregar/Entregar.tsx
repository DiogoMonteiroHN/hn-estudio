// F4 · Entregar: à esquerda o que vai sair (vídeo e capa), à direita o que falta, por ordem: verificar, exportar, texto,
// subir e «Aprovo, entregar». Nada se entrega sem o Davi carregar aí; a aprovação de quem pediu continua no Hub.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { Botao, Cabecalho, Cartao } from "../base/componentes";
import { Lugar } from "../base/Lugar";
import { useNavegacao } from "../base/navegacao";
import { abrirPasta } from "../capa/guardar";
import { caminhoDoProjecto } from "../capa/projectoDaCapa";
import { escolherCadencia, fraseDaCadencia, outraCadencia } from "../corte/cadencia";
import { corteExportarCancelar, corteExportarEspaco, duracao, megabytes } from "../corte/api";
import { oQueSeRefez } from "./refeito";
import { alterarProjecto, esperarGravacao, projectoAbrir, type Projecto } from "../corte/projecto";
import { ABRIR_DO_HUB, abrirVersao, ePecaDoHub, lerVersoes, type Versao } from "../inicio/guardado";
import { paraOInicio } from "../inicio/paraOInicio";
import {
  hub,
  NOME_DO_ESTADO,
  pecaNoHub,
  textoDoTempo,
  useFilaDoHub,
  useSessaoDoHub,
  type EstadoDaPeca,
  type PecaNaFila,
  type TipoDeFicheiro,
} from "../inicio/hub";
import {
  assinatura,
  cancelarSubida,
  capaSubiu,
  entregarParaAprovar,
  exportar,
  marcarVisto,
  motivoFechada,
  subirEntrega,
  subirOutro,
  useEntrega,
  verFicheiro,
  verificarProjecto,
  type EstadoDaEntrega,
  type PassoDaSubida,
  type Verificacao,
} from "./entrega";
import "../corte/corte.css";
import "./entregar.css";

interface Aberto {
  caminho: string;
  projecto: Projecto;
}

/** O projecto da peça (ou o último aberto no Montar), lido do disco ao entrar no ecrã. */
function useProjectoAEntregar() {
  const { peca } = useNavegacao();
  const [aberto, setAberto] = useState<Aberto | null>(null);
  const [aLer, setALer] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    const caminho = caminhoDoProjecto(peca);
    setAberto(null);
    setErro(null);
    setALer(Boolean(caminho));
    if (!caminho) return;
    esperarGravacao(caminho)
      .then(() => projectoAbrir(caminho))
      .then((projecto) => vivo && setAberto({ caminho, projecto }))
      .catch((e) => vivo && setErro(`O projecto não abriu: ${String(e)}`))
      .finally(() => vivo && setALer(false));
    return () => {
      vivo = false;
    };
  }, [peca]);
  const mudar = useCallback(
    async (f: (p: Projecto) => Projecto) => {
      if (!aberto) return;
      const projecto = await alterarProjecto(aberto.caminho, aberto.projecto.id, f);
      if (projecto) setAberto((x) => (x?.caminho === aberto.caminho ? { ...x, projecto } : x));
    },
    [aberto],
  );
  return { aberto, aLer, erro, mudar };
}

/** A peça como o Hub a conhece agora: da fila de quem entrou e, se já não estiver lá, só o estado. */
function usePecaNoHub(pecaId: string | null) {
  const sessao = useSessaoDoHub();
  const fila = useFilaDoHub(Boolean(sessao.quem && pecaId));
  const [estado, setEstado] = useState<EstadoDaPeca | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const daFila = fila.pecas.find((p) => p.id === pecaId) ?? null;
  const ligado = Boolean(sessao.quem);
  // Lê-se com a fila (de 2 em 2 minutos) e depois de cada acção.
  const ler = useCallback(async () => {
    if (!ligado || !pecaId) return;
    try {
      setEstado(await hub.estadoDaPeca(pecaId));
      setErro(null);
    } catch (e) {
      setErro(String(e));
    }
  }, [ligado, pecaId]);
  useEffect(() => {
    setEstado(null);
    setErro(null);
  }, [pecaId, ligado]);
  useEffect(() => {
    void ler();
  }, [ler, fila.lidaEm]);
  const actualizar = useCallback(async () => {
    await Promise.all([fila.recarregar(), ler()]);
  }, [fila.recarregar, ler]);
  return { ligado, daFila, estado: estado?.peca_id === pecaId ? estado : null, erro, actualizar };
}

/** Autoriza e devolve o endereço de um ficheiro exportado, para o mostrar. */
function useFicheiro(caminho: string | null | undefined, versao?: string) {
  const [f, setF] = useState<{ url: string; bytes: number } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    setF(null);
    setErro(null);
    if (!caminho) return;
    let vivo = true;
    verFicheiro(caminho)
      .then((r) => {
        // O mesmo nome pode ter um vídeo novo: a hora no endereço obriga a lê-lo outra vez.
        if (vivo) setF({ url: `${convertFileSrc(r.caminho)}${versao ? `?v=${encodeURIComponent(versao)}` : ""}`, bytes: r.tamanho_bytes });
      })
      .catch((e) => vivo && setErro(String(e)));
    return () => {
      vivo = false;
    };
  }, [caminho, versao]);
  return { ficheiro: f, erro };
}

function Passo({ n, titulo, feito, nota, accao, children }: {
  n: number; titulo: string; feito: boolean; nota?: ReactNode; accao?: ReactNode; children?: ReactNode;
}) {
  return (
    <section className="cartao entregar-passo" aria-label={titulo}>
      <div className="entregar-topo">
        <span className={`entregar-numero ${feito ? "feito" : ""}`} aria-label={feito ? "feito" : "por fazer"}>{feito ? "✓" : n}</span>
        <div className="cresce">
          <h2>{titulo}</h2>
          {nota && <div className="mut pequeno">{nota}</div>}
        </div>
        {accao && <div className="corte-linha">{accao}</div>}
      </div>
      {children}
    </section>
  );
}

export default function Entregar() {
  const nav = useNavegacao();
  const { aberto, aLer, erro, mudar } = useProjectoAEntregar();
  const projecto = aberto?.projecto ?? null;
  const pecaId = nav.peca?.id ?? projecto?.peca.id_hub ?? null;
  const noHub = usePecaNoHub(pecaId);
  const sobre = nav.peca ? `${nav.peca.tipo} · ${nav.peca.titulo}` : projecto?.peca.titulo;

  return (
    <div className="ecra entregar">
      <Cabecalho sobre={sobre} titulo="Entregar">
        <Botao onClick={() => nav.ir("montar")}>Voltar ao Montar</Botao>
      </Cabecalho>
      {aberto ? (
        <Passos aberto={aberto} mudar={mudar} pecaId={pecaId} noHub={noHub} />
      ) : (
        <div className="entregar-grelha">
          <div className="entregar-passos">
            <Cartao>
              {erro ? (
                <p className="corte-erro" role="alert">{erro}</p>
              ) : (
                <p className="mut" role="status">
                  {aLer
                    ? "A abrir o projecto…"
                    : nav.peca
                      ? "Esta peça ainda não tem projecto. Começa no Montar: importa os brutos e decide os cortes."
                      : "Nenhum projecto aberto. Escolhe uma peça em «O meu trabalho», ou começa uma no Montar."}
                </p>
              )}
              {!aLer && (
                <div className="corte-linha">
                  <Botao variante="principal" onClick={() => nav.ir("montar")}>Ir para o Montar</Botao>
                  <Botao onClick={() => nav.ir("montar/capa")}>Fazer a capa</Botao>
                </div>
              )}
            </Cartao>
            {pecaId && <DoHub pecaId={pecaId} noHub={noHub} />}
          </div>
        </div>
      )}
    </div>
  );
}

function DoHub({ pecaId, noHub }: { pecaId: string | null; noHub: NoHubAgora }) {
  return (
    <>
      <NoHub pecaId={pecaId} noHub={noHub} />
      {noHub.ligado && ePecaDoHub(pecaId) && <Versoes pecaId={pecaId} noHub={noHub} />}
    </>
  );
}

type NoHubAgora = ReturnType<typeof usePecaNoHub>;

function Passos({ aberto, mudar, pecaId, noHub }: { aberto: Aberto; mudar: (f: (p: Projecto) => Projecto) => Promise<void>; pecaId: string | null; noHub: NoHubAgora }) {
  const nav = useNavegacao();
  const { projecto } = aberto;
  const e = useEntrega(projecto.id);
  const x = e.ultima;
  const [verif, setVerif] = useState<Verificacao | null>(null);
  const [erroVerif, setErroVerif] = useState<string | null>(null);
  const video = useFicheiro(x?.ficheiro, x?.em);
  const vaiAoFeed = (nav.peca?.destinos ?? []).some((d) => /feed|4x5|4:5/i.test(d));

  useEffect(() => {
    let vivo = true;
    verificarProjecto(projecto, vaiAoFeed)
      .then((v) => vivo && setVerif(v))
      .catch((err) => vivo && setErroVerif(String(err)));
    return () => {
      vivo = false;
    };
  }, [projecto, vaiAoFeed]);

  // Só num vídeo comprido (uma aula): nos curtos o espaço não é assunto.
  const [espaco, setEspaco] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    setEspaco(null);
    corteExportarEspaco(projecto)
      .then((q) => {
        if (!vivo || q.temporario === 0) return;
        const ha = q.livre === null ? "" : `; há ${megabytes(q.livre)} livres`;
        setEspaco(`Ocupa até ${megabytes(q.video)} e usa outros ${megabytes(q.temporario)} enquanto exporta${ha}. Podes cancelar: da próxima vez continua daí.`);
      })
      .catch(() => undefined); // sem isto exporta-se à mesma, e quem exporta volta a ver se cabe
    return () => {
      vivo = false;
    };
  }, [projecto]);

  const d = projecto.destino;
  const outra = outraCadencia(projecto);
  const [erroCadencia, setErroCadencia] = useState<string | null>(null);
  const desactualizado = Boolean(x && x.assinatura !== assinatura(projecto));
  const impedido = Boolean(verif && verif.problemas.length > 0);
  const pronto = Boolean(x && video.ficheiro && !desactualizado);

  return (
    <div className="entregar-grelha">
      <div className="entregar-lado">
        <section className="cartao" aria-label="Ver o vídeo final">
          <div className="cartao-topo">
            <h2>Ver o vídeo final</h2>
            {pronto && <span className={`chip ${x?.visto ? "chip-ok" : ""}`}>{x?.visto ? "Visto até ao fim" : "Por ver"}</span>}
          </div>
          {video.ficheiro && !e.aExportar && (
            <video
              key={video.ficheiro.url}
              className="entregar-video"
              style={{ aspectRatio: `${d.largura} / ${d.altura}` }}
              src={video.ficheiro.url}
              controls
              playsInline
              preload="metadata"
              onEnded={() => marcarVisto(projecto.id)}
              aria-label="Vídeo final"
            />
          )}
          {!video.ficheiro && <div className="entregar-sem-video" style={{ aspectRatio: `${d.largura} / ${d.altura}` }}>Aparece aqui depois de exportar.</div>}
        </section>
        <Capa projecto={projecto} />
      </div>
      <div className="entregar-passos">
        <Lugar onde="entregar" projecto={projecto} caminho={aberto.caminho} />
        <Passo
          n={1}
          titulo="Antes de exportar"
          feito={Boolean(verif && !impedido && projecto.capa?.imagem)}
          nota={
            !verif ? (erroVerif ? undefined : "A verificar…") : impedido ? "Isto impede exportar:" : "Cortes decididos, brutos e música no sítio."
          }
          accao={impedido && <Botao onClick={() => nav.ir("montar")}>Resolver no Montar</Botao>}
        >
          {erroVerif && <p className="corte-erro" role="alert">{erroVerif}</p>}
          {verif?.problemas.map((p) => <p key={p} className="corte-erro">{p}</p>)}
          {verif?.avisos.map((a) => <p key={a} className="corte-aviso">{a}</p>)}
          {verif && !projecto.capa?.imagem && <p className="corte-aviso">Ainda não há capa.</p>}
        </Passo>

        <Passo
          n={2}
          titulo="Exportar"
          feito={pronto}
          nota={`${d.nome}. O vídeo fica neste computador.${espaco ? ` ${espaco}` : ""}`}
          accao={
            <>
              {e.aExportar && <Botao onClick={() => void corteExportarCancelar()}>Cancelar</Botao>}
              <Botao variante={pronto ? "secundario" : "principal"} onClick={() => void exportar(projecto)} disabled={e.aExportar || impedido || !verif}>
                {e.aExportar ? "A exportar…" : x ? "Exportar outra vez" : "Exportar"}
              </Botao>
            </>
          }
        >
          {e.aExportar && <Progresso fraccao={e.progresso?.fraccao ?? null} texto={e.progresso?.texto ?? "A preparar"} />}
          {e.erro && <p className="corte-erro" role="alert">{e.erro}</p>}
          {e.avisos.map((a) => <p key={a} className="corte-aviso">{a}</p>)}
          {!e.aExportar && <p className="mut pequeno" data-cadencia={d.fps}>{fraseDaCadencia(projecto)}</p>}
          {!e.aExportar && outra && (
            <div className="corte-linha">
              <Botao variante="fantasma" title="Só muda o ficheiro: os cortes, a música e as legendas ficam iguais"
                onClick={() => { setErroCadencia(null); mudar((p) => escolherCadencia(p, outra)).catch((x) => setErroCadencia(`Não ficou feito: ${String(x)}`)); }}>
                Sair a {outra}
              </Botao>
            </div>
          )}
          {erroCadencia && <p className="corte-erro" role="alert">{erroCadencia}</p>}
          {!e.aExportar && x && !video.erro && <UltimoVideo x={x} bytes={video.ficheiro?.bytes ?? null} formato={`${d.largura}×${d.altura} · ${d.codec_video.toUpperCase()}`} />}
          {!e.aExportar && video.erro && x && (
            <p className="corte-aviso">O último vídeo exportado já não está no sítio. Exporta outra vez.</p>
          )}
          {!e.aExportar && desactualizado && (
            <p className="corte-aviso">O projecto mudou depois desta exportação. Exporta outra vez para o vídeo levar as mudanças.</p>
          )}
        </Passo>

        <Texto daFila={noHub.daFila} ligado={noHub.ligado} pecaId={pecaId} />
        <Subir projecto={projecto} e={e} pecaId={pecaId} noHub={noHub} pronto={pronto} />
        <ParaAprovar e={e} pecaId={pecaId} noHub={noHub} pronto={pronto} visto={Boolean(x?.visto)} temCapa={Boolean(projecto.capa?.imagem)} />
        {pecaId && <DoHub pecaId={pecaId} noHub={noHub} />}
        <Lugar onde="entregar" fim projecto={projecto} caminho={aberto.caminho} />
      </div>
    </div>
  );
}

/** `falta`: quanto falta, se quem está a trabalhar o souber dizer; senão conta-se aqui. */
function Progresso({ fraccao, texto, falta }: { fraccao: number | null; texto: string; falta?: string | null }) {
  const pct = fraccao === null ? undefined : Math.round(fraccao * 100);
  // Pelo ritmo desde que se começou a ver andar; o que já vinha feito de uma exportação cancelada não conta.
  const inicio = useRef<{ em: number; fraccao: number } | null>(null);
  if (fraccao === null) inicio.current = null;
  else inicio.current ??= { em: Date.now(), fraccao };
  const passou = inicio.current ? Date.now() - inicio.current.em : 0;
  const andou = inicio.current && fraccao !== null ? fraccao - inicio.current.fraccao : 0;
  const minutos = fraccao !== null && passou > 20_000 && andou > 0.005 ? Math.round(((1 - fraccao) * passou) / andou / 60_000) : 0;
  return (
    <div className="corte-pilha-curta">
      <div className="corte-barra" role="progressbar" aria-label={texto} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <div className={pct === undefined ? "indeterminada" : ""} style={{ width: pct === undefined ? "30%" : `${pct}%` }} />
      </div>
      <span className="mut pequeno">{texto}{pct === undefined ? "" : ` · ${pct}%`}{falta !== undefined ? (falta ? ` · ${falta}` : "") : minutos >= 2 ? ` · faltam uns ${minutos} min` : ""}</span>
    </div>
  );
}

function UltimoVideo({ x, bytes, formato }: { x: NonNullable<EstadoDaEntrega["ultima"]>; bytes: number | null; formato: string }) {
  const r = x.relatorio;
  const refeito = oQueSeRefez(r);
  const quando = new Date(x.em).toLocaleString("pt-PT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const pasta = x.ficheiro.replace(/[\\/][^\\/]*$/, "");
  const lufs = (v: number, casas: number) => v.toFixed(casas).replace(".", ",").replace("-", "−");
  return (
    <>
      <div className="corte-linha corte-entre">
        <p className="corte-ok entregar-feito">
          Feito: vídeo de {duracao(x.duracao_ms)}{r.legendas > 0 ? " com legendas" : ""}, a {quando}.
        </p>
        <Botao variante="fantasma" onClick={() => void abrirPasta(pasta).catch(() => undefined)}>Abrir a pasta</Botao>
      </div>
      {refeito && <p className="mut pequeno">{refeito}</p>}
      <details className="corte-definicoes entregar-detalhe">
        <summary>Ver mais</summary>
        <p className="mut pequeno">{x.ficheiro}</p>
        <p className="mut pequeno">
          {formato}{bytes ? ` · ${megabytes(bytes)}` : ""} · {r.legendas} legendas · volume {r.volume_original_lufs != null ? `${lufs(r.volume_original_lufs, 1)} → ` : ""}
          {lufs(r.volume_alvo_lufs, 0)} LUFS · {r.feito_por ?? r.codificador}
          {r.partes && r.refeitas !== undefined ? ` · refeitas ${r.refeitas} de ${r.partes} partes` : ""}
        </p>
      </details>
      {r.aviso && <p className="corte-aviso">{r.aviso}</p>}
    </>
  );
}

function Capa({ projecto }: { projecto: Projecto }) {
  const nav = useNavegacao();
  const imagem = projecto.capa?.imagem ?? null;
  const { ficheiro, erro } = useFicheiro(imagem);
  return (
    <section className="cartao" aria-label="Capa">
      <div className="cartao-topo">
        <h2>Capa</h2>
        <Botao onClick={() => nav.ir("montar/capa")}>{imagem ? "Fazer outra capa" : "Fazer a capa"}</Botao>
      </div>
      <p className="mut pequeno">{imagem ? (projecto.capa?.titulo ?? "Sem título") : "De um fotograma do vídeo, com o título e a marca."}</p>
      {erro && <p className="corte-aviso">A imagem da capa já não está no sítio: {erro}.</p>}
      {ficheiro && <img className="entregar-capa" src={ficheiro.url} alt="Capa da peça" />}
    </section>
  );
}

function Texto({ daFila, ligado, pecaId }: { daFila: PecaNaFila | null; ligado: boolean; pecaId: string | null }) {
  const textos = daFila?.textos_da_publicacao ?? [];
  return (
    <Passo
      n={3}
      titulo="Texto da publicação"
      feito={textos.length > 0 && textos.every((t) => t.legenda)}
      nota={
        daFila
          ? textos.length ? "Do calendário do Hub. Muda-se lá." : "Sem publicações no calendário do Hub para esta peça."
          : !pecaId ? "Este projecto não está ligado a uma peça do Hub."
          : ligado ? "A peça não está na tua fila do Hub." : "Entra no Hub, em «O meu trabalho», para o ler."
      }
    >
      {textos.map((t) => (
        <div key={t.conta} className="entregar-texto">
          <div className="mut pequeno">
            {[t.conta, t.redes.join(", "), t.hora?.slice(0, 5)].filter(Boolean).join(" · ")}
          </div>
          <p>{t.legenda ?? "(sem texto ainda)"}</p>
          {t.hashtags.length > 0 && <p className="entregar-hashtags">{t.hashtags.join(" ")}</p>}
        </div>
      ))}
    </Passo>
  );
}

const NOME_DO_PASSO: Record<PassoDaSubida, string> = {
  final: "A subir o vídeo",
  capa: "A subir a capa",
  outro: "A subir o ficheiro",
};

function Subir({ projecto, e, pecaId, noHub, pronto }: {
  projecto: Projecto; e: EstadoDaEntrega; pecaId: string | null; noHub: NoHubAgora; pronto: boolean;
}) {
  const [outro, setOutro] = useState<TipoDeFicheiro>("final");
  const [aviso, setAviso] = useState<string | null>(null);
  const x = e.ultima;
  const subida = x?.subida && x.subida.peca_id === pecaId ? x.subida : null;
  const imagem = projecto.capa?.imagem;
  const aMeio = Boolean(pecaId && x?.a_meio === pecaId && !subida && !e.aSubir && pronto);
  const falta = [!subida && "o vídeo final", imagem && !capaSubiu(x, pecaId, imagem) && "a capa"].filter(Boolean);
  const tudo = Boolean(subida && !subida.por_gravar) && falta.length === 0;
  const fechada = motivoFechada(noHub.estado?.estado);
  const podeSubir = Boolean(pecaId && noHub.ligado && noHub.estado && !fechada);
  return (
    <Passo
      n={4}
      titulo="Subir para a peça"
      feito={pronto && tudo}
      nota={
        !pecaId ? "Este projecto não está ligado a uma peça do Hub. Escolhe a peça em «O meu trabalho» para o ligar."
        : !noHub.ligado ? "Entra no Hub, em «O meu trabalho», para subir."
        : !noHub.estado ? (noHub.erro ?? "A ler a peça no Hub…")
        : tudo ? "Está tudo na pasta da peça, no Drive."
        : fechada ? fechada
        : !x ? "Exporta o vídeo primeiro."
        : aMeio ? "A subida do vídeo ficou a meio. Continua de onde ficou."
        : subida?.por_gravar ? "Falta gravar o vídeo na peça."
        : `Falta subir ${falta.join(" e ")}.`
      }
      accao={
        <>
        {e.subidaId && (
          <Botao disabled={e.aCancelar} title="O que já subiu perde-se. Para só parar, fecha o editor: da próxima vez continua." onClick={() => cancelarSubida(projecto.id)}>
            {e.aCancelar ? "A cancelar…" : "Cancelar"}
          </Botao>
        )}
        <Botao
          variante={pecaId && pronto && (!subida || subida.por_gravar) ? "principal" : "secundario"}
          disabled={!podeSubir || !pronto || tudo || Boolean(e.aSubir)}
          onClick={() => {
            setAviso(null);
            void subirEntrega(projecto, pecaId!).then(noHub.actualizar);
          }}
        >
          {e.aSubir && e.aSubir !== "outro" ? "A subir…" : subida?.por_gravar ? "Tentar gravar outra vez" : aMeio ? "Continuar a subir" : "Subir"}
        </Botao>
        </>
      }
    >
      {e.aSubir && <Progresso fraccao={e.subidaFraccao} texto={NOME_DO_PASSO[e.aSubir]} falta={e.subidaFalta} />}
      {e.notaSubida && <p className="mut pequeno" role="status">{e.notaSubida}</p>}
      {e.erroSubida && <p className="corte-erro" role="alert">{e.erroSubida}{subida ? " O vídeo não volta a subir." : ""}</p>}
      {subida && !subida.por_gravar && (
        <p className="corte-ok">
          O vídeo subiu{subida.numero ? ` como v${subida.numero}` : ""}{subida.e_a_arte ? " e é o vídeo da peça no Hub" : ""}.{" "}
          {subida.url && <a href={subida.url} target="_blank" rel="noreferrer">Ver no Drive</a>}
        </p>
      )}
      {subida?.avisos?.map((a) => <p key={a} className="corte-aviso">{a}</p>)}
      {subida && !subida.por_gravar && !subida.e_a_arte && !subida.avisos?.length && (
        <p className="corte-aviso">A peça já tinha outra arte, que não é vídeo, e o Hub manteve-a. Confirma no Hub o que vai a aprovar.</p>
      )}
      {podeSubir && (
        <details className="entregar-outro">
          <summary>Subir outro ficheiro para a pasta da peça</summary>
          <div className="corte-linha">
            <select className="campo" aria-label="Tipo do ficheiro" value={outro} onChange={(ev) => setOutro(ev.target.value as TipoDeFicheiro)}>
              <option value="final">Vídeo final feito noutro programa</option>
              <option value="capa">Capa (imagem)</option>
            </select>
            <Botao
              disabled={Boolean(e.aSubir)}
              onClick={async () => {
                setAviso(null);
                const escolhido = await open({ multiple: false, directory: false }).catch(() => null);
                if (typeof escolhido !== "string") return;
                const nome = await subirOutro(projecto.id, pecaId!, escolhido, outro);
                if (nome) setAviso(`Subiu «${nome}».`);
                await noHub.actualizar();
              }}
            >
              Escolher e subir…
            </Botao>
          </div>
          {aviso && <p className="corte-ok">{aviso}</p>}
        </details>
      )}
    </Passo>
  );
}

/** As versões entregues desta peça. «Abrir para editar» abre uma cópia, e só aparece quando o Hub o deixar (F3). */
function Versoes({ pecaId, noHub }: { pecaId: string; noHub: NoHubAgora }) {
  const nav = useNavegacao();
  const [versoes, setVersoes] = useState<Versao[] | null>(null);
  const [aAbrir, setAAbrir] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  // Lê-se outra vez quando o estado da peça se actualiza (também depois de subir).
  useEffect(() => {
    if (!noHub.estado) return;
    let vivo = true;
    lerVersoes(pecaId)
      .then((v) => vivo && setVersoes(v))
      .catch((x) => vivo && setErro(String(x)));
    return () => {
      vivo = false;
    };
  }, [pecaId, noHub.estado]);
  const peca = nav.peca ?? (noHub.daFila && paraOInicio(noHub.daFila));
  const abrir = async (v: Versao) => {
    if (!peca) return;
    setErro(null);
    setAAbrir(v.ficheiro_id);
    try {
      nav.ir("montar", { ...peca, projecto: await abrirVersao(pecaId, v.ficheiro_id) });
    } catch (x) {
      setErro(String(x));
    } finally {
      setAAbrir(null);
    }
  };
  return (
    <Cartao titulo="Versões" contagem={versoes?.length}>
      {!versoes && !erro && <p className="mut pequeno">A ler as versões…</p>}
      {versoes?.length === 0 && <p className="mut pequeno">Nenhuma ainda. Cria-se uma de cada vez que o vídeo sobe.</p>}
      {versoes?.map((v) => (
        <div key={v.ficheiro_id} className="bloco-chip linha">
          <span className="forte">v{v.numero}</span>
          <span className="cresce mut pequeno">
            {[v.quem, v.em && new Date(v.em).toLocaleString("pt-PT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })].filter(Boolean).join(" · ")}
          </span>
          {ABRIR_DO_HUB && (
            <Botao onClick={() => void abrir(v)} disabled={!peca || Boolean(aAbrir)} title="Abre uma cópia; a versão entregue fica como está">
              {aAbrir === v.ficheiro_id ? "A abrir…" : "Abrir para editar"}
            </Botao>
          )}
        </div>
      ))}
      {erro && <p className="corte-erro">{erro}</p>}
    </Cartao>
  );
}

function ParaAprovar({ e, pecaId, noHub, pronto, visto, temCapa }: {
  e: EstadoDaEntrega; pecaId: string | null; noHub: NoHubAgora; pronto: boolean; visto: boolean; temCapa: boolean;
}) {
  const [confirmar, setConfirmar] = useState(false);
  const [aEntregar, setAEntregar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const estado = noHub.estado?.estado;
  const entregue = estado === "para_aprovar" || estado === "aprovado" || estado === "publicado";
  const subiu = Boolean(pronto && e.ultima?.subida && !e.ultima.subida.por_gravar && e.ultima.subida.peca_id === pecaId);
  const pode = Boolean(estado && ["por_fazer", "em_edicao", "alteracoes_pedidas"].includes(estado)) && subiu && !e.aSubir;

  const entregar = async () => {
    if (!pecaId) return;
    setConfirmar(false);
    setErro(null);
    setAEntregar(true);
    try {
      await entregarParaAprovar(pecaId);
    } catch (x) {
      setErro(x instanceof Error ? x.message : String(x));
    }
    await noHub.actualizar();
    setAEntregar(false);
  };

  return (
    <Passo
      n={5}
      titulo="Entregar para aprovação"
      feito={entregue}
      nota={
        entregue ? `No Hub: ${NOME_DO_ESTADO[estado!]}. A aprovação faz-se lá.`
        : subiu ? "Só sai daqui quando carregas em «Aprovo». Depois é aprovado no Hub, como hoje."
        : "Só depois de este vídeo ter subido para a peça."
      }
      accao={
        !entregue && !confirmar && (
          <Botao variante={pode ? "principal" : "secundario"} disabled={!pode || aEntregar} onClick={() => setConfirmar(true)}>
            {aEntregar ? "A entregar…" : "Aprovo, entregar"}
          </Botao>
        )
      }
    >
      {confirmar && pode && (
        <div className="corte-aviso entregar-confirmar">
          <span>Entregar esta peça para aprovação no Hub?{visto ? "" : " Ainda não viste o vídeo até ao fim."}{temCapa ? "" : " Ainda não tem capa."}</span>
          <div className="corte-linha">
            <Botao variante="principal" onClick={() => void entregar()}>Sim, entregar</Botao>
            <Botao variante="fantasma" onClick={() => setConfirmar(false)}>Ainda não</Botao>
          </div>
        </div>
      )}
      {erro && <p className="corte-erro" role="alert">{erro}</p>}
    </Passo>
  );
}

function NoHub({ pecaId, noHub }: { pecaId: string | null; noHub: NoHubAgora }) {
  const { estado, daFila, ligado, erro } = noHub;
  const nota = estado?.nota ?? daFila?.nota ?? null;
  return (
    <Cartao titulo="No Hub">
      {!pecaId && <p className="mut pequeno">Projecto sem peça do Hub. Escolhe a peça em «O meu trabalho» para o ligar.</p>}
      {pecaId && !ligado && <p className="mut pequeno">Sem sessão: entra no Hub, em «O meu trabalho».</p>}
      {pecaId && ligado && !estado && <p className="mut pequeno">{erro ?? "A ler a peça…"}</p>}
      {estado && (
        <>
          <div><span className="chip">{NOME_DO_ESTADO[estado.estado]}</span></div>
          {estado.estado === "alteracoes_pedidas" || (estado.estado === "em_edicao" && nota) ? (
            <div className="bloco-chip">
              <span className="forte">Alterações pedidas</span>
              <span className="entregar-nota">{nota ?? "Sem nota escrita no Hub."}</span>
            </div>
          ) : null}
          {daFila && (
            <div className="pequeno">
              <span className="mut">Tempo de edição: </span>
              {textoDoTempo(daFila.tempo_de_edicao_segundos)}
            </div>
          )}
          {erro && <p className="corte-erro">{erro}</p>}
          <div className="corte-linha">
            <a className="botao botao-secundario" href={pecaNoHub(pecaId!)} target="_blank" rel="noreferrer">Abrir no Hub</a>
            {daFila?.pasta_do_drive_url && (
              <a className="botao botao-secundario" href={daFila.pasta_do_drive_url} target="_blank" rel="noreferrer">Pasta no Drive</a>
            )}
          </div>
        </>
      )}
    </Cartao>
  );
}
