// Ritmo · Som · O som de todas as transições do vídeo de uma vez. Só aparece se as houver.
import { Cartao, Interruptor } from "../base/componentes";
import { Regua } from "../corte/Musica";
import type { Transicao } from "../corte/projecto";
import type { NoMontar } from "../montar/contexto";

export function SomDasTransicoes({ projecto, alterar }: NoMontar) {
  const { transicoes } = projecto.imagem;
  if (transicoes.length === 0) return null;
  const mudar = (som: Partial<Transicao["som"]>) =>
    alterar((p) => ({ ...p, imagem: { ...p.imagem, transicoes: p.imagem.transicoes.map((t) => ({ ...t, som: { ...t.som, ...som } })) } }));
  const ligado = transicoes.some((t) => t.som.ligado);
  const volumes = [...new Set(transicoes.map((t) => t.som.volume_db))];
  return (
    <Cartao titulo="Som das transições">
      <div className="corte-pilha">
        <Interruptor ligado={ligado} onMudar={(x) => mudar({ ligado: x })} titulo="Pôr som nas transições" detalhe="baixa sozinho quando alguém fala" />
        {ligado && (
          <Regua
            rotulo="Volume"
            valor={volumes.length === 1 ? volumes[0] : 0}
            min={-24}
            max={6}
            passo={1}
            texto={(v) => (volumes.length > 1 ? "diferente em cada uma" : v === 0 ? "o certo para este vídeo" : `${Math.abs(v)} dB ${v > 0 ? "mais alto" : "mais baixo"}`)}
            onMudar={(volume_db) => mudar({ volume_db })}
          />
        )}
      </div>
    </Cartao>
  );
}
