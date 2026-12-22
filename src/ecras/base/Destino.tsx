import { Botao, Cabecalho, Cartao } from "./componentes";
import { DESTINOS_EXEMPLO } from "./exemplo";
import { useNavegacao } from "./navegacao";
import type { Destino as TipoDestino } from "./tipos";

type Linha = { titulo: string; valor: (d: TipoDestino) => string };

const LINHAS: Linha[] = [
  { titulo: "Medidas", valor: (d) => (d.formatos ?? [d]).map((f) => `${f.largura}×${f.altura}`).join(" e ") },
  { titulo: "Proporção", valor: (d) => d.proporcao },
  { titulo: "Imagens por segundo", valor: (d) => d.imagensPorSegundo },
  { titulo: "Vídeo", valor: (d) => d.video },
  { titulo: "Áudio", valor: (d) => d.audio },
  { titulo: "Volume", valor: (d) => d.volume },
  { titulo: "Duração (para planear)", valor: (d) => d.duracaoMaxima },
  { titulo: "Zonas seguras", valor: (d) => d.zonasSeguras },
];

/**
 * «Para onde vai este vídeo»: o destino vem fechado do criativo no Hub; aqui só se confirma.
 * Mudar é excepção e a alteração volta à peça (precisa da ligação ao Hub — F3).
 */
export function Destino({ destinos = DESTINOS_EXEMPLO }: { destinos?: TipoDestino[] }) {
  const nav = useNavegacao();
  const peca = nav.peca;

  if (!peca) {
    return (
      <div className="ecra">
        <Cabecalho titulo="Para onde vai este vídeo" estadoHub={nav.ligacaoHub} />
        <Cartao>
          <p className="mut">Abre uma peça da fila para ver o destino que vem do criativo.</p>
          <div>
            <Botao variante="principal" onClick={() => nav.ir("inicio", null)}>
              Ir para a fila
            </Botao>
          </div>
        </Cartao>
      </div>
    );
  }

  const escolhidos = peca.destinos
    .map((id) => destinos.find((d) => d.id === id))
    .filter((d): d is TipoDestino => Boolean(d));
  const desconhecidos = peca.destinos.filter((id) => !destinos.some((d) => d.id === id));
  const formatos = new Set(escolhidos.flatMap((d) => (d.formatos ?? [d]).map((f) => `${f.largura}×${f.altura}`)));
  const umSoCorte = formatos.size <= 1;
  const primeiro = escolhidos[0];

  return (
    <div className="ecra">
      <Cabecalho
        sobre={`Novo corte · ${peca.tipo} · ${peca.titulo}`}
        titulo="Para onde vai este vídeo"
        estadoHub={nav.ligacaoHub}
      >
        <Botao onClick={() => nav.ir("inicio", null)}>Voltar à fila</Botao>
        <Botao variante="principal" grande onClick={() => nav.ir("corte", peca)}>
          {escolhidos.length ? "Confirmar e começar o corte" : "Começar o corte"}
        </Botao>
      </Cabecalho>
      <p className="mut sem-margem">
        {escolhidos.length
          ? "Vem fechado do criativo no Hub. Só confirmas; mudar é excepção e a alteração volta à peça."
          : "A peça não diz no Hub para onde vai. O corte começa em Reels (1080×1920); podes mudar no topo do Corte."}
      </p>

      <div className="destino-grelha">
        <section className="destino-lista" aria-label="Destinos">
          <h2>
            Destinos <span className="mut normal">· {escolhidos.length}, definidos no criativo</span>
          </h2>
          <div className="bloco-chip linha">
            <span className="cresce mut pequeno">Precisa de outro destino?</span>
            <Botao disabled title="Precisa da ligação ao Hub: a alteração volta à peça">
              Mudar (excepção)
            </Botao>
          </div>
          <div className="destino-cartoes">
            {escolhidos.map((d) => (
              <div key={d.id} className="destino-cartao">
                <span className="visto" aria-hidden="true">
                  ✓
                </span>
                <span className="forte">{d.nome}</span>
                <span className="mut pequeno">
                  {d.proporcao} · {d.largura}×{d.altura}
                </span>
              </div>
            ))}
          </div>
          {desconhecidos.length > 0 && (
            <div className="aviso-erro" role="alert">
              A peça pede destinos que a tabela não conhece: {desconhecidos.join(", ")}. Confirmar no Hub.
            </div>
          )}
        </section>

        {primeiro && <Cartao titulo="O que fica fixado" className="destino-fixado">
          <div className="destino-resumo">
            <div className="bloco-chip cresce">
              <div className="mut pequeno forte">Sequência de trabalho</div>
              <div className="forte maior">
                {primeiro.largura}×{primeiro.altura} · {primeiro.proporcao}
              </div>
              <div className="mut pequeno">
                {umSoCorte
                  ? escolhidos.length > 1
                    ? `Os ${escolhidos.length} destinos partilham o mesmo formato: um só corte.`
                    : "Um destino, um corte."
                  : `Sai em ${formatos.size} formatos (${[...formatos].join(", ")}): cada um do mesmo corte, reenquadrado.`}
              </div>
            </div>
          </div>
          <div className="tabela-rolar">
            <table className="tabela">
              <thead>
                <tr>
                  <th scope="col" />
                  {escolhidos.map((d) => (
                    <th key={d.id} scope="col">
                      {d.nome}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {LINHAS.map((l) => (
                  <tr key={l.titulo}>
                    <th scope="row">{l.titulo}</th>
                    {escolhidos.map((d) => (
                      <td key={d.id}>{l.valor(d)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="nota-rodape">
            A tabela dos destinos vive no Hub: quando uma rede muda as regras, muda-se lá uma vez e todos os cortes
            passam a sair certos. As durações são para planear: as redes mudam-nas, e o editor avisa (sem impedir)
            quando o vídeo sai da faixa.
          </div>
        </Cartao>}
      </div>
    </div>
  );
}
