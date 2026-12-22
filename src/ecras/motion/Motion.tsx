// F4 · Ecrã Motion, versão simples: título de abertura, nome em baixo e fecho com logo, com a letra e as cores da marca.
// Cada elemento desenha-se num PNG (desenho.ts) que o visor mostra e a exportação sobrepõe.
import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Botao, Cabecalho, Cartao, Interruptor } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { avisosDaZonaSegura, escalar, type Rect } from "../base/zonaSegura";
import { carregarLogo, coresDeDestaque, logosDesenhaveis, useMarcaDaPeca, type EstadoDaMarca } from "../capa/marca";
import { caminhoDoProjecto } from "../capa/projectoDaCapa";
import {
  alterarProjecto,
  esperarGravacao,
  projectoAbrir,
  useProjecto,
  type ElementoMotion,
  type Projecto,
} from "../corte/projecto";
import { Visor } from "../corte/Visor";
import { cursorDoVisor, moverCursorDoVisor } from "../corte/visorEventos";
import { desenharElemento, type Elemento } from "./desenho";
import { MINIMO_MS, TRANSICAO_MS } from "./tempos";
import "../corte/corte.css";
import "./motion.css";

export default function Motion() {
  const nav = useNavegacao();
  const [caminho, setCaminho] = useState<string | null>(null);
  const [inicial, setInicial] = useState<Projecto | null>(null);
  const [aLer, setALer] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const { projecto, alterar, estado } = useProjecto(caminho, inicial);

  useEffect(() => {
    let vivo = true;
    const c = caminhoDoProjecto(nav.peca);
    setErro(null);
    setALer(Boolean(c));
    setCaminho(null);
    setInicial(null);
    if (!c) return;
    esperarGravacao(c)
      .then(() => projectoAbrir(c))
      .then((p) => {
        if (!vivo) return;
        setCaminho(c);
        setInicial(p);
      })
      .catch((e) => vivo && setErro(`O projecto não abriu: ${String(e)}`))
      .finally(() => vivo && setALer(false));
    return () => {
      vivo = false;
    };
  }, [nav.peca]);

  return (
    <div className="ecra motion">
      <Cabecalho
        sobre={nav.peca ? `${nav.peca.tipo} · ${nav.peca.titulo}` : projecto?.peca.titulo}
        titulo="Motion"
        estadoHub={nav.ligacaoHub}
      >
        {projecto && estado.tipo === "erro" && <span className="corte-erro">Não gravou: {estado.mensagem}</span>}
        <Botao onClick={() => nav.ir("corte")}>Voltar ao Corte</Botao>
        {projecto && <Botao onClick={() => nav.ir("entregar")}>Ir para o Entregar</Botao>}
      </Cabecalho>
      {projecto && caminho ? (
        <Editar projecto={projecto} caminho={caminho} alterar={alterar} marcaDaPeca={nav.peca?.marca ?? projecto.peca.marca} />
      ) : (
        <Cartao>
          {erro ? (
            <p className="corte-erro" role="alert">{erro}</p>
          ) : (
            <p className="mut" role="status">
              {aLer ? "A abrir o projecto…" : "Título de abertura, nome em baixo e fecho com logo. Primeiro começa a peça no Corte."}
            </p>
          )}
          {!aLer && <div><Botao variante="principal" onClick={() => nav.ir("corte")}>Ir para o Corte</Botao></div>}
        </Cartao>
      )}
    </div>
  );
}

const NOMES: Record<Elemento, { titulo: string; detalhe: string; texto: string; texto2: string | null; falta: string }> = {
  abertura: {
    titulo: "Título de abertura", detalhe: "Por cima do vídeo, no início",
    texto: "Título (*entre asteriscos* leva a cor)", texto2: null, falta: "Escreve o título.",
  },
  nome: {
    titulo: "Nome em baixo", detalhe: "Quem fala, por cima das legendas",
    texto: "Nome", texto2: "Função", falta: "Escreve o nome.",
  },
  fecho: {
    titulo: "Fecho com logo", detalhe: "Acrescenta tempo no fim, depois da última fala",
    texto: "Texto", texto2: "Chamada", falta: "",
  },
};

interface DaMarca {
  estado: EstadoDaMarca;
  cor: string;
}

/** O que decide o desenho: primeiro o que é do projecto, depois o que vem da marca. */
function chaves(qual: Elemento, e: ElementoMotion, p: Projecto, m: DaMarca) {
  const l = p.legendas.estilo;
  const doProjecto = JSON.stringify([
    1, e.texto.trim(), e.texto_2.trim(), e.cor, qual === "fecho" ? e.logo_id : null, p.destino.largura, p.destino.altura,
    qual === "nome" ? [l.margem_fundo_pct, l.tamanho_px] : null,
  ]);
  const marca = m.estado.tipo === "lida" ? m.estado.marca : null;
  const logo = marca && qual === "fecho" ? (e.logo_id ?? logosDesenhaveis(marca)[0]?.id ?? marca.nome) : null;
  return { doProjecto, tudo: `${doProjecto}§${JSON.stringify([e.cor ? null : m.cor, logo])}` };
}

const temTexto = (qual: Elemento, e: ElementoMotion) => qual === "fecho" || e.texto.trim() !== "";

function porDesenhar(qual: Elemento, e: ElementoMotion, p: Projecto, m: DaMarca): string | null {
  if (!e.ligado || !temTexto(qual, e) || m.estado.tipo === "a_ler") return null;
  const k = chaves(qual, e, p, m);
  // Sem o Hub não se refaz só por faltar a marca: perdia-se o logo que já lá está.
  const serve = m.estado.tipo === "indisponivel" ? e.desenho?.startsWith(`${k.doProjecto}§`) : e.desenho === k.tudo;
  return serve && e.imagem ? null : k.tudo;
}

async function desenharEGuardar(qual: Elemento, e: ElementoMotion, p: Projecto, m: DaMarca, caminho: string) {
  await Promise.all(["800", "700", "600"].map((peso) => document.fonts.load(`${peso} 60px Montserrat`))).catch(() => undefined);
  const marca = m.estado.tipo === "lida" ? m.estado.marca : null;
  let logo: Parameters<typeof desenharElemento>[2]["logo"] = (marca?.nome ?? "HIT NAILS").toLocaleUpperCase("pt-PT");
  if (marca && qual === "fecho") {
    const lista = logosDesenhaveis(marca);
    const l = lista.find((x) => x.id === e.logo_id) ?? lista[0];
    if (l) {
      const img = await carregarLogo(l);
      logo = { imagem: img, largura: img.naturalWidth, altura: img.naturalHeight };
    }
  }
  const { largura, altura } = p.destino;
  const canvas = document.createElement("canvas");
  const s = p.legendas.estilo;
  const rect = desenharElemento(canvas, qual, {
    largura, altura, texto: e.texto, texto2: e.texto_2, cor: e.cor ?? m.cor, logo,
    legendas: (altura * s.margem_fundo_pct) / 100 + 2 * s.tamanho_px * 1.25, // duas linhas de legenda
  });
  const png = await new Promise<Blob>((ok, falha) =>
    canvas.toBlob((b) => (b ? ok(b) : falha(new Error("o canvas não gerou o PNG"))), "image/png"),
  );
  const imagem = await invoke<string>("motion_guardar", new Uint8Array(await png.arrayBuffer()), {
    headers: { "x-projecto": encodeURIComponent(caminho), "x-elemento": qual },
  });
  return { imagem, rect };
}

function Editar({ projecto, caminho, alterar, marcaDaPeca }: {
  projecto: Projecto; caminho: string; alterar: (f: (p: Projecto) => Projecto) => void; marcaDaPeca: string | null;
}) {
  const estadoMarca = useMarcaDaPeca(marcaDaPeca);
  const m = useMemo<DaMarca>(
    () => ({ estado: estadoMarca, cor: coresDeDestaque(estadoMarca.tipo === "lida" ? estadoMarca.marca : null)[0].hex }),
    [estadoMarca],
  );
  const mudar = (qual: Elemento, parte: Partial<ElementoMotion>) =>
    alterar((p) => ({ ...p, motion: { ...p.motion, [qual]: { ...p.motion[qual], ...parte } } }));
  return (
    <>
      {estadoMarca.tipo === "indisponivel" && (
        <p className="corte-aviso">A marca não se leu do Hub: um elemento novo sai com o rosa Hit Nails e o nome em texto, sem logo.</p>
      )}
      <div className="motion-grelha">
        <div className="motion-elementos">
          {(["abertura", "nome", "fecho"] as const).map((q) => (
            <CartaoDoElemento key={q} qual={q} projecto={projecto} caminho={caminho} m={m} mudar={(x) => mudar(q, x)} />
          ))}
        </div>
        <div className="motion-visor corte">
          <Visor projecto={projecto} alterar={alterar} pecaId={projecto.peca.id_hub} />
          {projecto.brutos.length === 0 && <Cartao><p className="mut">Importa os brutos no Corte para veres isto por cima do vídeo.</p></Cartao>}
        </div>
      </div>
    </>
  );
}

function CartaoDoElemento({ qual, projecto, caminho, m, mudar }: {
  qual: Elemento; projecto: Projecto; caminho: string; m: DaMarca; mudar: (x: Partial<ElementoMotion>) => void;
}) {
  const e = projecto.motion[qual];
  const n = NOMES[qual];
  const [erro, setErro] = useState<string | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const falta = porDesenhar(qual, e, projecto, m);
  const agora = useRef({ e, projecto, m });
  agora.current = { e, projecto, m };

  // Desenha pouco depois da última mudança. Se o texto mudar entretanto, este desenho não se aproveita.
  useEffect(() => {
    if (!falta) return;
    const espera = setTimeout(() => {
      const x = agora.current;
      desenharEGuardar(qual, x.e, x.projecto, x.m, caminho)
        .then(({ imagem, rect: r }) => {
          setRect(r);
          setErro(null);
          const { texto, texto_2, cor, logo_id } = x.e;
          // Pelo ficheiro: se entretanto se saiu do ecrã, fica gravado à mesma.
          return alterarProjecto(caminho, x.projecto.id, (p) => {
            const y = p.motion[qual];
            const igual = y.texto === texto && y.texto_2 === texto_2 && y.cor === cor && y.logo_id === logo_id;
            return igual ? { ...p, motion: { ...p.motion, [qual]: { ...y, imagem, desenho: falta } } } : p;
          });
        })
        .catch((err) => setErro(`Não ficou pronto: ${err instanceof Error ? err.message : String(err)}`));
    }, 350);
    return () => clearTimeout(espera);
  }, [falta, qual, caminho]);

  // Uma mudança no texto, na cor ou no logo deixa o desenho por fazer: até lá, o Entregar não deixa exportar.
  const mudarDesenho = (x: Partial<ElementoMotion>) => mudar({ ...x, desenho: null });

  const { largura, altura } = projecto.destino;
  const avisos =
    e.ligado && rect && altura > largura * 1.5
      ? avisosDaZonaSegura([{ oQue: n.titulo.toLowerCase(), rect: escalar(rect, largura, altura) }])
      : [];
  const cores = coresDeDestaque(m.estado.tipo === "lida" ? m.estado.marca : null);
  const logos = m.estado.tipo === "lida" ? logosDesenhaveis(m.estado.marca) : [];
  const ver = () => {
    const c = cursorDoVisor();
    moverCursorDoVisor((qual === "fecho" ? (c?.total_ms ?? 0) : e.inicio_ms) + TRANSICAO_MS);
  };

  return (
    <section className="cartao motion-elemento" aria-label={n.titulo}>
      <Interruptor ligado={e.ligado} onMudar={(ligado) => mudar({ ligado })} titulo={n.titulo} detalhe={n.detalhe} />
      {e.ligado && (
        <>
          <label className="corte-campo">
            <span>{n.texto}</span>
            <input className="motion-campo" value={e.texto} maxLength={90} onChange={(x) => mudarDesenho({ texto: x.target.value })} />
          </label>
          {n.texto2 && (
            <label className="corte-campo">
              <span>{n.texto2}</span>
              <input className="motion-campo" value={e.texto_2} maxLength={60} onChange={(x) => mudarDesenho({ texto_2: x.target.value })} />
            </label>
          )}
          <div className="corte-linha motion-tempos">
            {qual !== "fecho" && (
              <Segundos rotulo="Começa" valor={e.inicio_ms} minimo={0} maximo={3_600_000} mudar={(inicio_ms) => mudar({ inicio_ms })} />
            )}
            <Segundos rotulo="Dura" valor={e.duracao_ms} minimo={MINIMO_MS} maximo={qual === "fecho" ? 6000 : 15_000} mudar={(duracao_ms) => mudar({ duracao_ms })} />
            {qual !== "fecho" && (
              <Botao onClick={() => { const c = cursorDoVisor(); if (c) mudar({ inicio_ms: Math.round(c.t_ms) }); }} title="Começa onde está o cursor do visor">
                Começar aqui
              </Botao>
            )}
            <Botao onClick={ver} disabled={!e.imagem}>Ver</Botao>
          </div>
          {cores.length > 1 && (
            <div className="motion-cores" role="group" aria-label={`Cor · ${n.titulo}`}>
              {cores.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  className="motion-cor"
                  style={{ background: c.hex }}
                  aria-label={c.nome}
                  title={c.nome}
                  aria-pressed={(e.cor ?? m.cor) === c.hex}
                  onClick={() => mudarDesenho({ cor: c.hex })}
                />
              ))}
            </div>
          )}
          {qual === "fecho" && logos.length > 1 && (
            <label className="corte-campo">
              <span>Logo</span>
              <select className="motion-campo" value={e.logo_id ?? logos[0].id} onChange={(x) => mudarDesenho({ logo_id: x.target.value })}>
                {logos.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
              </select>
            </label>
          )}
          {!temTexto(qual, e) && <p className="corte-aviso">{n.falta}</p>}
          {avisos.map((a) => <p key={a} className="corte-aviso">{a}</p>)}
          {erro && <p className="corte-erro" role="alert">{erro}</p>}
        </>
      )}
    </section>
  );
}

/** Segundos com uma casa decimal; só aplica valores que façam sentido, ao sair do campo ou com Enter. */
function Segundos({ rotulo, valor, minimo, maximo, mudar }: {
  rotulo: string; valor: number; minimo: number; maximo: number; mudar: (ms: number) => void;
}) {
  const texto = (ms: number) => String(Math.round(ms / 100) / 10).replace(".", ",");
  const [escrito, setEscrito] = useState(texto(valor));
  useEffect(() => setEscrito(texto(valor)), [valor]);
  const aplicar = () => {
    const s = Number(escrito.replace(",", "."));
    const ms = Number.isFinite(s) && escrito.trim() !== "" ? Math.min(maximo, Math.max(minimo, Math.round(s * 1000))) : valor;
    setEscrito(texto(ms));
    if (ms !== valor && texto(ms) !== texto(valor)) mudar(ms);
  };
  return (
    <label className="corte-campo">
      <span>{rotulo} (s)</span>
      <input
        className="motion-campo motion-segundos"
        inputMode="decimal"
        value={escrito}
        onChange={(e) => setEscrito(e.target.value)}
        onBlur={aplicar}
        onKeyDown={(e) => e.key === "Enter" && aplicar()}
      />
    </label>
  );
}
