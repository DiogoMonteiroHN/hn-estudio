import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { Botao, Cartao, Interruptor, textoTempo } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import {
  ALTURA,
  LARGURA,
  MODELOS,
  cobrir,
  desenharCapa,
  desenharRecorteGrelha,
  type Fonte,
  type Modelo,
} from "./desenho";
import { abrirPasta, guardarCapa, type CapaGuardada } from "./guardar";
import {
  carregarLogo,
  coresDeDestaque,
  logosDesenhaveis,
  useMarcaDaPeca,
  type LogoDaMarca,
} from "./marca";
import { GuiaZonaSegura } from "../base/GuiaZonaSegura";
import { CENTRO_4_5, dentro, type Rect } from "../base/zonaSegura";
import { proporFotogramas, type Proposta } from "./fotogramas";
import type { ProjectoDaCapa } from "./projectoDaCapa";
import { NoPalco, type NoMontar } from "../montar/contexto";
import { lerVideoExportado } from "../entregar/entrega";
import "./capa.css";

const N_MINIATURAS = 12;
const LOGO_PROVISORIO = "HIT NAILS";

type Estado =
  | { tipo: "parado" }
  | { tipo: "a_guardar" }
  | { tipo: "guardada"; capa: CapaGuardada }
  | { tipo: "erro"; mensagem: string };

interface Miniatura {
  tempo: number;
  url: string;
}

function slug(texto: string): string {
  return (
    texto
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "sem-peca"
  );
}

/** Tira miniaturas espaçadas do vídeo, num <video> à parte para não mexer no principal. */
async function tirarMiniaturas(url: string, cancelado: () => boolean): Promise<Miniatura[]> {
  const v = document.createElement("video");
  v.muted = true;
  v.preload = "auto";
  v.src = url;
  await new Promise<void>((ok, falha) => {
    v.onloadeddata = () => ok();
    v.onerror = () => falha(new Error("vídeo ilegível"));
  });
  const c = document.createElement("canvas");
  c.width = 90;
  c.height = 160;
  const ctx = c.getContext("2d");
  if (!ctx) return [];
  const lista: Miniatura[] = [];
  for (let i = 0; i < N_MINIATURAS; i++) {
    if (cancelado()) break;
    const tempo = ((i + 0.5) * v.duration) / N_MINIATURAS;
    await new Promise<void>((ok) => {
      v.onseeked = () => ok();
      v.currentTime = tempo;
    });
    const r = cobrir(v.videoWidth, v.videoHeight, c.width, c.height, 0.5);
    ctx.drawImage(v, r.x, r.y, r.l, r.a);
    lista.push({ tempo, url: c.toDataURL("image/jpeg", 0.7) });
  }
  v.removeAttribute("src");
  v.load();
  return lista;
}

/** Copia o fotograma actual para um canvas, para o «antes» não mudar quando se arrasta o vídeo. */
function congelar(fonte: Fonte): Fonte {
  const c = document.createElement("canvas");
  c.width = fonte.largura;
  c.height = fonte.altura;
  c.getContext("2d")?.drawImage(fonte.imagem, 0, 0);
  return { imagem: c, largura: c.width, altura: c.height };
}

/**
 * Capa a partir de um fotograma: escolher o fotograma, título com modelo da marca,
 * pré-visualização na grelha do perfil, exportar PNG 1080×1920 para o projecto.
 */
export const CapaNoMontar = ({ projecto, caminho }: NoMontar) => <Capa aberto={{ id: projecto.id, caminho, titulo: projecto.peca.titulo }} />;

/** Sem `aberto` (nenhum projecto no Montar) a capa faz-se à mesma, com qualquer vídeo ou imagem. */
export function Capa({ aberto = null }: { aberto?: ProjectoDaCapa | null }) {
  const { peca } = useNavegacao();
  const { id, caminho, titulo: tituloDaPeca } = aberto ?? {};
  const projecto = useMemo(() => (id && caminho ? { id, caminho, titulo: tituloDaPeca ?? "" } : null), [id, caminho, tituloDaPeca]);

  const videoRef = useRef<HTMLVideoElement>(null);
  const capaRef = useRef<HTMLCanvasElement>(null);
  const grelhaRef = useRef<HTMLCanvasElement>(null);

  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoPronto, setVideoPronto] = useState(false);
  const [erroVideo, setErroVideo] = useState<string | null>(null);
  const [duracao, setDuracao] = useState(0);
  const [tempo, setTempo] = useState(0);
  const [miniaturas, setMiniaturas] = useState<Miniatura[]>([]);
  /** Momentos nítidos, bem expostos e parados; null enquanto se procuram. */
  const [propostas, setPropostas] = useState<Proposta[] | null>(null);
  const [imagem, setImagem] = useState<Fonte | null>(null);
  const [antes, setAntes] = useState<Fonte | null>(null);

  const [titulo, setTitulo] = useState("");
  const [modelo, setModelo] = useState<Modelo>("centro");
  const [melhorar, setMelhorar] = useState(true);
  const [semFundoTitulo, setSemFundoTitulo] = useState(false);
  const [enquadrar, setEnquadrar] = useState(0.5);
  const [estado, setEstado] = useState<Estado>({ tipo: "parado" });
  const [letraPronta, setLetraPronta] = useState(0);
  const [verGuia, setVerGuia] = useState(false);
  const [rectTitulo, setRectTitulo] = useState<Rect | null>(null);

  // Marca da peça (Hub → Marketing → Marcas, pela F3). Sem ela: logo em texto e rosa Hit Nails.
  const estadoMarca = useMarcaDaPeca(peca?.marca);
  const marcaLida = estadoMarca.tipo === "lida" ? estadoMarca.marca : null;
  const cores = coresDeDestaque(marcaLida);
  const logos = marcaLida ? logosDesenhaveis(marcaLida) : [];
  const [corDestaque, setCorDestaque] = useState(cores[0].hex);
  const [logoId, setLogoId] = useState<string | null>(null);
  const [logoImagem, setLogoImagem] = useState<Fonte | null>(null);
  const [erroLogo, setErroLogo] = useState<string | null>(null);

  // Ao chegar a marca: primeira cor principal e primeiro logo.
  useEffect(() => {
    if (!marcaLida) return;
    setCorDestaque(coresDeDestaque(marcaLida)[0].hex);
    setLogoId(logosDesenhaveis(marcaLida)[0]?.id ?? null);
  }, [marcaLida]);

  useEffect(() => {
    const logo: LogoDaMarca | undefined = logos.find((l) => l.id === logoId);
    setLogoImagem(null);
    setErroLogo(null);
    if (!logo) return;
    let vivo = true;
    carregarLogo(logo)
      .then((img) => vivo && setLogoImagem({ imagem: img, largura: img.naturalWidth, altura: img.naturalHeight }))
      .catch((e) => vivo && setErroLogo(`O logo não abriu (${String(e)}); fica o nome em texto.`));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logoId, marcaLida]);

  const logoTexto = (marcaLida?.nome ?? LOGO_PROVISORIO).toLocaleUpperCase("pt-PT");

  // O canvas só desenha com a Montserrat depois de a letra carregar.
  useEffect(() => {
    let vivo = true;
    Promise.all([document.fonts.load(`800 100px Montserrat`), document.fonts.load(`700 40px Montserrat`)])
      .catch(() => undefined)
      .then(() => vivo && setLetraPronta((n) => n + 1));
    return () => {
      vivo = false;
    };
  }, []);

  const fonteActual = useCallback((): Fonte | null => {
    if (imagem) return imagem;
    const v = videoRef.current;
    if (v && videoPronto && v.videoWidth > 0) return { imagem: v, largura: v.videoWidth, altura: v.videoHeight };
    return null;
  }, [imagem, videoPronto]);

  const redesenhar = useCallback(() => {
    const capa = capaRef.current;
    const ctx = capa?.getContext("2d");
    if (!capa || !ctx) return;
    const { titulo: r } = desenharCapa(ctx, {
      fotograma: fonteActual(),
      antes,
      titulo,
      modelo,
      melhorar,
      semFundoTitulo,
      enquadrar,
      logo: logoId === "" ? "" : (logoImagem ?? logoTexto),
      corDestaque,
    });
    setRectTitulo(r);
    const g = grelhaRef.current?.getContext("2d");
    if (g) desenharRecorteGrelha(g, capa);
  }, [fonteActual, antes, titulo, modelo, melhorar, semFundoTitulo, enquadrar, logoId, logoImagem, logoTexto, corDestaque]);

  useEffect(() => {
    redesenhar();
  }, [redesenhar, letraPronta]);

  // Miniaturas do vídeo escolhido.
  useEffect(() => {
    if (!videoUrl) return;
    let cancelado = false;
    setMiniaturas([]);
    setPropostas(null);
    // Primeiro as miniaturas, que se vêem logo; as propostas demoram uns segundos.
    tirarMiniaturas(videoUrl, () => cancelado)
      .then((m) => !cancelado && setMiniaturas(m))
      .then(() => (cancelado ? [] : proporFotogramas(videoUrl, () => cancelado)))
      .catch(() => [] as Proposta[])
      .then((p) => !cancelado && setPropostas(p));
    return () => {
      cancelado = true;
    };
  }, [videoUrl]);

  useEffect(() => () => void (videoUrl && URL.revokeObjectURL(videoUrl)), [videoUrl]);

  // O vídeo exportado do projecto abre sozinho, se entretanto não se escolheu outro.
  const escolheu = useRef(false);
  const [aAbrirExportado, setAAbrirExportado] = useState(false);
  useEffect(() => {
    if (!projecto || escolheu.current) return;
    let vivo = true;
    setAAbrirExportado(true);
    lerVideoExportado(projecto.id)
      .then((b) => {
        if (b && vivo && !escolheu.current) setVideoUrl(URL.createObjectURL(b));
      })
      .catch(() => undefined) // já não está no sítio: escolhe-se à mão
      .finally(() => vivo && setAAbrirExportado(false));
    return () => {
      vivo = false;
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  function escolherVideo(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    escolheu.current = true;
    setErroVideo(null);
    setVideoPronto(false);
    setImagem(null);
    setAntes(null);
    setTempo(0);
    setEstado({ tipo: "parado" });
    setVideoUrl(URL.createObjectURL(f));
  }

  function escolherImagem(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => {
      setImagem({ imagem: img, largura: img.naturalWidth, altura: img.naturalHeight });
      setEstado({ tipo: "parado" });
    };
    img.onerror = () => setEstado({ tipo: "erro", mensagem: "Esta imagem não abre. Usa PNG ou JPEG." });
    img.src = url;
  }

  function irPara(t: number) {
    const v = videoRef.current;
    if (!v) return;
    setImagem(null);
    setTempo(t);
    v.currentTime = t;
  }

  function marcarAntes() {
    const f = fonteActual();
    if (f) setAntes(congelar(f));
  }

  async function usarComoCapa() {
    const capa = capaRef.current;
    if (!capa) return;
    setEstado({ tipo: "a_guardar" });
    try {
      const png = await new Promise<Blob>((ok, falha) =>
        capa.toBlob((b) => (b ? ok(b) : falha(new Error("o canvas não gerou o PNG"))), "image/png"),
      );
      const nome = peca ? slug(`${peca.tipo}-${peca.titulo}`) : slug(projecto?.titulo ?? "sem-peca");
      const guardada = await guardarCapa(png, {
        peca: nome,
        projecto: projecto?.caminho,
        tempoMs: imagem ? undefined : tempo * 1000,
        titulo: titulo.replace(/\*/g, "").trim() || undefined,
      });
      setEstado({ tipo: "guardada", capa: guardada });
    } catch (e) {
      setEstado({ tipo: "erro", mensagem: String(e instanceof Error ? e.message : e) });
    }
  }

  const fonte = fonteActual();
  const precisaEnquadrar = fonte ? Math.abs(fonte.largura / fonte.altura - LARGURA / ALTURA) > 0.01 : false;
  const podeGuardar = Boolean(fonte) && (modelo !== "antesDepois" || Boolean(antes)) && estado.tipo !== "a_guardar";

  return (
    <>
      <NoPalco>
      <div className="capa">

      <Cartao className="capa-fita" rotulo="Escolher o fotograma">
        <div className="capa-fita-topo">
          <h2>Escolher o fotograma</h2>
          <span className="mut pequeno">
            {videoUrl
              ? "arrasta pelo vídeo ou toca numa miniatura"
              : aAbrirExportado
                ? "a abrir o vídeo exportado…"
                : "escolhe o vídeo exportado da peça"}
          </span>
          <label className="botao botao-secundario capa-escolher">
            {videoUrl ? "Outro vídeo" : "Escolher o vídeo"}
            <input type="file" accept="video/*" onChange={escolherVideo} hidden />
          </label>
          <span className="mono capa-tempo">{videoUrl ? textoTempo(tempo) : "—"}</span>
        </div>

        {erroVideo && (
          <div className="aviso-erro" role="alert">
            {erroVideo}
          </div>
        )}

        <div className="capa-miniaturas">
          {(miniaturas.length ? miniaturas : Array.from({ length: N_MINIATURAS }, () => null)).map((m, i) => {
            const escolhida =
              m && !imagem && duracao > 0 && Math.abs(m.tempo - tempo) < duracao / N_MINIATURAS / 2;
            return m ? (
              <button
                key={i}
                type="button"
                className={`capa-miniatura ${escolhida ? "escolhida" : ""}`}
                style={{ backgroundImage: `url(${m.url})` }}
                onClick={() => irPara(m.tempo)}
                aria-label={`Fotograma aos ${textoTempo(m.tempo)}`}
              />
            ) : (
              <div key={i} className="capa-miniatura vazia" aria-hidden="true" />
            );
          })}
        </div>

        {videoUrl && !erroVideo && (
          <div className="capa-propostas" role="group" aria-label="Fotogramas propostos">
            <span className="pequeno forte">Propostas</span>
            {propostas?.map((p) => (
              <button
                key={p.tempo}
                type="button"
                className={`capa-proposta ${!imagem && Math.abs(p.tempo - tempo) < 0.02 ? "escolhida" : ""}`}
                onClick={() => irPara(p.tempo)}
                aria-label={`Proposta aos ${textoTempo(p.tempo)}`}
              >
                <img src={p.url} alt="" />
                <span className="mono">{textoTempo(p.tempo)}</span>
              </button>
            ))}
            <span className="mut pequeno">
              {propostas === null
                ? "A medir a nitidez, a luz e o movimento…"
                : propostas.length === 0
                  ? "Nenhum momento nítido e bem exposto: escolhe à mão."
                  : "Momentos nítidos, com boa luz e pouco movimento. Não sabem o que está na imagem: vê se servem."}
            </span>
          </div>
        )}

        <input
          type="range"
          className="capa-arrastar"
          min={0}
          max={duracao || 1}
          step={1 / 30}
          value={tempo}
          disabled={!videoPronto}
          onChange={(e) => irPara(Number(e.target.value))}
          aria-label="Posição no vídeo"
        />
        <div className="mut pequeno">
          Usa o vídeo já exportado (Rec.709): um bruto em S-Log3 aparece lavado.
        </div>

        <video
          ref={videoRef}
          src={videoUrl ?? undefined}
          className="capa-video-escondido"
          muted
          playsInline
          preload="auto"
          onLoadedData={(e) => {
            setDuracao(e.currentTarget.duration || 0);
            setVideoPronto(true);
            e.currentTarget.currentTime = 0;
          }}
          onSeeked={redesenhar}
          onError={() =>
            setErroVideo(
              "Este vídeo não abre aqui (formato não suportado — por exemplo HEVC sem a extensão do Windows). " +
                "Exporta em H.264 ou usa «Carregar outra imagem».",
            )
          }
        />
      </Cartao>

        <div className="capa-palco">
          <span className="capa-palco-rotulo">Capa 9:16 · 1080×1920</span>
          <div className="capa-quadro">
            <canvas ref={capaRef} width={LARGURA} height={ALTURA} className="capa-canvas" role="img" aria-label="Pré-visualização da capa" />
            <div className="capa-zona-grelha" aria-hidden="true" />
            {verGuia && <GuiaZonaSegura com4x5 />}
            {!fonte && <div className="capa-vazia">Escolhe o vídeo ou carrega uma imagem</div>}
          </div>
          <span className="capa-palco-nota">tracejado: o que aparece na grelha do perfil</span>
        </div>
      </div>
      </NoPalco>

        <Cartao titulo="Texto e marca" className="capa-texto">
          <input
            className="campo"
            aria-label="Título da capa"
            placeholder="Título da capa"
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
          />
          <div className="mut pequeno">Põe *entre asteriscos* a palavra a destacar.</div>
          <div className="mut pequeno forte">Modelo da marca</div>
          <div className="capa-modelos" role="radiogroup" aria-label="Modelo da marca">
            {MODELOS.map((m) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={modelo === m.id}
                className={`capa-modelo ${modelo === m.id ? "escolhido" : ""}`}
                onClick={() => setModelo(m.id)}
              >
                {m.nome}
              </button>
            ))}
          </div>
          {modelo === "antesDepois" && (
            <div className="bloco-chip">
              <span className="pequeno">
                Cima = «antes» (fotograma marcado); baixo = «depois» (o fotograma actual).
              </span>
              <Botao onClick={marcarAntes} disabled={!fonte}>
                {antes ? "Trocar o «antes» por este fotograma" : "Marcar este fotograma como «antes»"}
              </Botao>
            </div>
          )}
          {precisaEnquadrar && (
            <label className="capa-enquadrar pequeno">
              <span className="forte">Enquadrar</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={enquadrar}
                onChange={(e) => setEnquadrar(Number(e.target.value))}
              />
            </label>
          )}
          <Interruptor ligado={melhorar} onMudar={setMelhorar} titulo="Melhorar o fotograma" detalhe="nitidez e luz, só na capa" />
          <Interruptor ligado={semFundoTitulo} onMudar={setSemFundoTitulo} titulo="Tirar o fundo do título" />
          <Interruptor
            ligado={verGuia}
            onMudar={setVerGuia}
            titulo="Guia da zona segura"
            detalhe="onde a rede põe botões e texto; rosto e unha no terço do meio"
          />
          {rectTitulo && !dentro(rectTitulo, CENTRO_4_5) && (
            <div className="capa-aviso" role="status">
              O título sai do corte 4:5 do perfil e fica cortado na grelha. Encurta-o ou usa «Título ao centro».
            </div>
          )}
          <div className="mut pequeno forte">Cor do destaque</div>
          <div className="capa-cores" role="radiogroup" aria-label="Cor do destaque">
            {cores.slice(0, 8).map((c) => (
              <button
                key={c.hex}
                type="button"
                role="radio"
                aria-checked={corDestaque === c.hex}
                aria-label={`${c.nome} (${c.hex})`}
                title={`${c.nome} · ${c.hex}`}
                className={`capa-cor ${corDestaque === c.hex ? "escolhida" : ""}`}
                style={{ background: c.hex }}
                onClick={() => setCorDestaque(c.hex)}
              />
            ))}
          </div>
          <label className="capa-campo-rotulo">
            <span className="mut pequeno forte">Logo</span>
            <select
              className="campo"
              value={logoId ?? "__texto"}
              onChange={(e) => setLogoId(e.target.value)}
            >
              {logos.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nome}
                  {l.uso ? ` · ${l.uso}` : ""}
                </option>
              ))}
              <option value="__texto">Nome em texto ({logoTexto})</option>
              <option value="">Sem logo</option>
            </select>
          </label>
          {erroLogo && <div className="pequeno tom-aviso">{erroLogo}</div>}
          <div className="mut pequeno">
            {estadoMarca.tipo === "lida"
              ? `Marca ${estadoMarca.marca.nome}, do Hub (Marketing → Marcas).`
              : estadoMarca.tipo === "a_ler"
                ? "A ler a marca do Hub…"
                : estadoMarca.tipo === "sem_marca"
                  ? "A peça não tem marca: logo em texto e rosa Hit Nails."
                  : "Marca do Hub indisponível: logo em texto e rosa Hit Nails."}
          </div>

          <div className="capa-accoes">
            {estado.tipo === "guardada" && (
              <div className="capa-guardada" role="status">
                <span className="forte">Capa guardada{estado.capa.versao ? ` (v${estado.capa.versao})` : ""}</span>
                <span className="mut pequeno capa-caminho">{estado.capa.caminho}</span>
                {estado.capa.projecto_actualizado && <span className="pequeno">Ligada ao projecto da peça.</span>}
                {estado.capa.aviso && <span className="pequeno tom-aviso">{estado.capa.aviso}</span>}
                {estado.capa.pasta && (
                  <Botao variante="fantasma" onClick={() => abrirPasta(estado.capa.pasta)}>
                    Abrir a pasta
                  </Botao>
                )}
              </div>
            )}
            {estado.tipo === "erro" && (
              <div className="aviso-erro" role="alert">
                Não guardei a capa: {estado.mensagem}
              </div>
            )}
            <label className="botao botao-secundario capa-escolher centro">
              Carregar outra imagem
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={escolherImagem} hidden />
            </label>
            <div className="mut pequeno capa-destino">
              {projecto
                ? `Fica no projecto «${projecto.titulo}».`
                : "Sem projecto aberto: fica em Documentos › HN Estúdio."}
            </div>
            <div className="mut pequeno">No Instagram a capa não se muda depois de publicar: confirma-a antes.</div>
            <Botao variante="principal" grande disabled={!podeGuardar} onClick={usarComoCapa}>
              {estado.tipo === "a_guardar" ? "A guardar…" : "Usar como capa"}
            </Botao>
          </div>
        </Cartao>

        <Cartao titulo="Na grelha do perfil" className="capa-grelha">
          <div className="capa-grelha-mosaico">
            <canvas ref={grelhaRef} width={216} height={270} className="capa-grelha-esta" role="img" aria-label="A capa na grelha do perfil" />
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="capa-grelha-outra" aria-hidden="true" />
            ))}
          </div>
          <div className="mut pequeno">
            Corte 4:5 do perfil (1080×1350 ao centro): o título tem de se ler aqui. As outras publicações da conta
            aparecem quando o editor estiver ligado ao Hub.
          </div>
        </Cartao>
    </>
  );
}
