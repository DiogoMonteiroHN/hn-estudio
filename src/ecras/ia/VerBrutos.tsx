// «A IA vê os brutos»: quanto custa, o andamento, e o que ela viu em cada plano. O trabalho continua ao sair do ecrã.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { listen } from "@tauri-apps/api/event";
import { Botao } from "../base/componentes";
import { chavesEstado, duracao } from "../corte/api";
import { alterarProjecto, type Bruto, type PlanoVisto, type Projecto } from "../corte/projecto";
import { mostrarTrecho } from "../corte/visorEventos";
import type { NoMontar } from "../montar/contexto";
import { iaCancelar, iaEstado, iaImagem, iaPreparar, iaVer, type EstadoDoBruto, type ProgressoDaIa } from "./api";
import { comPlanos, dolares, notas, passouDoDito, porJuntar } from "./planos";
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
export async function verTudo(projecto: Projecto, caminho: string, dito: number): Promise<Trabalho> {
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
        if (e.por_ver > 0) porVer.push({ b, custo: e.custo });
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
        const r = await iaVer(projecto, b.id);
        custou += r.custou;
        if (r.aviso) avisos.push(`${b.nome}: ${r.aviso}`);
        await juntar(r.estado);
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
  const [temChave, setTemChave] = useState<boolean | null>(null);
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
      void chavesEstado().then((c) => vivo && setTemChave(c.anthropic)).catch(() => undefined);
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
  }, [chaveDosBrutos, ouvidos, t.aVer, caminho, id]); // eslint-disable-line react-hooks/exhaustive-deps

  // A chave guarda-se noutro cartão desta mesma janela: enquanto faltar, vai-se vendo se já lá está.
  useEffect(() => {
    if (temChave !== false) return;
    const i = setInterval(() => void chavesEstado().then((c) => setTemChave(c.anthropic)).catch(() => undefined), 3000);
    return () => clearInterval(i);
  }, [temChave]);

  if (brutos.length === 0) return null;
  const planos = projecto.ia.planos.filter((x) => brutos.some((b) => b.id === x.bruto_id));
  const falta = (estados ?? []).filter((e) => e.por_ver > 0);
  const custo = t.confirmar ?? falta.reduce((s, e) => s + e.custo, 0);
  const palpite = t.confirmar === null && falta.some((e) => !e.preparado);
  const porOuvir = brutos.some((b) => b.media.audio && !projecto.corte.transcricoes.some((x) => x.bruto_id === b.id));
  const nome = brutos.find((b) => b.id === andamento?.bruto_id)?.nome;

  return (
    <section className="cartao corte-pilha" aria-label="O que a IA viu">
      <div className="corte-pilha-curta">
        <h2>O que a IA viu</h2>
        <span className="mut pequeno">
          {falta.length === 0 && planos.length > 0
            ? `${planos.length} planos em ${brutos.length === 1 ? "1 bruto" : `${brutos.length} brutos`}. Carrega num para o ver.`
            : "Olha para uns fotogramas de cada plano (vão para a Anthropic) e diz o que lá está, o que ficou desfocado e que marcas se leem."}
        </span>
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
          <p className="pequeno">
            {t.confirmar !== null
              ? `Os vídeos têm mais planos do que parecia: vai custar cerca de ${dolares(custo)}.`
              : `Ver ${falta.length === 1 ? "1 bruto" : `${falta.length} brutos`} custa ${palpite ? "à volta de" : "cerca de"} ${dolares(custo)}. Cada bruto só se paga uma vez.`}
          </p>
          {porOuvir && <p className="mut pequeno">Se fizeres antes o primeiro corte, a IA também sabe o que se diz em cada plano.</p>}
          {temChave === false ? (
            <p className="corte-aviso">Falta a chave da Anthropic. Guarda-a em «Definições da transcrição», no primeiro corte. Sem ela, montas à mão como sempre.</p>
          ) : (
            <div>
              <Botao onClick={() => void verTudo(projecto, caminho, custo)}>{t.confirmar !== null ? "Continuar" : "Ver com a IA"}</Botao>
            </div>
          )}
        </>
      ) : null}

      {t.custou !== null && <p className="mut pequeno" role="status">Custou {dolares(t.custou)}.</p>}
      {t.avisos.map((a) => <p key={a} className="corte-aviso" role="alert">{a}</p>)}
      {planos.length > 0 && <Planos brutos={brutos} planos={planos} />}
    </section>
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
function Foto({ b, ms }: { b: Bruto; ms: number }) {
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
