// Imagem · Separador Cor: os visuais prontos (Simples) e as ferramentas de cor (Profissional). Tudo por plano, por cima dos
// ajustes simples; o visor e o vídeo usam as mesmas tabelas (docs/motor-da-imagem.md).
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Botao } from "../base/componentes";
import type { VistaDaCor } from "../corte/corNoVisor";
import { clipsDeVideo } from "../corte/edicao";
import type { ImagemDoClip, Ponto, Rodas, UmaCor } from "../corte/projecto";
import type { NoMontar } from "../montar/contexto";
import { AcabamentoProfissional } from "./AcabamentoDoVideo";
import { assuntoDe, dadosDe, proporAssunto, sugestaoDe } from "./assunto";
import { mudaAlgumaCoisa, vazia } from "./doClip";
import { Graficos } from "./Graficos";
import { Cursor, Escolher, Seccao, useImagemDoClip, type DoClip, planoVisto } from "./pecas";
import { CANTOS_DA_CURVA, comVisual, CORES_PRONTAS, daRoda, naRoda, RODAS_NEUTRAS, valorDaCurva, VISUAIS, visualDe, type Zona } from "./visuais";

const VERNIZ = "Muda a cor de tudo, verniz incluído. Antes de entregar, compara com o frasco.";

const PELE = "Muda também o tom da pele. Vê se continua natural.";

function Visuais({ c, m }: { c: DoClip; m: NoMontar }) {
  const sugeridos = sugestaoDe(m.projecto)?.visuais ?? [];
  const clip = planoVisto(m);
  const p = clip && proporAssunto(m.projecto, clip);
  const comPele = p && dadosDe(assuntoDe(c.imagem, clip!, p)).trava === "pele";
  const escolhido = visualDe(c.imagem);
  return (
    <>
      <div className="im-visuais" role="group" aria-label="Visuais prontos">
        {VISUAIS.map((v) => (
          <button key={v.id} type="button" aria-pressed={escolhido === v.id} onClick={() => c.guardar(`Visual: ${v.nome}`, (i) => comVisual(i, v.id))}>
            <b>{v.nome}</b>
            <span>{v.frase}</span>
            {sugeridos.includes(v.id) && <em>Sugerido</em>}
          </button>
        ))}
      </div>
      {escolhido === null && <p className="mut pequeno">Este plano tem ajustes feitos à mão. Um visual troca-os.</p>}
      {escolhido !== "natural" && <p className="mut pequeno">{comPele ? PELE : VERNIZ}{comPele && p.verniz ? " Compara o verniz com o frasco." : ""}</p>}
    </>
  );
}

/** Em Simples: os visuais, por cima dos cinco cursores. */
export function VisuaisProntos(m: NoMontar) {
  const c = useImagemDoClip(m);
  if (!m.clip) return null;
  return (
    <section className="cartao im-cartao" aria-label="Visuais prontos">
      <h2>Visual</h2>
      <Visuais c={c} m={m} />
      {c.nota && <p className="corte-aviso" role="status">{c.nota}</p>}
    </section>
  );
}

const VISTAS: { id: VistaDaCor; nome: string }[] = [{ id: "depois", nome: "Depois" }, { id: "metade", nome: "Antes | depois" }, { id: "antes", nome: "Antes" }];

export function CorProfissional(m: NoMontar) {
  const c = useImagemDoClip(m);
  const { mudarVistaDaCor } = m;
  // Nos outros separadores vê-se sempre a cor que sai.
  useEffect(() => () => mudarVistaDaCor("depois"), [mudarVistaDaCor]);
  if (!m.clip) return <div className="montar-vazio"><p>Primeiro o corte: a cor ajusta-se plano a plano, e ainda não há nenhum.</p></div>;
  const clips = clipsDeVideo(m.projecto);
  const limpa = (i: ImagemDoClip): ImagemDoClip => ({ ...vazia(i.clip_id), camadas: i.camadas, seguir: i.seguir, luz: i.luz, movimento: i.movimento, velocidade: i.velocidade, separacao: i.separacao });
  return (
    <div className="im-coluna" key={m.clip.id}>
      <p className="mut pequeno">Plano {clips.findIndex((x) => x.id === m.clip!.id) + 1} de {clips.length}. Soma-se aos ajustes de Simples.</p>
      <Escolher rotulo="O que se vê" itens={VISTAS} valor={m.vistaDaCor} escolher={m.mudarVistaDaCor} />
      <Seccao nome="Gráficos" aberta><Graficos /></Seccao>
      <Seccao nome="Rodas de cor" aberta><AsRodas c={c} /></Seccao>
      <Seccao nome="Curvas"><AsCurvas c={c} /></Seccao>
      <Seccao nome="Mudar só uma cor"><SoUmaCor c={c} /></Seccao>
      <Seccao nome="Visuais prontos"><Visuais c={c} m={m} /></Seccao>
      <Seccao nome="Acabamento do vídeo todo"><AcabamentoProfissional {...m} /></Seccao>
      <Seccao nome="Acabamento deste plano">
        {ACABAMENTO.map(([chave, nome]) => (
          <Cursor
            key={chave}
            id={`im-${chave}`}
            nome={nome}
            valor={c.imagem[chave]}
            min={0}
            max={100}
            aoVer={(v) => c.ver((i) => ({ ...i, [chave]: v }))}
            aoLargar={(v) => c.guardar(nome, (i) => ({ ...i, [chave]: v }))}
          />
        ))}
        <p className="mut pequeno">O visor toca uma cópia leve: no vídeo final a nitidez nota-se um pouco mais. O grão faz o ficheiro maior e a exportação mais lenta.</p>
      </Seccao>
      <div className="corte-linha">
        <Botao disabled={clips.length < 2} onClick={() => c.emTodos("Cor profissional em todos os planos", (i) => ({ ...c.imagem, clip_id: i.clip_id, camadas: i.camadas, seguir: i.seguir, luz: i.luz, movimento: i.movimento, velocidade: i.velocidade, separacao: i.separacao }))}>Aplicar a todos</Botao>
        <Botao variante="fantasma" disabled={!mudaAlgumaCoisa({ ...c.imagem, camadas: [], luz: [], movimento: null })} onClick={() => c.guardar("Repor a cor profissional", limpa)}>Repor este plano</Botao>
      </div>
      {c.nota && <p className="corte-aviso" role="status">{c.nota}</p>}
    </div>
  );
}

const ACABAMENTO = [["nitidez", "Nitidez"], ["cantos", "Escurecer os cantos"], ["grao", "Grão de película"]] as const;

// ── Rodas ──

const ZONAS: [Zona, string][] = [["sombras", "Sombras"], ["meios", "Meios-tons"], ["luzes", "Luzes"]];

function AsRodas({ c }: { c: DoClip }) {
  const rodas = c.imagem.rodas ?? RODAS_NEUTRAS;
  return (
    <div className="im-rodas">
      {ZONAS.map(([zona, nome]) => (
        <Roda key={zona} nome={nome} valor={rodas[zona]}
          aoVer={(z) => c.ver((i) => ({ ...i, rodas: { ...(i.rodas ?? RODAS_NEUTRAS), [zona]: z } }))}
          aoLargar={(z) => c.guardar(`Roda: ${nome.toLowerCase()}`, (i) => ({ ...i, rodas: { ...(i.rodas ?? RODAS_NEUTRAS), [zona]: z } }))} />
      ))}
    </div>
  );
}

type DeUmaRoda = Rodas[Zona];

function Roda({ nome, valor, aoVer, aoLargar }: { nome: string; valor: DeUmaRoda; aoVer: (z: DeUmaRoda) => void; aoLargar: (z: DeUmaRoda) => void }) {
  const [aMexer, setAMexer] = useState<DeUmaRoda | null>(null);
  const z = aMexer ?? valor;
  const [x, y] = naRoda(z);
  const agarrar = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    let [px, py] = [((e.clientX - r.left) / r.width - 0.5) / 0.46, ((e.clientY - r.top) / r.height - 0.5) / 0.46];
    const longe = Math.max(1, Math.hypot(px, py));
    [px, py] = [px / longe, py / longe];
    const novo = daRoda(px, py, z[3]);
    setAMexer(novo);
    aoVer(novo);
  };
  const acabar = () => {
    if (aMexer) aoLargar(aMexer);
    setAMexer(null);
  };
  const tecla = (e: KeyboardEvent) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d) return;
    e.preventDefault(); // as setas não andam no visor
    e.stopPropagation();
    const [nx, ny] = [x + d[0] * 0.04, y + d[1] * 0.04];
    if (Math.hypot(nx, ny) <= 1) aoLargar(daRoda(nx, ny, z[3]));
  };
  const texto = Math.hypot(x, y) < 0.01 ? "sem cor" : `${Math.round(Math.hypot(x, y) * 100)}% para ${Math.round((Math.atan2(y, x) * 180) / Math.PI + 360) % 360}°`;
  return (
    <div>
      <div
        className="im-roda"
        role="slider"
        tabIndex={0}
        aria-label={`Cor: ${nome.toLowerCase()}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(Math.hypot(x, y) * 100)}
        aria-valuetext={texto}
        title="Arrasta para dar cor. Duplo clique tira-a."
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          agarrar(e);
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && agarrar(e)}
        onPointerUp={acabar}
        onPointerCancel={acabar}
        onDoubleClick={() => aoLargar([0, 0, 0, z[3]])}
        onKeyDown={tecla}
      >
        <i style={{ left: `${50 + x * 46}%`, top: `${50 + y * 46}%` }} />
      </div>
      <Cursor nome={nome} valor={Math.round(z[3] * 100)} min={-100} max={100}
        aoVer={(v) => aoVer([z[0], z[1], z[2], v / 100])} aoLargar={(v) => aoLargar([z[0], z[1], z[2], v / 100])} />
    </div>
  );
}

// ── Curvas ──

const CANAIS = [{ id: "0", nome: "Tudo" }, { id: "1", nome: "R" }, { id: "2", nome: "G" }, { id: "3", nome: "B" }] as const;
const TRACOS = ["var(--fg)", "#e5484d", "#2b9a66", "#3e63dd"];
const NOMES_DOS_PONTOS = ["Preto", "Sombras", "Meios-tons", "Luzes", "Branco"];

function AsCurvas({ c }: { c: DoClip }) {
  const [canal, setCanal] = useState<(typeof CANAIS)[number]["id"]>("0");
  const [aMexer, setAMexer] = useState<Ponto[] | null>(null);
  const k = Number(canal);
  const pontos = aMexer ?? (c.imagem.curvas[k].length > 1 ? c.imagem.curvas[k] : CANTOS_DA_CURVA);
  const agarrado = useRef(-1);
  const com = (p: Ponto[]) => (i: ImagemDoClip): ImagemDoClip => {
    const curvas = [...i.curvas] as ImagemDoClip["curvas"];
    curvas[k] = p.every(([x, y]) => x === y) ? [] : p;
    return { ...i, curvas };
  };
  const nome = `Curva: ${CANAIS[k].nome === "Tudo" ? "todos os canais" : CANAIS[k].nome}`;
  /** As pontas só sobem e descem; os outros ficam entre os vizinhos. */
  const mudar = (n: number, x: number, y: number): Ponto[] => {
    const arredonda = (v: number) => Math.round(v * 1000) / 1000;
    const entre = (v: number, a: number, b: number) => arredonda(Math.max(a, Math.min(b, v)));
    return pontos.map((p, i) => (i !== n ? p : [i === 0 || i === pontos.length - 1 ? p[0] : entre(x, pontos[i - 1][0] + 0.04, pontos[i + 1][0] - 0.04), entre(y, 0, 1)]));
  };
  const onde = (e: PointerEvent<SVGSVGElement>): Ponto => {
    const r = e.currentTarget.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height];
  };
  const mexer = (e: PointerEvent<SVGSVGElement>) => {
    const novos = mudar(agarrado.current, ...onde(e));
    setAMexer(novos);
    c.ver(com(novos));
  };
  const acabar = () => {
    if (aMexer) c.guardar(nome, com(aMexer));
    setAMexer(null);
  };
  return (
    <>
      <Escolher rotulo="Canal" itens={CANAIS} valor={canal} escolher={setCanal} />
      <svg
        className="im-curva"
        viewBox="0 0 200 200"
        role="group"
        aria-label={nome}
        onPointerDown={(e) => {
          const [x, y] = onde(e);
          const longe = (p: Ponto) => Math.hypot(p[0] - x, p[1] - y);
          agarrado.current = pontos.reduce((m, p, i) => (longe(p) < longe(pontos[m]) ? i : m), 0);
          e.currentTarget.setPointerCapture(e.pointerId);
          mexer(e);
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && mexer(e)}
        onPointerUp={acabar}
        onPointerCancel={acabar}
      >
        <g stroke="var(--border)">
          {[50, 100, 150].map((v) => <path key={v} d={`M${v} 0V200M0 ${v}H200`} />)}
          <path d="M0 200L200 0" strokeDasharray="4 4" />
        </g>
        <path
          d={`M${Array.from({ length: 101 }, (_, i) => `${i * 2} ${(200 - valorDaCurva(pontos, i / 100) * 200).toFixed(1)}`).join("L")}`}
          fill="none"
          stroke={TRACOS[k]}
          strokeWidth="2.5"
        />
        {pontos.map((p, i) => (
          <circle
            key={i}
            cx={p[0] * 200}
            cy={200 - p[1] * 200}
            r="7"
            fill="var(--card)"
            stroke={TRACOS[k]}
            strokeWidth="2.5"
            tabIndex={0}
            role="slider"
            aria-label={NOMES_DOS_PONTOS[i] ?? `Ponto ${i + 1}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(p[1] * 100)}
            onKeyDown={(e) => {
              const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
              if (!d) return;
              e.preventDefault();
              e.stopPropagation();
              c.guardar(nome, com(mudar(i, p[0] + d[0] * 0.02, p[1] + d[1] * 0.02)));
            }}
          />
        ))}
      </svg>
      <div className="corte-linha corte-entre">
        <span className="mut pequeno">Para cima clareia, para baixo escurece.</span>
        <Botao variante="fantasma" disabled={c.imagem.curvas[k].length === 0} onClick={() => c.guardar(nome, com(CANTOS_DA_CURVA))}>Repor</Botao>
      </div>
    </>
  );
}

// ── Mudar só uma cor ──

/** Pega numa cor do ecrã (Chromium e WebView2). */
type ContaGotas = new () => { open: () => Promise<{ sRGBHex: string }> };
const contaGotas = () => (window as unknown as { EyeDropper?: ContaGotas }).EyeDropper;

/** Que cor é esta, para «mudar só uma cor»; `null` se for cinzenta (não tem tom). */
function corDoHex(hex: string): Pick<UmaCor, "centro" | "largura" | "minimo"> | null {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const croma = max - Math.min(r, g, b);
  if (!(croma / max > 0.08)) return null;
  const tom = max === r ? (g - b) / croma : max === g ? 2 + (b - r) / croma : 4 + (r - g) / croma;
  return { centro: Math.round((tom * 60 + 360) % 360), largura: 16, minimo: Math.round((croma / max) * 50) / 100 };
}

const O_QUE_MUDA = [["tom", "Tom", -60, 60, "°"], ["forca", "Força", -100, 100, ""], ["luz", "Luz", -100, 100, ""]] as const;

function SoUmaCor({ c }: { c: DoClip }) {
  const [aVer, setAVer] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const u: UmaCor = c.imagem.uma_cor ?? { ...CORES_PRONTAS[0], tom: 0, forca: 0, luz: 0 };
  // A cor escolhida guarda-se já, mesmo sem mudar nada: fica à espera dos cursores.
  const [escolhida, setEscolhida] = useState<Pick<UmaCor, "centro" | "largura" | "minimo"> | null>(null);
  const qual = c.imagem.uma_cor && (u.tom || u.forca || u.luz) ? u : { ...u, ...(escolhida ?? {}) };
  const limpa = ({ centro, largura, minimo, tom, forca, luz }: UmaCor): UmaCor => ({ centro, largura, minimo, tom, forca, luz });
  const com = (x: Partial<UmaCor>) => (i: ImagemDoClip): ImagemDoClip => ({ ...i, uma_cor: limpa({ ...qual, ...x }) });
  const mostrar = (sim: boolean, x: Partial<UmaCor> = {}) => {
    c.isolar.current = sim;
    setAVer(sim);
    if (sim) c.ver(com(x));
    else c.parar();
  };
  const escolher = (x: Pick<UmaCor, "centro" | "largura" | "minimo">) => {
    const so = { centro: x.centro, largura: x.largura, minimo: x.minimo };
    setAviso(null);
    setEscolhida(so);
    if (qual.tom || qual.forca || qual.luz) c.guardar("Mudar só uma cor", com(so));
    if (aVer) mostrar(true, so);
  };
  const apanhar = () => {
    const Gotas = contaGotas();
    if (!Gotas) return;
    new Gotas().open().then(
      ({ sRGBHex }) => {
        const x = corDoHex(sRGBHex);
        if (x) escolher(x);
        else setAviso("Essa parte quase não tem cor. Escolhe um sítio com a cor bem visível.");
      },
      () => undefined, // desistiu
    );
  };
  const id = CORES_PRONTAS.find((x) => x.centro === qual.centro && x.largura === qual.largura && x.minimo === qual.minimo)?.id ?? null;
  const vermelhos = Math.abs(((qual.centro + 180) % 360) - 180) < 45 && id !== "pele";
  return (
    <>
      <Escolher rotulo="Cor a mudar" itens={CORES_PRONTAS} valor={id} escolher={(x) => escolher(CORES_PRONTAS.find((y) => y.id === x)!)} />
      <div className="corte-linha">
        {contaGotas() && <Botao onClick={apanhar}>Apanhar do vídeo</Botao>}
        <Botao aria-pressed={aVer} onClick={() => mostrar(!aVer)}>{aVer ? "Ver tudo" : "Ver o que apanha"}</Botao>
      </div>
      {aviso && <p className="corte-aviso" role="status">{aviso}</p>}
      <Cursor nome="Alcance" valor={qual.largura} min={5} max={90} unidade="°" neutro={16}
        aoVer={(v) => c.ver(com({ largura: v }))} aoLargar={(v) => escolher({ ...qual, largura: v })} />
      {O_QUE_MUDA.map(([chave, nome, min, max, unidade]) => (
        <Cursor key={chave} id={`im-cor-${chave}`} nome={nome} valor={qual[chave]} min={min} max={max} unidade={unidade}
          aoVer={(v) => c.ver(com({ [chave]: v }))}
          aoLargar={(v) => {
            mostrar(false);
            c.guardar(`Só uma cor: ${nome.toLowerCase()}`, com({ [chave]: v }));
          }} />
      ))}
      {vermelhos && (qual.tom !== 0 || qual.forca !== 0 || qual.luz !== 0) && (
        <p className="corte-aviso">Esta cor pode apanhar o verniz. Confirma com o frasco antes de entregar.</p>
      )}
    </>
  );
}
