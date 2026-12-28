// «A IA vê os brutos»: quanto custa, o andamento, e o que ela viu em cada plano. O trabalho continua ao sair do ecrã.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { listen } from "@tauri-apps/api/event";
import { Botao } from "../base/componentes";
import { calados } from "../camaras/camaras"; // ritmo
import { duracao } from "../corte/api";
import { alterarProjecto, type Bruto, type PlanoVisto, type Projecto } from "../corte/projecto";
import { mostrarTrecho } from "../corte/visorEventos";
import type { NoMontar } from "../montar/contexto";
import { iaCancelar, iaEstado, iaImagem, iaPreparar, iaVer, type EstadoDoBruto, type ProgressoDaIa } from "./api";
import { useDisponivel } from "./disponivel";
import { fichaDe } from "./fichas";
import { acabouODia } from "./limite";
import { comPlanos, dolares, notas, passouDoDito, porJuntar, porPagar } from "./planos";
import "./ia.css";

export interface Trabalho {
  aVer: boolean;
  /** Já se pediu para parar. */
  aParar: boolean;
  /** A conta certa saiu acima do que se disse: espera pelo sim. */
  confirmar: number | null;
  custou: number | null;
  avisos: string[];
}
const PARADO: Trabalho = { aVer: false, aParar: false, confirmar: null, custou: null, avisos: [] };
const trabalhos = new Map<string, Trabalho>();
const ouvintes = new Set<() => void>();
const doProjecto = (id: string) => trabalhos.get(id) ?? PARADO;
function mudar(id: string, t: Partial<Trabalho>) {
  trabalhos.set(id, { ...doProjecto(id), ...t });
  ouvintes.forEach((f) => f());
}
function useTrabalho(id: string) {
  return useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => void ouvintes.delete(f);
    },
    () => doProjecto(id),
  );
}

/** Prepara e vê todos os que faltam. `dito` é o custo que a pessoa aceitou ao carregar. Devolve como ficou. */
export async function verTudo(projecto: Projecto, caminho: string, dito: number, rever = false): Promise<Trabalho> {
  const { id } = projecto;
  if (doProjecto(id).aVer) return doProjecto(id);
  mudar(id, { ...PARADO, aVer: true });
  const avisos: string[] = [];
  const porVer: { b: Bruto; custo: number }[] = [];
  const juntar = (e: EstadoDoBruto) => alterarProjecto(caminho, id, (p) => comPlanos(p, [e]));
  let custou = 0;
  let confirmar: number | null = null;
  try {
    // Primeiro prepara-se tudo (não custa nada): só depois se sabe a conta certa.
    for (const b of projecto.brutos) {
      if (doProjecto(id).aParar) break;
      try {
        const e = await iaPreparar(projecto, b.id);
        const mais = rever || e.antigo ? e.rever : 0;
        if (e.por_ver + mais > 0) porVer.push({ b, custo: e.custo + (mais > 0 ? e.custo_de_rever : 0) });
        else await juntar(e);
      } catch (e) {
        if (!doProjecto(id).aParar) avisos.push(`${b.nome}: ${String(e)}`);
      }
    }
    const certo = porVer.reduce((s, x) => s + x.custo, 0);
    if (passouDoDito(dito, certo)) {
      confirmar = certo;
      return { ...PARADO, confirmar, avisos };
    }
    for (const { b } of porVer) {
      if (doProjecto(id).aParar) break;
      try {
        const r = await iaVer(projecto, b.id, rever);
        custou += r.custou;
        if (r.aviso) avisos.push(`${b.nome}: ${r.aviso}`);
        await juntar(r.estado);
        if (acabouODia(r.aviso)) break;
      } catch (e) {
        avisos.push(`${b.nome}: ${String(e)}`);
        break; // sem rede ou sem chave, os outros davam o mesmo
      }
    }
  } finally {
    mudar(id, { aVer: false, aParar: false, confirmar, custou: custou > 0 ? custou : null, avisos });
  }
  return doProjecto(id);
}

export function pararDeVer(id: string) {
  if (!doProjecto(id).aVer) return;
  mudar(id, { aParar: true });
  void iaCancelar();
}

export function VerBrutos({ projecto, caminho }: NoMontar) {
  const { id, brutos } = projecto;
  const t = useTrabalho(id);
  const [estados, setEstados] = useState<EstadoDoBruto[] | null>(null);
  const disponivel = useDisponivel();
  const [andamento, setAndamento] = useState<ProgressoDaIa | null>(null);
  const actual = useRef(projecto);
  actual.current = projecto;

  useEffect(() => {
    const parar = listen<ProgressoDaIa>("ia-progresso", (e) => setAndamento(e.payload));
    return () => void parar.then((f) => f());
  }, []);

  // O que já se sabe de cada bruto. Um bruto visto noutra peça junta-se logo, sem se pagar.
  const chaveDosBrutos = brutos.map((b) => b.id).join();
  const ouvidos = projecto.corte.transcricoes.length;
  useEffect(() => {
    if (t.aVer || brutos.length === 0) return;
    let vivo = true;
    const ler = () => {
      void iaEstado(actual.current)
        .then(async (e) => {
          if (!vivo) return;
          setEstados(e);
          const novos = porJuntar(actual.current, e);
          if (novos.length > 0) await alterarProjecto(caminho, id, (p) => comPlanos(p, novos));
        })
        .catch((e) => console.warn("Estado da IA:", e));
    };
    ler();
    // O disco liga-se fora do editor.
    window.addEventListener("focus", ler);
    return () => {
      vivo = false;
      window.removeEventListener("focus", ler);
    };
  }, [chaveDosBrutos, ouvidos, t.aVer, caminho, id, projecto.objectivo.codigo]); // eslint-disable-line react-hooks/exhaustive-deps

  if (brutos.length === 0) return null;
  const planos = projecto.ia.planos.filter((x) => brutos.some((b) => b.id === x.bruto_id));
  const falta = (estados ?? []).filter((e) => e.por_ver > 0);
  const custo = t.confirmar ?? (estados ?? []).reduce((s, e) => s + porPagar(e), 0);
  const palpite = t.confirmar === null && falta.some((e) => !e.preparado);
  const soImagem = calados(projecto);
  const porOuvir = brutos.some((b) => b.media.audio && !soImagem.has(b.id) && !projecto.corte.transcricoes.some((x) => x.bruto_id === b.id));
  const nome = brutos.find((b) => b.id === andamento?.bruto_id)?.nome;

  return (
    <section className="cartao corte-pilha" aria-label="O que a IA viu">
      <div className="corte-pilha-curta">
        <h2>O que a IA viu</h2>
        {falta.length === 0 && planos.length > 0 && (
          <span className="mut pequeno">{planos.length === 1 ? "1 plano" : `${planos.length} planos`} em {brutos.length === 1 ? "1 bruto" : `${brutos.length} brutos`}. Carrega num para o ver.</span>
        )}
      </div>

      {t.aVer ? (
        <div className="corte-pilha-curta" role="status">
          <div className="corte-barra"><div style={{ width: `${Math.round((andamento?.fraccao ?? 0) * 100)}%` }} /></div>
          <span className="mut pequeno">{t.aParar ? "A parar…" : `${andamento?.texto ?? "A começar"}${nome ? ` · ${nome}` : ""}`}</span>
          <div>
            <Botao
              disabled={t.aParar}
              onClick={() => pararDeVer(id)}
            >
              Parar
            </Botao>
          </div>
        </div>
      ) : falta.length > 0 ? (
        <>
          {disponivel?.ia ? (
            <p className="pequeno">A IA ainda não vê os vídeos. {disponivel.ia}</p>
          ) : (
            <div className="corte-linha corte-entre">
              <span className="pequeno">
                {t.confirmar !== null
                  ? `Há mais planos do que parecia: custa cerca de ${dolares(custo)}.`
                  : `${falta.length === 1 ? "1 bruto" : `${falta.length} brutos`} por ver, ${palpite ? "à volta de" : "cerca de"} ${dolares(custo)}.`}
              </span>
              <Botao disabled={!disponivel} title="Manda uns fotogramas de cada plano à Anthropic" onClick={() => void verTudo(projecto, caminho, custo)}>{t.confirmar !== null ? "Continuar" : "Ver com a IA"}</Botao>
            </div>
          )}
          <details className="corte-definicoes">
            <summary>Ver mais</summary>
            <div className="corte-pilha">
              <p className="mut pequeno">A IA olha para uns fotogramas de cada plano e diz o que lá está, o que ficou desfocado, onde ainda se preparava a filmagem e que marcas se leem. Essas imagens vão para a Anthropic.</p>
              <p className="mut pequeno">Cada bruto só se paga uma vez, mesmo que o uses noutra peça. Sem isto, montas à mão como sempre.</p>
              {porOuvir && <p className="mut pequeno">Se fizeres antes o primeiro corte, a IA também sabe o que se diz em cada plano.</p>}
            </div>
          </details>
        </>
      ) : (estados ?? []).some((e) => e.rever > 0) && disponivel?.ia === null ? (
        <Rever estados={estados ?? []} objectivo={projecto.objectivo.codigo} rever={(dito) => void verTudo(projecto, caminho, dito, !(estados ?? []).some((e) => e.antigo))} />
      ) : null}

      {t.custou !== null && <p className="mut pequeno" role="status">Custou {dolares(t.custou)}.</p>}
      {t.avisos.map((a) => <p key={a} className="corte-aviso" role="alert">{a}</p>)}
      {planos.length > 0 && <Planos brutos={brutos} planos={planos} />}
    </section>
  );
}

/** O que se viu serve para qualquer objectivo; rever só o descreve a pensar neste. Nunca se faz sem se pedir. */
function Rever({ estados, objectivo, rever }: { estados: EstadoDoBruto[]; objectivo: string; rever: (dito: number) => void }) {
  const antigos = estados.some((e) => e.antigo);
  const custo = estados.reduce((s, e) => s + (antigos && !e.antigo ? 0 : e.custo_de_rever), 0);
  if (antigos) {
    return (
      <div className="corte-pilha-curta">
        <p className="pequeno">A IA agora dá uma nota a cada imagem, e só monta com as boas. Estes vídeos foram vistos antes disso. Para as partes fracas e a preparação da filmagem saírem, ela tem de os ver outra vez. Se o vídeo já está montado, carrega depois em «Montar outra vez».</p>
        <div><Botao onClick={() => rever(custo)}>Ver outra vez, cerca de {dolares(custo)}</Botao></div>
      </div>
    );
  }
  if (estados.some((e) => e.regras_antigas)) {
    return (
      <div className="corte-pilha-curta">
        <p className="pequeno">Para «{fichaDe(objectivo).nome}», a IA agora procura mais coisas em cada plano: mãos a preparar, produtos cortados, o cenário que se repete. Estes vídeos foram vistos antes disso. O que ela já viu continua a servir.</p>
        <div><Botao onClick={() => rever(custo)}>Ver outra vez, cerca de {dolares(custo)}</Botao></div>
      </div>
    );
  }
  return (
    <details className="corte-definicoes">
      <summary>Visto para outro objectivo</summary>
      <div className="corte-pilha">
        <p className="mut pequeno">O que a IA já viu continua a servir, e não se paga outra vez. Se as descrições não chegarem para «{fichaDe(objectivo).nome}», ela volta a ver os vídeos: cerca de {dolares(custo)}.</p>
        <div><Botao onClick={() => rever(custo)}>Ver outra vez</Botao></div>
      </div>
    </details>
  );
}

function Planos({ brutos, planos }: { brutos: Bruto[]; planos: PlanoVisto[] }) {
  return (
    <>
      {brutos.map((b) => {
        const dele = planos.filter((x) => x.bruto_id === b.id).sort((a, c) => a.inicio_ms - c.inicio_ms);
        if (dele.length === 0) return null;
        const avisos = dele.filter((x) => notas(x).some((n) => n.tipo !== "info")).length;
        return (
          <details key={b.id} className="corte-definicoes">
            <summary>{b.nome} · {dele.length === 1 ? "1 plano" : `${dele.length} planos`}{avisos > 0 && ` · ${avisos} a rever`}</summary>
            <ul className="ia-planos">
              {dele.map((x) => <Plano key={x.id} b={b} x={x} />)}
            </ul>
          </details>
        );
      })}
    </>
  );
}

function Plano({ b, x }: { b: Bruto; x: PlanoVisto }) {
  return (
    <li className="ia-plano">
      <button type="button" onClick={() => mostrarTrecho({ bruto_id: b.id, inicio_ms: x.inicio_ms, fim_ms: x.fim_ms, motivo: x.descricao })}>
        <Foto b={b} ms={Math.round((x.inicio_ms + x.fim_ms) / 2)} />
        <span className="corte-pilha-curta">
          <span className="ia-descricao">{x.descricao}</span>
          <span className="mut pequeno">{duracao(x.inicio_ms)} a {duracao(x.fim_ms)}</span>
          {notas(x).map((n) => <span key={n.texto} className={`ia-nota ${n.tipo}`}>{n.texto}</span>)}
        </span>
      </button>
    </li>
  );
}

/** Só se pede a imagem quando a linha aparece: um bruto pode ter dezenas de planos. */
export function Foto({ b, ms }: { b: Bruto; ms: number }) {
  const sitio = useRef<HTMLSpanElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    const olho = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      olho.disconnect();
      iaImagem(b, ms).then((s) => vivo && setSrc(s)).catch(() => undefined);
    });
    if (sitio.current) olho.observe(sitio.current);
    return () => {
      vivo = false;
      olho.disconnect();
    };
  }, [b.id, ms]); // eslint-disable-line react-hooks/exhaustive-deps
  return <span ref={sitio}>{src ? <img className="ia-foto" src={src} alt="" /> : <span className="ia-foto" />}</span>;
}
