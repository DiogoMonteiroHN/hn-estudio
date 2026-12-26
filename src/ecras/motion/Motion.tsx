// F4 · Separador Texto, em Simples: título de abertura, nome em baixo e fecho com logo, com a letra e as cores da marca.
// Cada elemento desenha-se num PNG (desenho.ts) que o visor mostra e a exportação sobrepõe.
import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Botao, Interruptor } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { avisosDaZonaSegura, escalar, type Rect } from "../base/zonaSegura";
import { carregarLogo, coresDeDestaque, logosDesenhaveis, logosSemFundo, useMarcaDaPeca, type EstadoDaMarca, type MarcaDoHub } from "../capa/marca";
import { alterarProjecto, type ElementoMotion, type PecaDoMotion, type Projecto } from "../corte/projecto";
import type { NoMontar } from "../montar/contexto";
import { cursorDoVisor, moverCursorDoVisor } from "../corte/visorEventos";
import { ePublicidade } from "../imagem/acabamento";
import { desenharElemento, type Elemento } from "./desenho";
import { serveNoCartao } from "./fecho";
import { logoEmBranco } from "./marcaPequena";
import { alturaDasLegendas, legendasDoVideo, ocupadoEmBaixo, ondeEstaOProduto, tapadoPeloTitulo } from "./sitio";
import { MINIMO_MS, TRANSICAO_MS } from "./tempos";
import "./motion.css";

type DeSempre = "abertura" | "nome" | "fecho";
const NOMES: Record<DeSempre, { titulo: string; detalhe: string; texto: string; texto2: string | null; falta: string }> = {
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

export interface DaMarca {
  estado: EstadoDaMarca;
  cor: string;
}

/** Com a luz de publicidade, a frase e o cartão do fim têm o desenho de um anúncio. */
const deAnuncio = (qual: Elemento, p: Projecto) => (qual === "frase" || qual === "fecho") && ePublicidade(p);

/** O que decide o desenho: primeiro o que é do projecto, depois o que vem da marca. */
function chaves(qual: Elemento, e: ElementoMotion, p: Projecto, m: DaMarca) {
  const l = p.legendas.estilo;
  const marca = m.estado.tipo === "lida" ? m.estado.marca : null;
  if (qual === "marca") {
    const doProjecto = JSON.stringify([1, e.logo_id, p.destino.largura, p.destino.altura, legendasDoVideo(p)]);
    return { doProjecto, tudo: `${doProjecto}§${JSON.stringify(marca && [marca.nome, ...logosAProvar(marca, e.logo_id).map((x) => x.id)])}` };
  }
  const embaixo = ocupadoEmBaixo(p);
  const doProjecto = JSON.stringify([
    1, e.texto.trim(), e.texto_2.trim(), e.cor, qual === "fecho" ? e.logo_id : null, p.destino.largura, p.destino.altura,
    qual === "nome" || qual === "frase" ? [l.margem_fundo_pct, l.tamanho_px] : null,
    ...(qual === "frase" ? [ondeEstaOProduto(p, e as PecaDoMotion), ...(embaixo === alturaDasLegendas(p) ? [] : [embaixo])] : []),
    // Só quando há de que o título se desviar: os que já estavam desenhados ficam como estavam.
    ...(qual === "abertura" && tapadoPeloTitulo(p) ? [tapadoPeloTitulo(p)] : []),
    // O número muda quando o desenho muda: as frases já postas desenham-se outra vez.
    ...(deAnuncio(qual, p) ? [qual === "frase" ? "anuncio 2" : "anuncio"] : []),
  ]);
  const logo = marca && qual === "fecho" ? (e.logo_id ?? logosDesenhaveis(marca)[0]?.id ?? marca.nome) : null;
  return { doProjecto, tudo: `${doProjecto}§${JSON.stringify([e.cor ? null : m.cor, logo])}` };
}

/** Para a marca pequena: o que ele escolheu ou, por ordem, os que podem não ter fundo. Cada um que se prova é uma ida ao Hub. */
function logosAProvar(marca: MarcaDoHub, id: string | null) {
  const lista = logosSemFundo(marca);
  const escolhido = lista.filter((x) => x.id === id);
  return escolhido.length ? escolhido : lista.slice(0, 6);
}

/** O primeiro sem fundo, em branco; `null` se nenhum serve. */
async function logoPequeno(marca: MarcaDoHub, id: string | null) {
  const lista = logosAProvar(marca, id);
  let falhou: unknown = null;
  for (const l of lista) {
    try {
      const img = await carregarLogo(l);
      const logo = logoEmBranco({ imagem: img, largura: img.naturalWidth, altura: img.naturalHeight });
      if (logo) return logo;
    } catch (e) {
      falhou = e;
    }
  }
  if (falhou) throw falhou; // não se leu: o nome em letra não é o que se pediu
  if (id && lista[0]?.id === id) throw new Error("este logótipo tem fundo e, em branco, ficava uma mancha. Escolhe outro");
  return null;
}

/** Para o cartão escuro: o escolhido ou, por ordem, o primeiro que fique bem todo em branco. Os que têm um fundo liso perdem-no. */
async function logoBranco(marca: MarcaDoHub, id: string | null) {
  const todos = [...logosSemFundo(marca), ...logosDesenhaveis(marca)];
  const lista = [...new Set([...todos.filter((x) => x.id === id), ...todos])].slice(0, 8);
  let falhou: unknown = null;
  for (const l of lista) {
    try {
      const img = await carregarLogo(l);
      const logo = logoEmBranco({ imagem: img, largura: img.naturalWidth, altura: img.naturalHeight }, true);
      if (logo) return logo;
    } catch (e) {
      falhou = e;
    }
  }
  if (falhou) throw falhou; // não se leu: o nome em letra não é o que se pediu
  return null;
}

/** O primeiro logótipo que se vê bem no cartão branco do fim; `null` = nenhum. */
export async function logoDoFecho(marca: MarcaDoHub): Promise<string | null> {
  const lista = [...logosSemFundo(marca), ...logosDesenhaveis(marca).filter((l) => l.formato.toUpperCase().startsWith("JP"))].slice(0, 8);
  for (const l of lista) {
    const img = await carregarLogo(l).catch(() => null);
    if (!img) continue;
    const e = 240 / Math.max(img.naturalWidth, img.naturalHeight, 1);
    const c = document.createElement("canvas");
    [c.width, c.height] = [Math.max(1, Math.round(img.naturalWidth * e)), Math.max(1, Math.round(img.naturalHeight * e))];
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    if (serveNoCartao(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height)) return l.id;
  }
  return null;
}

const temTexto = (qual: Elemento, e: ElementoMotion) => qual === "fecho" || qual === "marca" || e.texto.trim() !== "";

export function porDesenhar(qual: Elemento, e: ElementoMotion, p: Projecto, m: DaMarca): string | null {
  if (!e.ligado || !temTexto(qual, e) || m.estado.tipo === "a_ler") return null;
  // Sem se saber de quem é o vídeo não se põe a marca pequena de outra, nem se troca a que já lá está pelo nome em letra.
  if (qual === "marca" && (m.estado.tipo === "indisponivel" || (m.estado.tipo === "sem_marca" && e.desenho && !e.desenho.endsWith("§null")))) return null;
  const k = chaves(qual, e, p, m);
  // Sem o Hub não se refaz só por faltar a marca: perdia-se o logo que já lá está.
  const serve = m.estado.tipo === "indisponivel" ? e.desenho?.startsWith(`${k.doProjecto}§`) : e.desenho === k.tudo;
  return serve && e.imagem ? null : k.tudo;
}

export async function desenharEGuardar(qual: Elemento, e: ElementoMotion, p: Projecto, m: DaMarca, caminho: string, lingua = "pt") {
  await Promise.all(["800", "700", "600", "500"].map((peso) => document.fonts.load(`${peso} 60px Montserrat`))).catch(() => undefined);
  const marca = m.estado.tipo === "lida" ? m.estado.marca : null;
  let logo: Parameters<typeof desenharElemento>[2]["logo"] = (marca?.nome ?? "HIT NAILS").toLocaleUpperCase("pt-PT");
  if (marca && qual === "marca") logo = (await logoPequeno(marca, e.logo_id)) ?? logo;
  const anuncio = deAnuncio(qual, p);
  if (marca && qual === "fecho" && anuncio) logo = (await logoBranco(marca, e.logo_id)) ?? logo;
  else if (marca && qual === "fecho") {
    const lista = logosDesenhaveis(marca);
    // Sem um escolhido, o que se vê bem em branco: o primeiro da lista pode ser ele próprio branco.
    const id = e.logo_id ?? (await logoDoFecho(marca));
    const l = lista.find((x) => x.id === id) ?? lista[0];
    if (l) {
      const img = await carregarLogo(l);
      logo = { imagem: img, largura: img.naturalWidth, altura: img.naturalHeight };
    }
  }
  const { largura, altura } = p.destino;
  const canvas = document.createElement("canvas");
  const rect = desenharElemento(canvas, qual, {
    largura, altura, texto: e.texto, texto2: e.texto_2, cor: e.cor ?? m.cor, logo, lingua, anuncio,
    ocupado: qual === "frase" ? ondeEstaOProduto(p, e as PecaDoMotion) : qual === "abertura" ? tapadoPeloTitulo(p) : null,
    legendas: qual === "marca" ? legendasDoVideo(p) : qual === "frase" ? ocupadoEmBaixo(p) : alturaDasLegendas(p),
  });
  const png = await new Promise<Blob>((ok, falha) =>
    canvas.toBlob((b) => (b ? ok(b) : falha(new Error("o canvas não gerou o PNG"))), "image/png"),
  );
  const imagem = await invoke<string>("motion_guardar", new Uint8Array(await png.arrayBuffer()), {
    headers: { "x-projecto": encodeURIComponent(caminho), "x-elemento": qual },
  });
  return { imagem, rect };
}

/** A marca com que se desenha (também usada pelas versões noutra língua, em ecras/ritmo). */
export function useDaMarca(projecto: Projecto): DaMarca {
  const { peca } = useNavegacao();
  const estado = useMarcaDaPeca(peca?.marca ?? projecto.peca.marca);
  return useMemo(() => ({ estado, cor: coresDeDestaque(estado.tipo === "lida" ? estado.marca : null)[0].hex }), [estado]);
}

/** Desenha um elemento e guarda-o. Se entretanto lhe mudaram o texto, a cor ou o logo, este desenho não se aproveita. */
export async function guardarElemento(qual: DeSempre, e: ElementoMotion, chave: string, p: Projecto, m: DaMarca, caminho: string): Promise<Rect | null> {
  const { imagem, rect } = await desenharEGuardar(qual, e, p, m, caminho);
  // Pelo ficheiro: se entretanto se saiu do ecrã, fica gravado à mesma.
  await alterarProjecto(caminho, p.id, (q) => {
    const y = q.motion[qual];
    const igual = y.texto === e.texto && y.texto_2 === e.texto_2 && y.cor === e.cor && y.logo_id === e.logo_id;
    return igual ? { ...q, motion: { ...q.motion, [qual]: { ...y, imagem, desenho: chave } } } : q;
  });
  return rect;
}

/** O que não se conseguiu desenhar: não se repete sem que alguma coisa mude. */
const falhados = new Set<string>();

/** Sem o separador Texto à mão: volta a desenhar o que ficou velho (outro destino, outra cor da marca, um pedido ou um «Desfazer»). Não mostra nada. */
export function DesenharElementos({ projecto, caminho }: NoMontar) {
  const m = useDaMarca(projecto);
  const falta = (["abertura", "nome", "fecho"] as const)
    .map((qual) => ({ qual, chave: porDesenhar(qual, projecto.motion[qual], projecto, m) }))
    .find((x) => x.chave && !falhados.has(`${projecto.id} ${x.qual} ${x.chave}`));
  const agora = useRef({ projecto, falta, m });
  agora.current = { projecto, falta, m };
  const qual = falta?.qual;
  const chave = falta?.chave;
  useEffect(() => {
    if (!chave) return;
    const espera = setTimeout(() => {
      const x = agora.current;
      if (!x.falta?.chave) return;
      const { qual, chave } = x.falta;
      guardarElemento(qual, x.projecto.motion[qual], chave, x.projecto, x.m, caminho)
        // Fica por fazer, e o Entregar diz qual.
        .catch((e) => { falhados.add(`${x.projecto.id} ${qual} ${chave}`); console.warn(e); });
    }, 350);
    return () => clearTimeout(espera);
  }, [qual, chave, caminho]);
  return null;
}

export function MotionNoTexto({ projecto, caminho, alterar, edicao }: NoMontar) {
  const m = useDaMarca(projecto);
  const estadoMarca = m.estado;
  const mudar = (qual: DeSempre, parte: Partial<ElementoMotion>) => {
    const f = (p: Projecto) => ({ ...p, motion: { ...p.motion, [qual]: { ...p.motion[qual], ...parte } } });
    // Com o cartão do fim muda o sítio onde a música acaba: por aqui, ela acerta-se.
    if (qual === "fecho" && ("ligado" in parte || "duracao_ms" in parte)) void edicao.editar("Cartão do fim", f).catch(() => undefined);
    else alterar(f);
  };
  return (
    <>
      {estadoMarca.tipo === "indisponivel" && (
        <p className="corte-aviso">A marca não se leu do Hub: um elemento novo sai com o rosa Hit Nails e o nome em texto, sem logo.</p>
      )}
      {(["abertura", "nome", "fecho"] as const).map((q) => (
        <CartaoDoElemento key={q} qual={q} projecto={projecto} caminho={caminho} m={m} mudar={(x) => mudar(q, x)} />
      ))}
    </>
  );
}

function CartaoDoElemento({ qual, projecto, caminho, m, mudar }: {
  qual: DeSempre; projecto: Projecto; caminho: string; m: DaMarca; mudar: (x: Partial<ElementoMotion>) => void;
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
      guardarElemento(qual, x.e, falta, x.projecto, x.m, caminho)
        .then((r) => {
          setRect(r);
          setErro(null);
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
