// F4 · Visor do Corte: toca a linha do tempo (com os cortes já feitos) e o trecho de uma sugestão antes de decidir.
// Toca cópias leves (copias.ts); os originais não se tocam. Teclas: espaço toca/pára, setas andam uma imagem.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { Botao } from "../base/componentes";
import { GuiaZonaSegura } from "../base/GuiaZonaSegura";
import { corteLegendasVerificar, duracao, megabytes } from "./api";
import { useCopias, type EstadoCopia } from "./copias";
import { estiloDaCor, FiltroDaCor, useCorDoClip, type VistaDaCor } from "./corNoVisor"; // F1
import type { NoMontar } from "../montar/contexto";
import { useLeitor } from "./leitor";
import { comoSeVe, gravacaoDe, imagemDoPlano } from "../camaras/camaras"; // várias câmaras
import { useSomDaAula } from "../camaras/somDaAula"; // várias câmaras
import { clipsDeVideo } from "./edicao";
import { TelaDaImagem, useImagemNoVisor } from "../imagem/ImagemNoVisor"; // imagem
import { CamadasDoMotion } from "../motion/CamadasDoMotion";
import { camadasDoMotion, fechoMs } from "../motion/tempos";
import { useMusicaNoVisor } from "./musicaNoVisor"; // F2
import { useSomNoVisor } from "./somNoVisor"; // F2
import { useDesenhoNoVisor, useTocarDesenho } from "../ritmo/desenhoNoVisor"; // ritmo
import { useSonsNoVisor, useTocarSons } from "./sonsNoVisor"; // Envato
import { calados } from "../ia/voz";
import { useProjectoAOuvir, useTocarOQueSeExperimenta } from "../envato/experimentar"; // Envato
import type { Projecto } from "./projecto";
import { ouvirMover, ouvirTrechos, publicarCopias, publicarCursor, type TrechoAVer } from "./visorEventos";
import { useTempos } from "../imagem/tempos"; // imagem
import { andarUmaImagem, continuaDe, duracaoDoPedaco, duracaoTotal, emPartes, inicios, ondeEsta, parteDe, pedacoDoTrecho, pedacosDoProjecto, relogio, type Parte, type Pedaco } from "./visorTempo";
import "./visor.css";

type Blocos = Projecto["legendas"]["blocos"];
const SEM_PARTES: Parte[] = [];

/** Tamanho CSS por cada unidade do «Fontsize» do ASS: o libass mede a Montserrat pela altura total (1,562 em). */
const LETRA_DO_ASS = 1 / 1.562;
/** Com várias câmaras, o som toca-se à parte da imagem. */
const CALADO = () => 0;

export function Visor({ projecto, vistaDaCor = "depois", profissional }: Pick<NoMontar, "projecto"> & { vistaDaCor?: VistaDaCor; profissional: boolean }) {
  const { brutos } = projecto;
  const [trecho, setTrecho] = useState<TrechoAVer | null>(null);
  const [verLegendas, setVerLegendas] = useState(true);
  const [verZona, setVerZona] = useState(false);
  const caixa = useRef<HTMLElement>(null);
  const tDaLinha = useRef(0);

  const daLinha = useMemo(() => pedacosDoProjecto(projecto), [projecto.linha_do_tempo, brutos]); // eslint-disable-line react-hooks/exhaustive-deps
  const brutoDoTrecho = trecho ? brutos.find((b) => b.id === trecho.bruto_id) : undefined;
  // Os pedaços do som; e os que se vêem, que com várias câmaras podem ser de outro ficheiro.
  const doSom = useMemo<Pedaco[]>(
    () => (trecho && brutoDoTrecho ? [pedacoDoTrecho(trecho, brutoDoTrecho.media.duracao_ms)] : daLinha),
    [trecho, brutoDoTrecho, daLinha],
  );
  const visto = useMemo(() => comoSeVe(projecto), [projecto]); // várias câmaras
  const imagemDe = useMemo(() => new Map(clipsDeVideo(projecto).map((c) => [c.id, { camara: c.camara, por_cima: c.por_cima }])), [projecto.linha_do_tempo]); // eslint-disable-line react-hooks/exhaustive-deps
  const deCima = (p: Pedaco) => (p.clip_id && imagemDe.get(p.clip_id)?.por_cima) || null;
  // Com a imagem de um ficheiro e o som de outro, toca-se cada um à parte.
  const varias = useMemo(() => doSom.some((p) => gravacaoDe(projecto, p.bruto_id) || deCima(p)), [doSom, imagemDe, projecto.gravacoes, brutos]); // eslint-disable-line react-hooks/exhaustive-deps
  const tempos = useTempos(projecto); // imagem: os planos que mudam de velocidade a meio
  const comTempo = useMemo(() => (tempos ? doSom.map((p) => (p.clip_id && tempos[p.clip_id] ? { ...p, tempo: tempos[p.clip_id] } : p)) : doSom), [doSom, tempos]);
  const pedacos = useMemo<Pedaco[]>(
    () => (varias ? continuaDe(comTempo.map((p) => imagemDoPlano(projecto, { ...p, ...(p.clip_id && imagemDe.get(p.clip_id)) })), (p) => Boolean(deCima(p))) : comTempo),
    [varias, comTempo, imagemDe, projecto.gravacoes, brutos], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const [primeiro, setPrimeiro] = useState<string | null>(null);
  const copias = useCopias(projecto, primeiro);
  const urlDaCopia = useCallback(
    (id: string) => {
      const c = copias.porBruto[id];
      return c?.tipo === "pronta" ? c.url : null;
    },
    [copias.porBruto],
  );
  // F2: com «limpar» ou «realçar» ligados toca-se a cópia com o som tratado; «Antes» volta ao som de origem.
  const [antes, setAntes] = useState(false);
  const usados = useMemo(() => [...new Set([...pedacos, ...doSom].map((p) => p.bruto_id))], [pedacos, doSom]);
  const usadosNoSom = useMemo(() => [...new Set(doSom.map((p) => p.bruto_id))], [doSom]);
  const som = useSomNoVisor({ projecto, usados: usadosNoSom, urlDaCopia });
  const somTratado = som.urlDe;
  const deOrigem = antes || som.deOrigem;
  // Um bruto comprido vê-se à medida que a cópia se faz: `aTocarDe` são os pedaços partidos pelo que já há.
  const partesDe = useCallback(
    (id: string) => {
      const c = copias.porBruto[id];
      return c?.tipo === "a_fazer" ? c.partes : SEM_PARTES;
    },
    [copias.porBruto],
  );
  const chaveDasPartes = usados.map((id) => `${id}:${partesDe(id).length}`).join();
  const aTocarDe = useMemo(() => emPartes(pedacos, partesDe), [pedacos, chaveDasPartes]); // eslint-disable-line react-hooks/exhaustive-deps
  const urlDe = useCallback(
    (id: string) => {
      const parte = parteDe(id);
      if (parte) return partesDe(parte.bruto_id)[parte.n]?.url ?? null;
      return (antes ? null : somTratado(id)) ?? urlDaCopia(id);
    },
    [antes, somTratado, urlDaCopia, partesDe],
  );
  const prontas = daLinha.length > 0 && daLinha.every((p) => urlDe(p.bruto_id)) && pedacos.every((p) => urlDe(p.bruto_id));
  const aOuvir = useProjectoAOuvir(projecto); // Envato: a música ou o efeito que se está a experimentar
  const sons = useSonsNoVisor({ projecto: aOuvir.projecto, ligada: !trecho, prontas, deOrigem });
  const desenho = useDesenhoNoVisor({ projecto, ligada: !trecho && !antes, prontas }); // ritmo
  // Quanto se ouve da câmara e da música: menos debaixo de uma voz, e calado antes de certos cortes.
  const resto = useCallback((ms: number) => sons.resto(ms) * desenho.resto(ms), [sons.resto, desenho.resto]);
  // Num trecho ouve-se tudo: é para se perceber o que lá está.
  const semConversa = useMemo(() => (trecho ? [] : calados(projecto)), [trecho, projecto]);
  const daCamara = useCallback((ms: number) => (semConversa.some(([de, ate]) => ms >= de && ms < ate) ? 0 : resto(ms)), [semConversa, resto]);
  const somDaAula = useMemo(() => (varias ? emPartes(doSom, partesDe).pedacos : null), [varias, doSom, chaveDasPartes]); // eslint-disable-line react-hooks/exhaustive-deps
  const aula = useSomDaAula({ pedacos: somDaAula, urlDe, volume: daCamara });
  const leitor = useLeitor(aTocarDe.pedacos, urlDe, trecho ? 0 : fechoMs(projecto), varias ? CALADO : daCamara, varias ? aula : null, projecto.destino.fps || 30);
  const camadas = useMemo(() => (trecho ? [] : camadasDoMotion(projecto, duracaoTotal(daLinha))), [trecho, projecto, daLinha]);
  const { t, total, aTocar, tocar, parar, irPara, preparar } = leitor;

  const indice = aTocarDe.de[leitor.indice] ?? 0;
  const pedaco = pedacos[indice] as Pedaco | undefined;
  const comecos = useMemo(() => inicios(pedacos), [pedacos]);
  const bruto = brutos.find((b) => b.id === pedaco?.bruto_id);
  const imagem = useImagemNoVisor(visto, pedaco?.clip_id, tempos); // imagem: quando há, também faz a cor simples
  const corSimples = useCorDoClip(visto, pedaco?.clip_id, vistaDaCor); // F1
  const cor = imagem.tabelas ? null : corSimples;
  const copia = bruto ? copias.porBruto[bruto.id] : undefined;
  const aTocarAgora = aTocarDe.pedacos[leitor.indice] as Pedaco | undefined;
  /** Há imagem para mostrar aqui: a cópia inteira, ou a parte dela onde está o cursor. */
  const ve = Boolean(aTocarAgora && urlDe(aTocarAgora.bruto_id));
  // Sem imagem para mostrar aqui (cópia por acabar), o som também espera.
  useEffect(() => aula.acompanhar(t, aTocar && varias && ve), [aula.acompanhar, t, aTocar, varias, ve, somDaAula, urlDe]);
  const blocos = useLegendas(projecto);
  const musica = useMusicaNoVisor({ projecto: aOuvir.projecto, t, agora: leitor.agora, total, aTocar, ligada: !trecho, prontas, volume: resto, deOrigem }); // F2
  const propsDosSons = useTocarSons(sons.tocador, t, leitor.agora, aTocar, !trecho);
  useTocarOQueSeExperimenta(aOuvir.x, aOuvir.x?.musica ? musica.pronta : sons.pronta, leitor);
  useTocarDesenho(desenho.tocador, t, leitor.agora, aTocar); // ritmo

  // As miniaturas da linha do tempo tiram-se das mesmas cópias.
  useEffect(() => {
    publicarCopias(Object.fromEntries(brutos.flatMap((b) => {
      const url = urlDaCopia(b.id);
      return url ? [[b.id, url]] : [];
    })));
  }, [brutos, urlDaCopia]);

  // O bruto que se está a ver passa à frente na fila das cópias.
  useEffect(() => setPrimeiro(bruto?.id ?? null), [bruto?.id]);

  // «Ver» numa sugestão: mostra o trecho do bruto, com um segundo de cada lado, e começa a tocar.
  const emTrecho = useRef(false);
  const agora = useRef(0);
  agora.current = t;
  useEffect(
    () =>
      ouvirTrechos((novo) => {
        if (!emTrecho.current) tDaLinha.current = agora.current;
        emTrecho.current = true;
        parar();
        preparar(0, true);
        setTrecho({ ...novo });
        caixa.current?.scrollIntoView({ block: "nearest" });
      }),
    [parar, preparar],
  );
  // O mesmo trecho pedido outra vez não muda os pedaços: recomeça à mão.
  useEffect(() => {
    if (trecho) irPara(0);
  }, [trecho, irPara]);

  const voltarALinha = useCallback(() => {
    emTrecho.current = false;
    parar();
    preparar(tDaLinha.current, false);
    setTrecho(null);
  }, [parar, preparar]);

  // O cursor para quem edita a linha do tempo (visorEventos.ts).
  const tNaLinha = trecho ? tDaLinha.current : t;
  useEffect(() => {
    const onde = ondeEsta(daLinha, tNaLinha);
    publicarCursor(
      onde && {
        projecto_id: projecto.id,
        t_ms: tNaLinha,
        total_ms: duracaoTotal(daLinha), // sem o fecho do Motion: é o que se pode cortar
        bruto_id: daLinha[onde.indice].bruto_id,
        no_bruto_ms: onde.no_bruto_ms,
        a_tocar: aTocar,
        na_linha: !trecho,
      },
    );
  }, [projecto.id, daLinha, tNaLinha, aTocar, trecho]);
  useEffect(() => () => publicarCursor(null), []);
  useEffect(
    () =>
      ouvirMover((ms) => {
        if (emTrecho.current) {
          tDaLinha.current = ms;
          voltarALinha();
        } else {
          irPara(ms);
        }
      }),
    [irPara, voltarALinha],
  );

  // Uma sugestão de um bruto que saiu do projecto: volta à linha do tempo.
  useEffect(() => {
    if (trecho && !brutoDoTrecho) voltarALinha();
  }, [trecho, brutoDoTrecho, voltarALinha]);

  const alternar = useCallback(() => (aTocar ? parar() : tocar()), [aTocar, parar, tocar]);
  const andar = useCallback(
    (sentido: 1 | -1) => {
      parar();
      irPara(andarUmaImagem(pedacos, agora.current, sentido, projecto.destino.fps || 30));
    },
    [parar, irPara, pedacos, projecto.destino.fps],
  );

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const alvo = e.target instanceof HTMLElement ? e.target : null;
      if (alvo?.closest("input, select, textarea, [contenteditable]")) return;
      if (e.key === " ") {
        // Num botão, o espaço carrega nele.
        if (alvo?.closest("button, summary, a, label")) return;
        e.preventDefault();
        alternar();
      } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        andar(e.key === "ArrowRight" ? 1 : -1);
      }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [alternar, andar]);

  if (brutos.length === 0) return null;

  const { largura, altura } = projecto.destino;
  const vertical = altura / Math.max(largura, 1) > 1.7;
  const nomeDoTrecho = trecho && brutoDoTrecho ? brutoDoTrecho.nome : null;

  return (
    <section ref={caixa} className="cartao corte-pilha visor" aria-label="Visor">
      {trecho && (
        <div className="corte-linha corte-entre visor-trecho">
          <span className="mut">
            <strong>{trecho.excerto ? "A ver um trecho." : "A ver uma sugestão."}</strong> {nomeDoTrecho}{trecho.motivo ? `: ${trecho.motivo}` : ""}
          </span>
          <Botao onClick={voltarALinha}>Voltar à linha do tempo</Botao>
        </div>
      )}

      <div
        className="visor-palco"
        data-t={Math.round(t)}
        data-total={Math.round(total)}
        data-pedaco={indice}
        data-pedacos={pedacos.length}
        data-a-tocar={aTocar}
        data-copia={copia?.tipo}
        data-som={bruto && !antes && somTratado(bruto.id) ? "tratado" : "origem"}
      >
        <div className="visor-quadro" style={{ aspectRatio: `${largura} / ${altura}` }} onClick={alternar}>
          {([0, 1] as const).map((k) => (
            <video key={k} {...leitor.propsDoVideo(k)} className={k === leitor.activo && ve ? "activo" : ""} style={k === leitor.activo ? { ...estiloDaCor(cor), objectPosition: imagem.sitio } : undefined} />
          ))}
          {imagem.ha && ve && (
            <TelaDaImagem imagem={imagem} t={t} fps={projecto.destino.fps} vista={vistaDaCor} destino={[largura, altura]} />
          )}
          <FiltroDaCor cor={cor} vista={vistaDaCor} />
          <audio {...musica.props} />
          {varias && aula.props.map((x, k) => <audio key={k} {...x} />)}
          <audio {...desenho.props} />
          <audio {...propsDosSons} />
          <CamadasDoMotion camadas={camadas.filter((c) => !c.fecho)} t={t} />
          {verLegendas && !trecho && <Legenda blocos={blocos} t={t} projecto={projecto} />}
          <CamadasDoMotion camadas={camadas.filter((c) => c.fecho)} t={t} />
          {verZona && vertical && <GuiaZonaSegura />}
        </div>
        {bruto && copia && copia.tipo !== "pronta" && !ve && (
          <Espera nome={bruto.nome} copia={copia} tentar={() => copias.tentarOutraVez(bruto)} />
        )}
        {leitor.aEsperar && ve && (
          <div className="visor-espera" role="status">
            <span>À espera do vídeo…</span>
          </div>
        )}
      </div>

      <Regua
        pedacos={pedacos}
        inicios={comecos}
        total={total}
        t={t}
        irPara={irPara}
        sai={trecho && !trecho.excerto && pedaco ? [trecho.inicio_ms - pedaco.entrada_ms, trecho.fim_ms - pedaco.entrada_ms] : null}
      />

      <div className="corte-linha corte-entre visor-comandos">
        <div className="corte-linha">
          <Botao variante="principal" className="visor-tocar" onClick={alternar} title="Espaço. As setas andam uma imagem.">{aTocar ? "Parar" : "Tocar"}</Botao>
          {profissional ? (
            <>
              <Botao onClick={() => andar(-1)} aria-label="Uma imagem para trás" title="Seta para a esquerda">−1 imagem</Botao>
              <Botao onClick={() => andar(1)} aria-label="Uma imagem para a frente" title="Seta para a direita">+1 imagem</Botao>
              <span className="mono visor-relogio">{relogio(t)} / {relogio(total)}</span>
              {bruto && <span className="mut visor-bruto">{bruto.nome}</span>}
            </>
          ) : (
            <span className="visor-relogio">{duracao(t)} de {duracao(total)}</span>
          )}
        </div>
        <div className="corte-linha">
          {som.ligado && (
            <div className="corte-linha" role="group" aria-label="Som antes e depois">
              <Botao className="visor-liga" aria-pressed={antes} onClick={() => setAntes(true)}>Som antes</Botao>
              <Botao className="visor-liga" aria-pressed={!antes} onClick={() => setAntes(false)}>Depois</Botao>
            </div>
          )}
          {!trecho && blocos.length > 0 && (
            <Botao className="visor-liga" aria-pressed={verLegendas} onClick={() => setVerLegendas(!verLegendas)}>Legendas</Botao>
          )}
          {vertical && (
            <Botao className="visor-liga" aria-pressed={verZona} onClick={() => setVerZona(!verZona)} title="Onde a rede põe os botões e o texto dela">Zona segura</Botao>
          )}
          {profissional && <Cache copias={copias} largar={() => { leitor.largar(); musica.largar(); som.largar(); sons.largar(); desenho.largar(); publicarCopias({}); }} />}
        </div>
      </div>
      {copia?.tipo === "a_fazer" && ve && (
        <p className="mut visor-notas" role="status">A preparar {bruto?.nome} para ver: {Math.round(copia.fraccao * 100)}%. Já se vê até {duracao(copia.partes[copia.partes.length - 1].fim_ms)} do bruto.</p>
      )}
      {(som.nota || musica.nota || sons.nota || desenho.nota) && (
        <p className="mut visor-notas">{[som.nota && (antes ? "A ouvir o som de origem." : som.nota), musica.nota, sons.nota, desenho.nota].filter(Boolean).join(" ")}</p>
      )}
      {imagem.erro && <p className="corte-aviso" role="status">{imagem.erro}</p>}
      {leitor.erro && <p className="corte-erro">{leitor.erro}</p>}
    </section>
  );
}

/** As legendas que vão sair: as gravadas no projecto ou, sem elas, as que o exportar vai fazer. */
function useLegendas(projecto: Projecto): Blocos {
  const [blocos, setBlocos] = useState<Blocos>([]);
  const { brutos, corte, linha_do_tempo, legendas } = projecto;
  useEffect(() => {
    if (legendas.blocos.length > 0 && legendas.estilo.ligadas !== false) {
      setBlocos(legendas.blocos);
      return;
    }
    if (corte.transcricoes.length === 0 || legendas.estilo.ligadas === false) {
      setBlocos([]);
      return;
    }
    let vivo = true;
    corteLegendasVerificar(projecto)
      .then((v) => vivo && setBlocos(v.blocos))
      .catch(() => vivo && setBlocos([]));
    return () => {
      vivo = false;
    };
  }, [brutos, corte, linha_do_tempo, legendas, projecto.objectivo.codigo]); // eslint-disable-line react-hooks/exhaustive-deps
  return blocos;
}

/** A legenda do momento, como sai no vídeo: a palavra a ser dita na cor de destaque e um pouco maior. */
function Legenda({ blocos, t, projecto }: { blocos: Blocos; t: number; projecto: Projecto }) {
  const b = blocos.find((x) => t >= x.inicio_ms && t < x.fim_ms);
  if (!b) return null;
  const e = projecto.legendas.estilo;
  const { altura } = projecto.destino;
  const cq = (px: number) => `${(px / altura) * 100}cqh`;
  const caixa = (s: string) => (e.maiusculas ? s.toLocaleUpperCase("pt-PT") : s);
  const dita = b.palavras.reduce((k, w, i) => (t >= w.inicio_ms ? i : k), 0);
  const estilo: CSSProperties = {
    bottom: `${e.margem_fundo_pct}cqh`,
    fontFamily: e.letra,
    fontSize: cq(e.tamanho_px * LETRA_DO_ASS),
    color: e.cor,
    WebkitTextStroke: `${cq(2 * Math.max(2, Math.round(e.tamanho_px / 12)))} ${e.cor_contorno}`,
  };
  return (
    <div className="visor-legenda" style={estilo}>
      {b.palavras.length === 0
        ? b.texto
        : b.palavras.map((w, i) => (
            <span key={i}>
              {i > 0 && " "}
              <span style={i === dita ? { color: e.cor_destaque, fontSize: "1.12em" } : undefined}>{caixa(w.texto)}</span>
            </span>
          ))}
    </div>
  );
}

function Espera({ nome, copia, tentar }: { nome: string; copia: EstadoCopia; tentar: () => void }) {
  if (copia.tipo === "erro") {
    return (
      <div className="visor-espera" role="alert">
        <span>Não dá para ver {nome}: {copia.mensagem}</span>
        <Botao onClick={tentar}>Tentar outra vez</Botao>
      </div>
    );
  }
  const pct = copia.tipo === "a_fazer" ? Math.round(copia.fraccao * 100) : null;
  const ate = copia.tipo === "a_fazer" ? copia.partes[copia.partes.length - 1]?.fim_ms : undefined;
  return (
    <div className="visor-espera">
      <span>{pct === null ? `${nome} está na fila` : `A preparar ${nome} para ver · ${pct}%`}</span>
      {ate !== undefined && <span>Esta parte ainda não chegou. Já se vê até {duracao(ate)} do bruto.</span>}
      <div className="corte-barra" role="progressbar" aria-label={`Cópia de ${nome}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? 0}>
        <div style={{ width: `${pct ?? 0}%` }} />
      </div>
    </div>
  );
}

const Pedacos = memo(function Pedacos({ pedacos, inicios, total }: { pedacos: Pedaco[]; inicios: number[]; total: number }) {
  return (
    <>
      {pedacos.map((p, i) => (
        <div key={i} className="visor-pedaco" style={{ left: `${(inicios[i] / total) * 100}%`, width: `${(duracaoDoPedaco(p) / total) * 100}%` }} />
      ))}
    </>
  );
});

function Regua(props: {
  pedacos: Pedaco[];
  inicios: number[];
  total: number;
  t: number;
  irPara: (ms: number) => void;
  /** O que a sugestão tira, em ms do que se está a ver. */
  sai: [number, number] | null;
}) {
  const { pedacos, inicios, total, t, irPara, sai } = props;
  const regua = useRef<HTMLDivElement>(null);
  const daPosicao = (e: PointerEvent) => {
    const r = regua.current?.getBoundingClientRect();
    if (r && r.width > 0) irPara(((e.clientX - r.left) / r.width) * total);
  };
  const pct = (ms: number) => `${(Math.min(total, Math.max(0, ms)) / Math.max(total, 1)) * 100}%`;
  return (
    <div
      ref={regua}
      className={`visor-regua ${sai ? "com-trecho" : ""}`}
      role="slider"
      tabIndex={0}
      aria-label="Posição"
      aria-valuemin={0}
      aria-valuemax={Math.round(total)}
      aria-valuenow={Math.round(t)}
      aria-valuetext={`${relogio(t)} de ${relogio(total)}`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        daPosicao(e);
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && daPosicao(e)}
      onKeyDown={(e) => {
        if (e.key !== "Home" && e.key !== "End") return;
        e.preventDefault();
        irPara(e.key === "Home" ? 0 : total);
      }}
    >
      {total > 0 && <Pedacos pedacos={pedacos} inicios={inicios} total={total} />}
      {sai && (
        <div className="visor-sai" style={{ left: pct(sai[0]), width: pct(Math.min(total, sai[1]) - Math.max(0, sai[0])) }}>sai</div>
      )}
      <div className="visor-cursor" style={{ left: pct(t) }} />
    </div>
  );
}

function Cache({ copias, largar }: { copias: ReturnType<typeof useCopias>; largar: () => void }) {
  const { cache, ocupado, limpar } = copias;
  const [erro, setErro] = useState<string | null>(null);
  if (!cache || cache.copias === 0) return null;
  return (
    <details className="mut visor-cache" title={cache.pasta}>
      <summary>Cópias</summary>
      <span>{cache.copias} para ver · {megabytes(cache.bytes)}</span>
      <Botao
        variante="fantasma"
        disabled={ocupado}
        title="Apaga as cópias de todos os projectos; os originais não se tocam. As deste projecto voltam a fazer-se."
        onClick={() => {
          largar();
          setErro(null);
          limpar().catch((e) => setErro(String(e)));
        }}
      >
        Limpar
      </Botao>
      {erro && <span role="status">Não limpei: {erro}.</span>}
    </details>
  );
}
