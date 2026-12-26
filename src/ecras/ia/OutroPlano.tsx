// Separador Plano: pôr outro plano no lugar deste, usar outro bocado dele, ou mover só o corte com o seguinte. O vídeo dura o mesmo e os outros
// planos não mexem. A troca faz-se logo e a lista fica aberta, para se experimentar outro; «Desfazer» volta atrás.
import { useEffect, useRef, useState } from "react";
import { Botao } from "../base/componentes";
import { duracao } from "../corte/api";
import { clipsDeVideo, duracaoDoClip } from "../corte/edicao";
import { bocadosDoPlano, duracaoDoLugar, folgaDoCorte, ladosDoPlano, moverCorte, naoSeTroca } from "../corte/noMesmoSitio";
import type { Clip, Projecto } from "../corte/projecto";
import { cursorDoVisor } from "../corte/visorEventos";
import { Cursor } from "../imagem/pecas";
import type { NoMontar } from "../montar/contexto";
import { batidasNaLinha } from "../ritmo/ritmo";
import { deslizarEAcertar, taparEAcertar, trocarEAcertar } from "./acertarPlano";
import { iaAlternativas, type Alternativa } from "./api";
import { fichaDe } from "./fichas";
import { Foto } from "./VerBrutos";
import { clipQueAbre } from "./publicidade";
import { seOuveFalar } from "./voz";
import "./ia.css";

type Dito = { mau: boolean; linhas: string[] } | null;

/** Uma mudança de cada vez, com o que se diz no fim. */
function useMudar() {
  const [aFazer, setAFazer] = useState(false);
  const [dito, setDito] = useState<Dito>(null);
  const fazer = async (f: () => Promise<string[] | null>, feito: string) => {
    setAFazer(true);
    setDito(null);
    try {
      const avisos = await f();
      setDito(avisos ? { mau: false, linhas: [`${feito} «Desfazer» volta atrás.`, ...avisos] } : { mau: true, linhas: ["Este plano já não está no vídeo."] });
    } catch (e) {
      setDito({ mau: true, linhas: [`Não ficou feito: ${e instanceof Error ? e.message : String(e)}`] });
    } finally {
      setAFazer(false);
    }
  };
  return { aFazer, dito, fazer };
}

function Resultado({ dito, aFazer }: { dito: Dito; aFazer: boolean }) {
  if (aFazer) return <p className="mut pequeno sem-margem" role="status">A pôr, e a acertar o tremor, a cor e a parte que se vê…</p>;
  if (!dito) return null;
  return <div role={dito.mau ? "alert" : "status"}>{dito.linhas.map((x, i) => <p key={x} className={dito.mau ? "corte-erro" : i > 0 ? "corte-aviso" : "mut pequeno sem-margem"}>{x}</p>)}</div>;
}

type Onde = Pick<NoMontar, "projecto" | "caminho" | "edicao">;

/** Quanto se tapa de quem fala: o menos e o mais, em ms. Um plano parado mais do que isto por cima da voz já cansa. */
export const quantoSeTapa = (p: Projecto): [number, number] => {
  const [menos, mais] = fichaDe(p.objectivo.codigo).por_cima?.dura_ms ?? [1500, 4000];
  return [menos, mais];
};
/** Onde entra: onde está o cursor, se está neste plano; senão, no princípio dele. */
export function aPartirDe(p: Projecto, clip: Clip): number {
  const c = cursorDoVisor();
  return c?.projecto_id === p.id && c.t_ms >= clip.posicao_ms && c.t_ms < clip.posicao_ms + duracaoDoClip(clip) ? Math.round(c.t_ms) : clip.posicao_ms;
}

export function OutroPlano({ projecto, caminho, edicao, clip }: NoMontar) {
  const [aberto, setAberto] = useState<"" | "outro" | "bocado">("");
  if (!clip) return null;
  const porque = naoSeTroca(projecto, clip);
  const fala = seOuveFalar(projecto, clip);
  // No que abre o anúncio, o zoom e o foco são daquele bocado: «Trocar por outro» propõe os outros e tira-os.
  const bocados = !fala && clip.id !== clipQueAbre(projecto);
  const visto = ladosDoPlano(projecto, clip.id)?.visto;
  const abrir = (x: "outro" | "bocado") => setAberto(aberto === x ? "" : x);
  return (
    <section className="cartao corte-pilha" aria-label="Outra imagem neste sítio">
      <div className="corte-pilha-curta">
        <h2>Outra imagem neste sítio</h2>
        <span className="mut pequeno">{porque ?? (fala ? "A voz fica. A imagem nova entra onde está o cursor, tapa uns segundos, e quem fala volta a ver-se a seguir." : "Troca só este plano. Os cortes, a música e o que está escrito ficam onde estão.")}</span>
      </div>
      {!porque && (
        <>
          <div className="corte-linha">
            <Botao aria-expanded={aberto === "outro"} onClick={() => abrir("outro")}>{fala ? "Pôr outra imagem por cima" : "Trocar por outro"}</Botao>
            {/* Com alguém a falar, outro bocado mudava o que se diz. */}
            {bocados && <Botao aria-expanded={aberto === "bocado"} onClick={() => abrir("bocado")}>Outro bocado</Botao>}
          </div>
          {aberto === "outro" && <OutrosPlanos projecto={projecto} caminho={caminho} edicao={edicao} clip={clip} />}
          {aberto === "bocado" && bocados && <OutroBocado key={`${clip.id} ${visto?.bruto_id}`} projecto={projecto} caminho={caminho} edicao={edicao} clip={clip} />}
        </>
      )}
    </section>
  );
}

/**
 * A lista dos que podem ir para o lugar deste. `mau`: o bocado que se quer tapar, com quem fala por baixo. `aoTrocar`: a pergunta de onde isto se
 * abriu sai do ecrã quando o plano muda, e é quem a fez que diz o que ficou.
 */
export function OutrosPlanos({ clip, mau, aoTrocar, ...m }: Onde & { clip: Clip; mau?: { aos_ms: number; dura_ms: number }; aoTrocar?: (linhas: string[]) => void }) {
  const { projecto } = m;
  const { aFazer, dito, fazer } = useMudar();
  const [r, setR] = useState<{ planos: Alternativa[]; falta: string } | null>(null);
  const visto = ladosDoPlano(projecto, clip.id)?.visto;
  // Trocado o plano, a lista é a mesma: assim experimenta-se outro sem a ver mudar de ordem. Num outro sítio do vídeo, é outra.
  const [menos, mais] = quantoSeTapa(projecto);
  const tapa: [number, number] | null = seOuveFalar(projecto, clip) ? [Math.max(menos, Math.min(mau?.dura_ms ?? 0, mais)), mais] : null;
  const sitio = `${projecto.id} ${clip.posicao_ms} ${duracaoDoLugar(projecto, clip.id)} ${projecto.ia.planos.length} ${tapa}`;
  useEffect(() => {
    let vivo = true;
    setR(null);
    iaAlternativas(projecto, clip.id, tapa).then((x) => vivo && setR(x)).catch((e) => vivo && setR({ planos: [], falta: `Não consegui procurar: ${String(e)}` }));
    return () => {
      vivo = false;
    };
  }, [sitio]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!r) return <p className="mut pequeno sem-margem" role="status">A procurar…</p>;
  const usar = (x: Alternativa) => void fazer(async () => {
    const avisos = await (tapa ? taparEAcertar(m, clip.id, mau?.aos_ms ?? aPartirDe(projecto, clip), x.trecho, x.descricao) : trocarEAcertar(m, clip.id, x.trecho));
    if (avisos) aoTrocar?.([`${TROQUEI} «Desfazer» volta atrás.`, ...avisos]);
    return avisos;
  }, TROQUEI);
  return (
    <>
      <Resultado dito={aoTrocar && !dito?.mau ? null : dito} aFazer={aFazer} />
      {r.falta && <p className="mut pequeno sem-margem">{r.falta}</p>}
      <ul className="ia-planos">
        {r.planos.map((x) => {
          const b = projecto.brutos.find((y) => y.id === x.trecho.bruto_id);
          if (!b) return null;
          const eEste = visto?.bruto_id === b.id && visto.entrada_ms < x.trecho.fim_ms && visto.saida_ms > x.trecho.inicio_ms;
          return (
            <li key={`${b.id} ${x.trecho.inicio_ms}`} className="ia-plano ia-achado">
              <Foto b={b} ms={Math.round((x.trecho.inicio_ms + x.trecho.fim_ms) / 2)} />
              <span className="corte-pilha-curta">
                <span className="ia-descricao">{x.descricao || b.nome}</span>
                <span className="mut pequeno">{b.nome}, {duracao(x.trecho.inicio_ms)}</span>
                {x.nota && <span className="ia-nota">{x.nota}</span>}
                <span>{eEste ? <span className="ia-nota">Está neste sítio</span> : <Botao disabled={aFazer} onClick={() => usar(x)}>Usar este</Botao>}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

const TROQUEI = "Troquei a imagem.";
const decimas = (ms: number) => Math.round(ms / 100) / 10;

/** Outro bocado do mesmo ficheiro, com a mesma duração. Só se mexe quando se larga a barra. */
function OutroBocado({ clip, ...m }: Onde & { clip: Clip }) {
  const { projecto } = m;
  const { aFazer, dito, fazer } = useMudar();
  // Onde se pode andar decide-se ao abrir: largar a barra não a pode encolher debaixo da mão.
  const [guardados, setLimites] = useState(() => bocadosDoPlano(projecto, clip.id));
  const visto = ladosDoPlano(projecto, clip.id)?.visto;
  // Saiu deles sem ser pela barra (outro plano no lugar, ou «Desfazer»): são de outro sítio do ficheiro.
  const fora = visto && (visto.entrada_ms < guardados[0] || visto.entrada_ms > guardados[1]);
  const limites = fora ? bocadosDoPlano(projecto, clip.id) : guardados;
  if (fora) setLimites(limites);
  const b = projecto.brutos.find((x) => x.id === visto?.bruto_id);
  const [aVer, setAVer] = useState<number | null>(null);
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(espera.current), []);
  if (!visto || !b) return null;
  const agora = visto.entrada_ms;
  if (limites[1] - limites[0] < 100) return <p className="mut pequeno sem-margem">Este plano não tem para onde andar: o ficheiro acaba ali, ou o resto já está no vídeo.</p>;
  const largar = (ms: number) => {
    clearTimeout(espera.current);
    setAVer(null);
    if (ms / 1000 !== decimas(agora)) void fazer(() => deslizarEAcertar(m, clip.id, ms - agora), "Mudei o bocado.");
  };
  return (
    <>
      <span className="ia-achado">
        <Foto b={b} ms={aVer ?? agora} />
        <span className="corte-pilha-curta">
          <Cursor nome="Começa aos" min={Math.ceil(limites[0] / 100) / 10} max={Math.floor(limites[1] / 100) / 10} passo={0.1} neutro={decimas(agora)} valor={decimas(agora)} unidade=" s" parado={aFazer}
            aoVer={(s) => {
              // A imagem tira-se do ficheiro: espera-se que a mão pare.
              clearTimeout(espera.current);
              espera.current = setTimeout(() => setAVer(Math.round(s * 1000)), 200);
            }}
            aoLargar={(s) => largar(Math.round(s * 1000))} />
          <span className="mut pequeno">A imagem é a do princípio do bocado, que dura {(duracaoDoClip(clip) / 1000).toFixed(1).replace(".", ",")} s.</span>
        </span>
      </span>
      <Resultado dito={dito} aFazer={aFazer} />
    </>
  );
}

/** Profissional: o corte com o plano seguinte mais cedo ou mais tarde, sem o vídeo mudar de duração. */
export function CorteComOSeguinte({ projecto, edicao, clip }: NoMontar) {
  const [erro, setErro] = useState<string | null>(null);
  if (!clip) return null;
  const clips = clipsDeVideo(projecto);
  const seguinte = clips[clips.findIndex((c) => c.id === clip.id) + 1];
  if (!seguinte) return null;
  const [atras, frente] = folgaDoCorte(projecto, clip.id);
  const batidas = batidasNaLinha(projecto).map((b) => b.ms - seguinte.posicao_ms);
  const [antes, depois] = [batidas.filter((ms) => ms < -20 && ms >= -atras).pop(), batidas.find((ms) => ms > 20 && ms <= frente)];
  const mover = (ms: number) => {
    setErro(null);
    edicao.editar("Mover o corte", (p) => moverCorte(p, clip.id, ms)).catch((e) => setErro(`Não ficou feito: ${String(e)}`));
  };
  return (
    <section className="cartao corte-pilha" aria-label="Corte com o plano seguinte">
      <div className="corte-pilha-curta">
        <h2>Corte com o plano seguinte</h2>
        <span className="mut pequeno">Aos {duracao(seguinte.posicao_ms)}. Um plano estica o que o outro encolhe; o vídeo dura o mesmo.</span>
      </div>
      <div className="corte-linha">
        <Botao disabled={atras < 100} onClick={() => mover(-100)}>−0,1 s</Botao>
        <Botao disabled={frente < 100} onClick={() => mover(100)}>+0,1 s</Botao>
        {batidas.length > 0 && <Botao disabled={antes === undefined} onClick={() => antes !== undefined && mover(antes)}>Batida anterior</Botao>}
        {batidas.length > 0 && <Botao disabled={depois === undefined} onClick={() => depois !== undefined && mover(depois)}>Batida seguinte</Botao>}
      </div>
      {erro && <p className="corte-erro" role="alert">{erro}</p>}
    </section>
  );
}
