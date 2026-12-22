// Ritmo · A música da peça e os cortes: conta as batidas quando se escolhe uma música, leva os cortes até elas e
// mostra-as por baixo da linha do tempo. As contas estão em ritmo.ts e, no Rust, em src-tauri/src/ritmo/.
import { memo, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { Botao, Cartao, Interruptor } from "../base/componentes";
import { clipsDeVideo } from "../corte/edicao";
import { alterarProjecto, type Projecto, type Ritmo } from "../corte/projecto";
import { cursorDoVisor } from "../corte/visorEventos";
import type { NoMontar } from "../montar/contexto";
import { porMusica } from "../corte/Musica";
import { bibliotecaLer, receitasLer, ritmoContar } from "./api";
import { propostaPara } from "./objectivos";
import { batidasNaLinha, contadas, cortesDaLinha, dobro, forteAqui, metade, musicaDe, NA_BATIDA_MS, primeiraForte, QUEM_MANDA } from "./ritmo";
import "./ritmo.css";

// O que se está a contar e o que correu mal, por projecto. Fora dos componentes: o separador Som pode estar fechado.
interface Estado {
  aContar: string | null;
  erro: { caminho: string; mensagem: string } | null;
  /** Porque é que alguns cortes não foram para a batida. */
  ficaram: string[];
}
/** O volume com que uma música entra (modelo.rs): só se muda se ninguém lhe mexeu. */
const VOLUME_DE_ORIGEM = -10;
const PARADO: Estado = { aContar: null, erro: null, ficaram: [] };
const estados = new Map<string, Estado>();
const ouvintes = new Set<() => void>();
const mudarEstado = (id: string, m: Partial<Estado>) => {
  estados.set(id, { ...(estados.get(id) ?? PARADO), ...m });
  ouvintes.forEach((f) => f());
};
const ouvir = (f: () => void) => {
  ouvintes.add(f);
  return () => void ouvintes.delete(f);
};
const useEstado = (id: string) => useSyncExternalStore(ouvir, () => estados.get(id) ?? PARADO);

const SEM_BATIDAS: Pick<Ritmo, "ficheiro" | "bpm" | "batidas_ms" | "fortes_ms"> = { ficheiro: null, bpm: null, batidas_ms: [], fortes_ms: [] };

/**
 * Não mostra nada. Vive na coluna da IA, que está sempre montada (a linha do tempo esconde-se com a escolha da música
 * aberta): quando a música muda, conta as batidas e volta a encaixar os cortes.
 * Num projecto já cortado que se abre com música mas sem batidas (feito antes disto existir), só conta: os cortes ficam.
 */
export function SeguirAMusica({ projecto, caminho: ficheiro, edicao }: NoMontar) {
  const { id } = projecto;
  const musica = musicaDe(projecto);
  const caminho = musica?.caminho ?? null;
  const porContar = caminho !== null && !contadas(projecto);
  const { erro } = useEstado(id);
  const falhou = erro?.caminho === caminho;
  const aoAbrir = useRef({ caminho, cortado: clipsDeVideo(projecto).length > 0 });
  const { encaixar } = edicao;

  useEffect(() => {
    if (!porContar || falhou || !caminho || estados.get(id)?.aContar === caminho) return;
    mudarEstado(id, { aContar: caminho, erro: null, ficaram: [] });
    const soContar = aoAbrir.current.caminho === caminho && aoAbrir.current.cortado;
    ritmoContar(caminho)
      .then(async ({ onda: _, ...c }) => {
        // O que se sabe da origem dela; sem nada guardado, vale o que a receita trouxe.
        const item = (await bibliotecaLer().catch(() => [])).find((x) => x.caminho === caminho);
        // A contagem guarda-se à parte dos cortes: desfazer os cortes não a deita fora. Pelo ficheiro, porque entretanto
        // pode ter-se saído do Montar. Se se escolheu outra música, esta contagem já não serve.
        let ligar = false;
        // A receita escolhida (ou, sem nenhuma, a deste objectivo) pode dizer que não se corta nas batidas, e a que volume fica.
        const receitas = await receitasLer().catch(() => []);
        const p = await alterarProjecto(ficheiro, id, (p) => {
          if (musicaDe(p)?.caminho !== caminho) return p;
          const primeira = p.ritmo.ficheiro === null;
          const r = receitas.find((x) => x.id === (p.ritmo.receita_id ?? propostaPara(p)?.receita));
          ligar = !soContar && (primeira ? r?.encaixar !== false : p.ritmo.encaixar);
          const m = musicaDe(p);
          if (!soContar && primeira && m && r?.volume_db != null && m.volume_db === VOLUME_DE_ORIGEM) p = porMusica(p, { ...m, volume_db: r.volume_db });
          const de = { origem: item?.origem ?? p.ritmo.origem, licenca: item?.licenca ?? p.ritmo.licenca };
          return { ...p, ritmo: { ...p.ritmo, ...c, ...de, ficheiro: caminho } };
        });
        if (!p || !ligar) return { ficaram: [] };
        return encaixar("Cortes com a música", false, (p) => ({ ...p, ritmo: { ...p.ritmo, encaixar: true } }));
      })
      .then((e) => mudarEstado(id, { ficaram: e.ficaram }))
      .catch((e) => mudarEstado(id, { erro: { caminho, mensagem: String(e) } }))
      .finally(() => {
        if (estados.get(id)?.aContar === caminho) mudarEstado(id, { aContar: null });
      });
  }, [id, ficheiro, caminho, porContar, falhou, encaixar]);

  // Tirou-se a música: os cortes voltam ao que eram.
  const semMusica = caminho === null && projecto.ritmo.ficheiro !== null;
  useEffect(() => {
    if (!semMusica) return;
    aoAbrir.current.caminho = null; // a próxima música, mesmo que seja a mesma, já é uma escolha
    mudarEstado(id, { ficaram: [], erro: null });
    encaixar(null, false, (p) => (musicaDe(p) ? p : { ...p, ritmo: { ...p.ritmo, ...SEM_BATIDAS } })).catch(() => undefined);
  }, [id, semMusica, encaixar]);

  return null;
}

/** Por baixo da linha do tempo: quantos cortes estão na batida, e porque é que os outros não. */
export function ResumoDosCortes({ projecto }: NoMontar) {
  const { ficaram } = useEstado(projecto.id);
  if (!projecto.ritmo.encaixar || !contadas(projecto) || projecto.ritmo.batidas_ms.length === 0) return null;
  const cortes = cortesNaBatida(projecto);
  if (cortes.todos === 0) return null;
  return (
    <p className="mut pequeno ritmo-resumo">
      {cortes.certos} de {cortes.todos} cortes {cortes.certos === 1 ? "cai na batida: é o traço rosa" : "caem na batida: são os traços rosa"}. {ficaram.join(" ")}
    </p>
  );
}

function cortesNaBatida(p: Projecto) {
  const batidas = batidasNaLinha(p);
  const cortes = cortesDaLinha(p);
  return { todos: cortes.length, certos: cortes.filter((c) => batidas.some((b) => Math.abs(b.ms - c) <= NA_BATIDA_MS)).length };
}

/** As batidas por baixo dos planos, dentro do mesmo rolo (acompanham o aumento). */
export function PistaDasBatidas({ projecto, total, largura }: { projecto: Projecto; total: number; largura: string }) {
  const { linha_do_tempo, ritmo } = projecto;
  const batidas = useMemo(() => batidasNaLinha(projecto), [linha_do_tempo, ritmo]); // eslint-disable-line react-hooks/exhaustive-deps
  if (batidas.length === 0) return null;
  const certos = batidas.filter((b) => b.corte).length;
  return (
    <div className="ritmo-pista" style={{ width: largura }} role="img" aria-label={`Batidas da música: ${batidas.length}, com ${certos} cortes em cima`}>
      <Tracos batidas={batidas} total={total} />
    </div>
  );
}
const Tracos = memo(function Tracos({ batidas, total }: { batidas: ReturnType<typeof batidasNaLinha>; total: number }) {
  return (
    <>
      {batidas.map((b) => (
        <i key={b.ms} className={b.corte ? "corte" : b.forte ? "forte" : ""} style={{ left: `${Math.min(100, (b.ms / total) * 100)}%` }} />
      ))}
    </>
  );
});

/** Separador Som: quem manda nos cortes, e acertar a contagem quando ela se engana. */
export function CortesComAMusica({ projecto, edicao }: NoMontar) {
  const { ritmo } = projecto;
  const { aContar, erro } = useEstado(projecto.id);
  const musica = musicaDe(projecto);
  if (!musica) return null;

  const mudar = (nome: string, f: (r: Ritmo) => Ritmo, aPedido = false) =>
    void edicao
      .encaixar(nome, aPedido, (p) => ({ ...p, ritmo: f(p.ritmo) }))
      .then((e) => mudarEstado(projecto.id, { ficaram: e.ficaram }))
      .catch((e) => mudarEstado(projecto.id, { ficaram: [`Não ficou feito: ${String(e)}`] }));
  const editada = projecto.linha_do_tempo.editada_a_mao;
  const inicio = musica.inicio_no_ficheiro_ms;
  const forte = primeiraForte(ritmo);

  const comecarNaForte = (ms: number) =>
    void edicao
      .encaixar("Começar na batida", false, (p) => ({
        ...p,
        linha_do_tempo: {
          ...p.linha_do_tempo,
          faixas: p.linha_do_tempo.faixas.map((f) => (f.musica ? { ...f, musica: { ...f.musica, inicio_no_ficheiro_ms: ms } } : f)),
        },
      }))
      .then((e) => mudarEstado(projecto.id, { ficaram: e.ficaram }))
      .catch(() => undefined);

  if (aContar === musica.caminho) {
    return <Cartao titulo="Cortes com a música"><p className="mut" role="status">A contar as batidas de «{musica.nome}»…</p></Cartao>;
  }
  if (erro?.caminho === musica.caminho) {
    return (
      <Cartao titulo="Cortes com a música">
        <div className="corte-pilha">
          <p className="corte-erro">Não contei as batidas: {erro.mensagem}.</p>
          <Botao onClick={() => mudarEstado(projecto.id, { erro: null })}>Tentar outra vez</Botao>
        </div>
      </Cartao>
    );
  }
  if (ritmo.batidas_ms.length === 0) {
    return (
      <Cartao titulo="Cortes com a música">
        <p className="mut">Esta música não tem uma batida que se siga. Os cortes ficam pela voz.</p>
      </Cartao>
    );
  }
  return (
    <Cartao titulo="Cortes com a música" contagem={`${String(ritmo.bpm ?? "?").replace(".", ",")} batidas por minuto`}>
      <div className="corte-pilha">
        <Interruptor
          ligado={ritmo.encaixar}
          onMudar={(encaixar) => mudar(encaixar ? "Cortes com a música" : "Cortes sem a música", (r) => ({ ...r, encaixar }))}
          titulo="Cortar nas batidas"
          detalhe="só se mexe no silêncio: nenhuma palavra fica a meio"
        />
        {ritmo.encaixar && <p className="mut">{QUEM_MANDA.find((q) => q.id === ritmo.manda)?.explica} Muda-se em «Mudar», na música.</p>}
        {editada && ritmo.encaixar && (
          <div className="corte-aviso">
            <p>Editaste os cortes à mão, por isso não lhes mexo sozinho.</p>
            <Botao onClick={() => mudar("Acertar com a música", (r) => r, true)}>Acertar na mesma</Botao>
          </div>
        )}
        {forte !== null && (
          <div className="corte-linha">
            {inicio !== forte && <Botao onClick={() => comecarNaForte(forte)}>Começar na primeira batida forte</Botao>}
            {inicio !== 0 && <Botao onClick={() => comecarNaForte(0)}>Tocar desde o início</Botao>}
          </div>
        )}
        <details className="corte-definicoes">
          <summary>A batida está enganada?</summary>
          <div className="corte-linha">
            <Botao onClick={() => mudar("Metade das batidas", metade)} title="Está a contar batidas a mais">Metade</Botao>
            <Botao onClick={() => mudar("Dobro das batidas", dobro)} title="Está a contar batidas a menos">Dobro</Botao>
            <Botao
              title="A batida mais perto do cursor do visor passa a ser a forte"
              onClick={() => {
                const c = cursorDoVisor();
                if (c && c.na_linha && c.projecto_id === projecto.id) mudar("A forte é aqui", (r) => forteAqui(r, c.t_ms + inicio));
              }}
            >
              A forte é aqui
            </Botao>
          </div>
          <p className="mut">Põe o visor em cima da batida forte e carrega em «A forte é aqui».</p>
        </details>
      </div>
    </Cartao>
  );
}
