// Ritmo · No Entregar: do mesmo projecto saem vários vídeos, com outro início e com as legendas noutra língua.
// O vídeo principal continua a exportar-se e a subir nos passos do Entregar; aqui saem só os outros.
import { useEffect, useState, useSyncExternalStore } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Botao, Cartao } from "../base/componentes";
import type { NoSitio } from "../base/registo";
import { abrirPasta } from "../capa/guardar";
import { corteExportar, corteExportarCancelar, duracao, EXPORTACAO_CANCELADA, testeGanchos } from "../corte/api";
import { clipsDeVideo } from "../corte/edicao";
import { alterarProjecto, type Projecto, type Traducao } from "../corte/projecto";
import { nomeDeFicheiro } from "../entregar/entrega";
import { mudarPeca, numeros, segundaLinha } from "../motion/pecas";
import type { Elemento } from "../motion/desenho";
import { desenharEGuardar, useDaMarca, type DaMarca } from "../motion/Motion";
import { versoesPlanear, versoesProjecto, versoesTraduzir, type Versao } from "./api";
import { comTraducao, comVersoes, corrigirFrase, LINGUAS, MAXIMO_DE_ABERTURAS, nomeDaLingua, nomeDaVersao, nomeDoPlano } from "./ritmo";
import { porInteresse } from "./objectivos";
import "./ritmo.css";

// A exportação das versões continua quando se sai do Entregar.
interface Saida {
  aExportar: string | null;
  feitas: { nome: string; ficheiro: string }[];
  erro: string | null;
}
const PARADA: Saida = { aExportar: null, feitas: [], erro: null };
const saidas = new Map<string, Saida>();
const ouvintes = new Set<() => void>();
const mudarSaida = (id: string, m: Partial<Saida>) => {
  saidas.set(id, { ...(saidas.get(id) ?? PARADA), ...m });
  ouvintes.forEach((f) => f());
};
const ouvir = (f: () => void) => {
  ouvintes.add(f);
  return () => void ouvintes.delete(f);
};

/** O projecto da versão, com os textos por cima do vídeo já desenhados na língua dela. */
async function preparar(p: Projecto, caminho: string, v: Versao, m: DaMarca): Promise<Projecto> {
  let q = await versoesProjecto(p, v);
  for (const qual of ["abertura", "nome", "fecho"] as const) {
    const e = q.motion[qual];
    if (!e.ligado || e.desenho !== null || p.motion[qual].desenho === null) continue;
    const { imagem } = await desenharEGuardar(qual, e, q, m, caminho);
    q = { ...q, motion: { ...q.motion, [qual]: { ...e, imagem, desenho: `versão ${v.lingua}` } } };
  }
  // Os capítulos e os passos: o número conta-se nesta versão, que pode ter outro início. Um nome já traz o que a pessoa faz.
  const nums = numeros(q);
  const deAntes = numeros(p);
  for (const x of q.motion.pecas ?? []) {
    const texto_2 = segundaLinha(x, nums);
    if (!x.ligado || (x.desenho !== null && (x.tipo === "nome" || texto_2 === (deAntes.get(x.id) ?? "")))) continue;
    const { imagem } = await desenharEGuardar(x.tipo, { ...x, texto_2 }, q, m, caminho, v.lingua);
    q = mudarPeca(q, x.id, { imagem, desenho: `versão ${v.lingua}` });
  }
  return q;
}

async function exportarVersoes(p: Projecto, caminho: string, versoes: Versao[], m: DaMarca) {
  const id = p.id;
  if (saidas.get(id)?.aExportar) return;
  const pasta = (await testeGanchos()).exportar ?? (await open({ directory: true, title: "Onde guardar os vídeos" }));
  if (typeof pasta !== "string") return;
  mudarSaida(id, { feitas: [], erro: null });
  try {
    for (const v of versoes) {
      const nome = nomeDaVersao(nomeDeFicheiro(p.peca.titulo), p, v);
      mudarSaida(id, { aExportar: nome });
      const r = await corteExportar(await preparar(p, caminho, v, m), `${pasta.replace(/[\\/]+$/, "")}/${nome}.mp4`);
      mudarSaida(id, { feitas: [...(saidas.get(id)?.feitas ?? []), { nome, ficheiro: r.ficheiro }] });
    }
  } catch (e) {
    const nome = saidas.get(id)?.aExportar;
    const mensagem = e instanceof Error ? e.message : String(e);
    mudarSaida(id, { erro: mensagem === EXPORTACAO_CANCELADA ? "Exportação cancelada." : `«${nome}» não saiu: ${mensagem}` });
  } finally {
    mudarSaida(id, { aExportar: null });
  }
}

export function AberturasELinguas({ projecto, caminho }: NoSitio) {
  if (!projecto || !caminho || clipsDeVideo(projecto).length === 0) return null;
  return <Versoes key={projecto.id} inicial={projecto} caminho={caminho} />;
}

function Versoes({ inicial, caminho }: { inicial: Projecto; caminho: string }) {
  const [p, setP] = useState(inicial);
  const [versoes, setVersoes] = useState<Versao[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const m = useDaMarca(p);
  const saida = useSyncExternalStore(ouvir, () => saidas.get(p.id) ?? PARADA);
  useEffect(() => {
    let vivo = true;
    versoesPlanear(p).then((v) => vivo && setVersoes(v)).catch((e) => vivo && setErro(String(e)));
    return () => {
      vivo = false;
    };
  }, [p]);

  const mudar = async (f: (x: Projecto) => Projecto) => {
    setErro(null);
    // O que já saiu deixa de ser o que está no projecto.
    if (!saida.aExportar) mudarSaida(p.id, PARADA);
    try {
      const novo = await alterarProjecto(caminho, p.id, f);
      if (novo) setP(novo);
    } catch (e) {
      setErro(`Não ficou gravado: ${String(e)}`);
    }
  };

  const { aberturas, linguas } = p.ritmo.versoes;
  const clips = clipsDeVideo(p);
  const livres = clips.slice(1).filter((c) => !aberturas.includes(c.id));
  const outras = versoes.filter((v) => v.abertura !== null || v.lingua !== "pt");
  const prontas = outras.filter((v) => !v.falta);
  const troca = versoes.find((v) => v.abertura !== null)?.troca;
  return (
    <Cartao titulo="Aberturas e línguas" contagem={versoes.length <= 1 ? "Sai 1 vídeo" : `Saem ${versoes.length} vídeos`}>
      <p className="mut">Só muda o início e as legendas. O resto é igual, e a voz fica em português.</p>

      <span className="forte">Aberturas</span>
      <ul className="ritmo-versoes">
        <li><span className="cresce">Como está. {nomeDoPlano(p, clips[0].id)}</span></li>
        {aberturas.map((a) => {
          const v = versoes.find((x) => x.abertura === a && x.lingua === "pt");
          return (
            <li key={a}>
              <span className="cresce">
                {nomeDoPlano(p, a)}
                {v?.falta && <span className="corte-erro"> {v.falta}.</span>}
              </span>
              <Botao variante="fantasma" onClick={() => void mudar((x) => comVersoes(x, { aberturas: x.ritmo.versoes.aberturas.filter((y) => y !== a) }))}>Tirar</Botao>
            </li>
          );
        })}
      </ul>
      {aberturas.length < MAXIMO_DE_ABERTURAS && livres.length > 0 && (
        <select
          className="ritmo-escolha"
          aria-label="Juntar outra abertura"
          value=""
          onChange={(e) => {
            const id = e.target.value;
            if (id) void mudar((x) => comVersoes(x, { aberturas: [...x.ritmo.versoes.aberturas, id] }));
          }}
        >
          <option value="">Juntar outra abertura…</option>
          {porInteresse(p, livres).map(({ clip: c, bom }) => <option key={c.id} value={c.id}>{nomeDoPlano(p, c.id)}{bom ? " (bom para abrir)" : ""}</option>)}
        </select>
      )}
      {aberturas.length > 0 && troca !== undefined && troca !== null && (
        <p className="mut pequeno">{troca ? "O plano toma o lugar do primeiro, com a mesma duração." : "A abertura entra antes do primeiro plano, para não se perder nada."}</p>
      )}

      <span className="forte">Línguas das legendas</span>
      <div className="corte-linha" role="group" aria-label="Línguas das legendas">
        <Botao className="visor-liga" aria-pressed disabled>Português</Botao>
        {LINGUAS.map((l) => (
          <Botao
            key={l.id}
            className="visor-liga"
            aria-pressed={linguas.includes(l.id)}
            onClick={() => void mudar((x) => comVersoes(x, { linguas: x.ritmo.versoes.linguas.includes(l.id) ? x.ritmo.versoes.linguas.filter((y) => y !== l.id) : [...x.ritmo.versoes.linguas, l.id] }))}
          >
            {l.nome}
          </Botao>
        ))}
      </div>
      {linguas.map((l) => (
        <Lingua key={l} p={p} lingua={l} falta={versoes.find((v) => v.lingua === l && v.falta?.includes("traduz"))?.falta ?? null} mudar={mudar} />
      ))}

      {outras.length > 0 && (
        <>
          <div className="corte-linha corte-entre">
            <span className="mut">
              {prontas.length < outras.length ? `${prontas.length} de ${outras.length} prontas a exportar.` : `Mais ${outras.length} além do vídeo principal.`}
              {" "}Subir para a peça faz-se à mão, em «Subir outro ficheiro».
            </span>
            {saida.aExportar ? (
              <Botao onClick={() => void corteExportarCancelar()}>Cancelar</Botao>
            ) : (
              <Botao disabled={prontas.length === 0} onClick={() => void exportarVersoes(p, caminho, prontas, m).catch((e) => setErro(String(e)))}>
                {prontas.length === 1 ? "Exportar esta versão" : `Exportar as ${prontas.length} versões`}
              </Botao>
            )}
          </div>
          <ul className="ritmo-versoes">
            {outras.map((v) => {
              const nome = nomeDaVersao("", p, v).replace(/^ · /, "");
              const ficheiro = nomeDaVersao(nomeDeFicheiro(p.peca.titulo), p, v);
              const feita = saida.feitas.some((f) => f.nome === ficheiro);
              return (
                <li key={`${v.abertura}|${v.lingua}`}>
                  <span className="cresce">{nome.charAt(0).toUpperCase() + nome.slice(1)} <span className="mut">{duracao(v.duracao_ms)}</span></span>
                  <span className="mut">{v.falta ?? (feita ? "Feita" : saida.aExportar === ficheiro ? "A exportar…" : "")}</span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {saida.feitas.length > 0 && !saida.aExportar && (
        <div className="corte-linha corte-entre">
          <p className="corte-ok">{saida.feitas.length === 1 ? "1 vídeo pronto." : `${saida.feitas.length} vídeos prontos.`}</p>
          <Botao variante="fantasma" onClick={() => void abrirPasta(saida.feitas[0].ficheiro.replace(/[\\/][^\\/]*$/, "")).catch(() => undefined)}>Abrir a pasta</Botao>
        </div>
      )}
      {(erro ?? saida.erro) && <p className="corte-erro" role="alert">{erro ?? saida.erro}</p>}
    </Cartao>
  );
}

function Lingua({ p, lingua, falta, mudar }: { p: Projecto; lingua: string; falta: string | null; mudar: (f: (x: Projecto) => Projecto) => Promise<void> }) {
  const t: Traducao | undefined = p.ritmo.versoes.traducoes.find((x) => x.lingua === lingua);
  const [aTraduzir, setATraduzir] = useState(false);
  const [nota, setNota] = useState<{ bem: boolean; texto: string } | null>(null);
  const [quem, setQuem] = useState("");
  const nome = nomeDaLingua(lingua).toLowerCase();
  const traduzir = async (deNovo: boolean) => {
    setATraduzir(true);
    setNota(null);
    try {
      const r = await versoesTraduzir(p, lingua, deNovo);
      await mudar((x) => comTraducao(x, r.traducao));
      if (r.novas > 0) setNota({ bem: true, texto: `Traduzido: ${r.novas} frases, por ${r.dolares.toFixed(2).replace(".", ",")} dólares.` });
    } catch (e) {
      const porque = String(e).replace(/\.$/, "");
      setNota({ bem: false, texto: `Não ficou traduzido. ${porque.charAt(0).toUpperCase()}${porque.slice(1)}.` });
    } finally {
      setATraduzir(false);
    }
  };
  const vazia = !t || t.frases.length === 0;
  return (
    <div className="ritmo-lingua">
      <div className="corte-linha corte-entre">
        <b>{nomeDaLingua(lingua)}</b>
        {(vazia || falta) && (
          <Botao disabled={aTraduzir} onClick={() => void traduzir(false)}>{aTraduzir ? "A traduzir…" : vazia ? `Traduzir para ${nome}` : "Traduzir o que falta"}</Botao>
        )}
      </div>
      {!vazia && falta && <p className="corte-aviso">O português mudou: {falta}.</p>}
      {!(p.legendas.estilo.ligadas ?? true) && <p className="corte-aviso">As legendas deste vídeo estão desligadas: em {nome} também sai sem elas.</p>}
      {t && !vazia && (
        <>
          <details className="corte-definicoes">
            <summary>Ler e corrigir as {t.frases.length} frases</summary>
            <ul className="ritmo-frases">
              {t.frases.map((f) => (
                <Frase key={`${f.chave}|${f.original}`} original={f.original} texto={f.texto} lingua={lingua} guardar={(texto) => void mudar((x) => corrigirFrase(x, lingua, f.chave, f.original, texto))} />
              ))}
            </ul>
            <Botao variante="fantasma" disabled={aTraduzir} title="Perdem-se as correcções à mão" onClick={() => void traduzir(true)}>Traduzir tudo de novo</Botao>
          </details>
          {t.lida_por ? (
            <p className="corte-ok">Lida por {t.lida_por}.</p>
          ) : (
            <div className="corte-aviso">
              <p>Pede a alguém que fale {nome} para ler antes de publicares.</p>
              <div className="corte-linha">
                <input className="cresce" value={quem} onChange={(e) => setQuem(e.target.value)} placeholder="Quem leu" aria-label={`Quem leu o ${nome}`} />
                <Botao disabled={!quem.trim() || Boolean(falta)} onClick={() => void mudar((x) => comTraducao(x, { ...(x.ritmo.versoes.traducoes.find((y) => y.lingua === lingua) ?? t), lida_por: quem.trim() }))}>Já foi lida</Botao>
              </div>
            </div>
          )}
        </>
      )}
      {nota && <p className={nota.bem ? "corte-ok" : "corte-erro"} role="status">{nota.texto}</p>}
    </div>
  );
}

function Frase({ original, texto, lingua, guardar }: { original: string; texto: string; lingua: string; guardar: (t: string) => void }) {
  const [t, setT] = useState(texto);
  useEffect(() => setT(texto), [texto]);
  return (
    <li>
      <span className="mut">{original}</span>
      <input lang={lingua} value={t} aria-label={`Tradução de «${original}»`} onChange={(e) => setT(e.target.value)} onBlur={() => (t.trim() ? t.trim() !== texto && guardar(t.trim()) : setT(texto))} />
    </li>
  );
}
