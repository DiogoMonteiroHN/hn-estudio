// Imagem · Peças entre partes, no Montar: capítulos, passos e frases (separador Texto), o detalhe em grande plano (separador Plano), e
// quem as desenha, que está sempre montado: mudar de separador não pode deixar uma peça por fazer.
import { useEffect, useMemo, useRef, useState } from "react";
import { Botao } from "../base/componentes";
import { clipsDeVideo } from "../corte/edicao";
import { alterarProjecto, type PecaDoMotion, type Projecto } from "../corte/projecto";
import { cursorDoVisor, moverCursorDoVisor } from "../corte/visorEventos";
import { Foto } from "../ia/VerBrutos";
import type { NoMontar } from "../montar/contexto";
import { desenharEGuardar, porDesenhar, useDaMarca, type DaMarca } from "./Motion";
import { comDetalhe, comPecas, detalhesPara, mudarPeca, novaPeca, numeros, pecasNoVideo, proporPecas, segundaLinha, sitioEm, tirarPeca, type TipoDePeca } from "./pecas";
import { lugarDaFrase } from "./sitio";
import { TRANSICAO_MS } from "./tempos";
import "./motion.css";

const NOME: Record<TipoDePeca, string> = { capitulo: "Capítulo", passo: "Passo", frase: "Frase", nome: "Nome" };
const POR_ESCREVER: Record<TipoDePeca, string> = { capitulo: "Título do capítulo", passo: "Nome do passo", frase: "Uma ideia", nome: "Quem fala" };
const VARIOS: Record<TipoDePeca, string> = { capitulo: "os capítulos", passo: "os passos", frase: "as frases", nome: "os nomes" };
const DE_ONDE = { fala: "Ouve-se", titulo: "Está no título da peça", publicacao: "Está no texto a publicar", rotulo: "Lido no rótulo", gesto: "Um gesto que se vê", imagem: "Só visto pela IA" };
const SEM_LUGAR = { livre: null, tapa: "O produto enche este plano e a frase fica por cima dele. Encurta-a ou passa-a para outro plano.", por_ver: "A IA não viu onde está o produto neste plano: confirma no visor que a frase não o tapa." };
const erros = new Map<string, string>();
const segundos = (ms: number) => `${(ms / 1000).toFixed(1).replace(".", ",")} s`;

/** Desenha uma peça (já com o número dela) e guarda-a. Se entretanto lhe mudaram o texto ou a cor, este desenho não se aproveita. */
async function guardarPeca(p: Projecto, x: PecaDoMotion, chave: string, m: DaMarca, caminho: string) {
  const { imagem } = await desenharEGuardar(x.tipo, x, p, m, caminho);
  await alterarProjecto(caminho, p.id, (q) => {
    const y = q.motion.pecas?.find((z) => z.id === x.id);
    return y && y.texto === x.texto && y.cor === x.cor && (x.tipo !== "nome" || y.texto_2 === x.texto_2) ? mudarPeca(q, y.id, { imagem, desenho: chave }) : q;
  });
}

/** O mesmo a todas as que faltam, sem ecrã: quem vai do lote direito ao Entregar não abre o Montar. */
export async function desenharPecas(p: Projecto, m: DaMarca, caminho: string): Promise<void> {
  const nums = numeros(p);
  for (const y of p.motion.pecas ?? []) {
    const x = { ...y, texto_2: segundaLinha(y, nums) };
    const chave = porDesenhar(x.tipo, x, p, m);
    if (chave) await guardarPeca(p, x, chave, m, caminho);
  }
}

/** Desenha as peças que estão por desenhar, uma de cada vez. Não mostra nada. */
export function DesenharPecas({ projecto, caminho }: NoMontar) {
  const m = useDaMarca(projecto);
  const nums = useMemo(() => numeros(projecto), [projecto.motion.pecas, projecto.linha_do_tempo]); // eslint-disable-line react-hooks/exhaustive-deps
  const comNumero = (x: PecaDoMotion) => ({ ...x, texto_2: segundaLinha(x, nums) });
  const falta = (projecto.motion.pecas ?? []).map((x) => ({ x, chave: porDesenhar(x.tipo, comNumero(x), projecto, m) })).find((q) => q.chave && erros.get(q.x.id) !== q.chave);
  const agora = useRef({ projecto, falta, m });
  agora.current = { projecto, falta, m };
  const chave = falta ? `${falta.x.id}§${falta.chave}` : null;
  useEffect(() => {
    if (!chave) return;
    const espera = setTimeout(() => {
      const { projecto: p, falta: f, m } = agora.current;
      if (!f) return;
      guardarPeca(p, comNumero(f.x), f.chave!, m, caminho)
        // Fica por fazer, e o Entregar diz qual: tentar sem parar não ajudava.
        .catch((e) => { erros.set(f.x.id, f.chave!); console.warn(e); });
    }, 350);
    return () => clearTimeout(espera);
  }, [chave, caminho]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

const chaveDe = (s: { bruto_id: string; no_bruto_ms: number }) => `${s.bruto_id} ${s.no_bruto_ms}`;

export function PecasNoTexto({ projecto, edicao, clip }: NoMontar) {
  const [nota, setNota] = useState<string | null>(null);
  /** Os nomes propostos que se mudaram antes de os pôr; "" é «este não». */
  const [textos, setTextos] = useState<Record<string, string>>({});
  const todas = useMemo(() => proporPecas(projecto), [projecto]);
  const propostas = todas.filter((x) => textos[chaveDe(x)] !== "");
  if (clipsDeVideo(projecto).length === 0) return null;
  const editar = (nome: string, f: Parameters<typeof edicao.editar>[1]) => {
    setNota(null);
    return edicao.editar(nome, f).catch((e) => setNota(`Não ficou feito: ${String(e)}`));
  };
  const porPropostas = () => {
    const novas = propostas.map(({ de: _, ...s }) => {
      const t = textos[chaveDe(s)];
      return novaPeca({ ...s, texto: t ?? s.texto }, t === undefined ? "ia" : "davi", crypto.randomUUID());
    });
    void editar(`Pôr ${varios}`, (p) => comPecas(p, [...(p.motion.pecas ?? []), ...novas]));
  };
  const juntar = (tipo: TipoDePeca) => {
    if (!clip) return;
    const s = sitioEm(clip, cursorDoVisor()?.t_ms ?? clip.posicao_ms, tipo, POR_ESCREVER[tipo]);
    void editar(`Juntar ${NOME[tipo].toLowerCase()}`, (p) => comPecas(p, [...(p.motion.pecas ?? []), novaPeca(s, "davi", crypto.randomUUID())]));
  };
  const varios = VARIOS[propostas[0]?.tipo ?? "passo"];
  return (
    <section className="cartao corte-pilha" aria-label="Capítulos, passos e frases">
      <div className="corte-pilha-curta">
        <h2>Capítulos, passos e frases</h2>
        <span className="mut pequeno">Por cima do vídeo, no princípio de cada parte. As frases põem-se onde o produto não está. O vídeo não fica mais comprido.</span>
      </div>
      {propostas.length > 0 && (
        <>
          {propostas.map((x) => {
            const chave = chaveDe(x);
            return (
              <div key={chave} className="motion-peca">
                <Texto valor={textos[chave] ?? x.texto} nome={`Nome proposto: ${x.texto}`} mudar={(t) => setTextos((v) => ({ ...v, [chave]: t }))} />
                <Botao onClick={() => setTextos((v) => ({ ...v, [chave]: "" }))}>Não pôr</Botao>
                <span className="mut pequeno">{DE_ONDE[x.de]}</span>
              </div>
            );
          })}
          {propostas.some((x) => x.de === "imagem") && (
            <p className="corte-aviso">O que diz «só visto pela IA» não foi dito no vídeo: é o que ela achou que via. Confirma cada um, ou muda-o, antes de o pôr.</p>
          )}
          <div className="corte-linha">
            <Botao variante="principal" onClick={porPropostas}>
              {propostas.some((x) => x.de === "imagem") ? "Confirmo, pôr" : "Pôr"} {propostas.length === 1 ? (propostas[0].tipo === "frase" ? "esta" : "este") : varios.replace(" ", ` ${propostas.length} `)}
            </Botao>
          </div>
        </>
      )}
      <PecasPostas projecto={projecto} editar={editar} />
      <div className="corte-linha">
        <Botao disabled={!clip} onClick={() => juntar("capitulo")} title="Começa onde está o cursor">Capítulo aqui</Botao>
        <Botao disabled={!clip} onClick={() => juntar("passo")} title="Começa onde está o cursor">Passo aqui</Botao>
        <Botao disabled={!clip} onClick={() => juntar("frase")} title="Começa onde está o cursor e sai com o plano">Frase aqui</Botao>
      </div>
      {nota && <p className="corte-aviso" role="status">{nota}</p>}
    </section>
  );
}

/** As que já estão no vídeo: lê-se, muda-se, vê-se e tira-se cada uma. */
export function PecasPostas({ projecto, editar }: { projecto: Projecto; editar: (nome: string, f: (p: Projecto) => Projecto) => unknown }) {
  const nums = numeros(projecto);
  return (
    <>
      {pecasNoVideo(projecto).map(({ peca: x, inicio_ms }) => (
        <div key={x.id} className="motion-peca">
          <span className="mut pequeno">{NOME[x.tipo]} {nums.get(x.id) ?? ""} · aos {segundos(inicio_ms)}</span>
          <Texto valor={x.texto} nome={`${NOME[x.tipo]} aos ${segundos(inicio_ms)}`} mudar={(texto) => void editar(`Mudar ${NOME[x.tipo].toLowerCase()}`, (p) => mudarPeca(p, x.id, { texto, por: "davi", desenho: null }))} />
          {x.tipo === "nome" && <Texto valor={x.texto_2} nome={`O que faz, aos ${segundos(inicio_ms)}`} vazio mudar={(texto_2) => void editar("Mudar nome", (p) => mudarPeca(p, x.id, { texto_2, por: "davi", desenho: null }))} />}
          <Botao onClick={() => moverCursorDoVisor(inicio_ms + TRANSICAO_MS + 200)}>Ver</Botao>
          <Botao variante="fantasma" onClick={() => void editar(`Tirar ${NOME[x.tipo].toLowerCase()}`, (p) => tirarPeca(p, x.id))}>Tirar</Botao>
          {x.tipo === "frase" && <AvisoDoLugar aviso={SEM_LUGAR[lugarDaFrase(projecto, x)]} />}
        </div>
      ))}
    </>
  );
}

const AvisoDoLugar = ({ aviso }: { aviso: string | null }) => aviso && <p className="corte-aviso motion-aviso">{aviso}</p>;

/** Guarda ao sair do campo ou com Enter: uma mudança só no «Desfazer», e não uma por letra. Vazio não se guarda, a não ser que se diga que pode. */
function Texto({ valor, nome, vazio, mudar }: { valor: string; nome: string; vazio?: boolean; mudar: (t: string) => void }) {
  const [escrito, setEscrito] = useState(valor);
  useEffect(() => setEscrito(valor), [valor]);
  const aplicar = () => {
    const t = escrito.trim();
    if (!t && !vazio) setEscrito(valor);
    else if (t !== valor) mudar(t);
  };
  return <input className="motion-campo" aria-label={nome} value={escrito} maxLength={60} onChange={(e) => setEscrito(e.target.value)} onBlur={aplicar} onKeyDown={(e) => e.key === "Enter" && aplicar()} />;
}

export function DetalheNoPlano({ projecto, edicao, clip }: NoMontar) {
  const [nota, setNota] = useState<string | null>(null);
  const ha = useMemo(() => (clip ? detalhesPara(projecto, clip) : []), [projecto, clip]);
  if (!clip || (ha.length === 0 && !nota)) return null; // sem nada que sirva não há o que mostrar
  return (
    <section className="cartao corte-pilha" aria-label="Detalhe em grande plano">
      <div className="corte-pilha-curta">
        <h2>Detalhe em grande plano</h2>
        <span className="mut pequeno">Filmado por vocês e ainda fora do vídeo. Entra a seguir a este plano, com a câmara a chegar perto.</span>
      </div>
      <ul className="ia-planos">
        {ha.map((d) => {
          const b = projecto.brutos.find((x) => x.id === d.plano.bruto_id);
          return b && (
            <li key={d.plano.id} className="ia-plano ia-achado">
              <Foto b={b} ms={Math.round((d.inicio_ms + d.fim_ms) / 2)} />
              <span className="corte-pilha-curta">
                <span className="ia-descricao">{d.plano.descricao}</span>
                <span className="mut pequeno">{b.nome}, {segundos(d.fim_ms - d.inicio_ms)}</span>
                <Botao onClick={() => {
                  edicao.editar("Juntar um detalhe", (p) => comDetalhe(p, clip.id, d, crypto.randomUUID()))
                    .then(() => { setNota("Ficou a seguir a este plano. «Desfazer» tira-o."); moverCursorDoVisor(clip.posicao_ms + (clip.saida_ms - clip.entrada_ms) / clip.velocidade); })
                    .catch((e) => setNota(`Não ficou feito: ${String(e)}`));
                }}>Pôr aqui</Botao>
              </span>
            </li>
          );
        })}
      </ul>
      {nota && <p className="pequeno" role="status">{nota}</p>}
    </section>
  );
}
