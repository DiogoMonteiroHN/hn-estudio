import { Botao, Cabecalho, Cartao, textoPrazo, textoTempo } from "./componentes";
import { BRUTOS_EXEMPLO, FILA_EXEMPLO } from "./exemplo";
import { useNavegacao } from "./navegacao";
import { HUB_NO_NAVEGADOR } from "../inicio/hub";
import { NOME_ESTADO, type BrutoImportado, type PecaNaFila } from "./tipos";

function saudacao(agora = new Date()): string {
  const h = agora.getHours();
  if (h < 12) return "Bom dia";
  if (h < 20) return "Boa tarde";
  return "Boa noite";
}

/**
 * Início: a fila de peças por prazo. Até a F3 ligar ao Hub, mostra dados de exemplo
 * (`fila`/`brutos` permitem à F3 passar os reais sem mexer neste ecrã).
 */
export function Inicio({
  fila = FILA_EXEMPLO,
  brutos = BRUTOS_EXEMPLO,
  exemplo = fila === FILA_EXEMPLO,
}: {
  fila?: PecaNaFila[];
  brutos?: BrutoImportado[];
  exemplo?: boolean;
}) {
  const nav = useNavegacao();
  // Por prazo; as peças sem prazo vão para o fim.
  const ordenada = [...fila].sort((a, b) => {
    if (!a.prazo || !b.prazo) return Number(!a.prazo) - Number(!b.prazo);
    return a.prazo.localeCompare(b.prazo);
  });
  const primeira = ordenada.find((p) => p.estado !== "aprovado" && p.estado !== "por_filmar");

  const faltaFilmar = ordenada.flatMap((p) => p.faltaFilmar.map((f) => ({ peca: p, ...f })));
  const notas = ordenada.flatMap((p) => p.notas.map((n) => ({ peca: p, ...n })));

  return (
    <div className="ecra">
      <Cabecalho sobre={saudacao()} titulo="A tua fila de hoje" estadoHub={nav.ligacaoHub}>
        <a className="botao botao-secundario" href={`${HUB_NO_NAVEGADOR}/marketing`} target="_blank" rel="noreferrer">
          Abrir o Hub
        </a>
      </Cabecalho>

      {exemplo && (
        <div className="aviso-exemplo" role="note">
          Dados de exemplo — a fila verdadeira chega quando o editor estiver ligado ao Hub.
        </div>
      )}

      <div className="inicio-grelha">
        <Cartao titulo="A minha fila" contagem={`${ordenada.length} peças, por prazo`} className="inicio-fila">
          <div className="fila">
            {ordenada.map((peca) => {
              const prazo = textoPrazo(peca.prazo);
              const destaque = peca === primeira;
              return (
                <div key={peca.id} className={`fila-item ${destaque ? "destaque" : ""}`}>
                  <div className="fila-miniatura" aria-hidden="true" />
                  <div className="fila-texto">
                    <div className="forte grande">
                      {peca.tipo} · {peca.titulo}
                    </div>
                    <div className="mut pequeno">{peca.resumo}</div>
                  </div>
                  <span className="chip">{NOME_ESTADO[peca.estado]}</span>
                  <span className={`fila-prazo tom-${prazo.tom}`}>{prazo.texto}</span>
                  <Botao variante={destaque ? "principal" : "secundario"} onClick={() => nav.ir("destino", peca)}>
                    Abrir
                  </Botao>
                </div>
              );
            })}
          </div>
          <div className="mut pequeno rodape">
            Vem do «Hoje» do Hub. «Abrir» carrega o projecto onde ficou; os brutos originais estão no disco externo.
          </div>
        </Cartao>

        <div className="inicio-lado">
          <Cartao titulo="Falta filmar" contagem={faltaFilmar.length}>
            {faltaFilmar.length === 0 && <div className="mut pequeno">Nada em falta.</div>}
            {faltaFilmar.map((f, i) => (
              <div key={i} className="bloco-chip">
                <div className="forte">
                  {f.peca.titulo} · {f.cena}
                </div>
                <div className="mut pequeno">{f.motivo}</div>
              </div>
            ))}
          </Cartao>

          <Cartao titulo="Notas por resolver" contagem={notas.length}>
            {notas.length === 0 && <div className="mut pequeno">Sem notas.</div>}
            {notas.map((n, i) => (
              <div key={i} className="nota">
                {n.tempo !== undefined && <span className="mono nota-tempo">{textoTempo(n.tempo)}</span>}
                <span className="pequeno">
                  {n.peca.titulo} · {n.texto}
                  {n.autor ? ` (${n.autor})` : ""}
                </span>
              </div>
            ))}
          </Cartao>

          <Cartao titulo="Brutos importados">
            {brutos.length === 0 && <div className="mut pequeno">Nenhum ainda.</div>}
            {brutos.map((b, i) => (
              <div key={i} className="linha-bruto pequeno">
                <span className="ponto ok" />
                <span className="cresce">{b.descricao}</span>
                <span className="mut">{b.detalhe}</span>
              </div>
            ))}
          </Cartao>
        </div>
      </div>
    </div>
  );
}
