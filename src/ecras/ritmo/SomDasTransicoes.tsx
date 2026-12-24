// Ritmo · Som · Os sons que o editor junta ao vídeo: os das transições, e os próprios de um vídeo de publicidade (a luz, a gama e o
// logótipo). Só aparece se houver uns ou outros. Tudo entra no «Desfazer».
import { useEffect, useState } from "react";
import { Cartao, Interruptor } from "../base/componentes";
import { Regua } from "../corte/Musica";
import type { Momentos, Projecto, Transicao } from "../corte/projecto";
import { ePublicidade } from "../imagem/acabamento";
import type { NoMontar } from "../montar/contexto";
import { ritmoMomentos, type OndeSoa } from "./api";
import { chaveDosMomentos, comMomentos, DESLIGADO, QUAIS } from "./momentos";
import { useRascunho } from "./rascunho";

type Som = Transicao["som"];

export function SomDasTransicoes(props: NoMontar) {
  const { projecto } = props;
  const transicoes = projecto.imagem.transicoes.length > 0;
  const publicidade = ePublicidade(projecto);
  if (!transicoes && !publicidade) return null;
  return (
    <Cartao titulo={publicidade ? "Sons do vídeo" : "Som das transições"}>
      <div className="corte-pilha">
        {publicidade && <SonsDaPublicidade {...props} />}
        {transicoes && <Transicoes {...props} />}
      </div>
    </Cartao>
  );
}

const textoDoVolume = (v: number) => (v === 0 ? "o certo para este vídeo" : `${Math.abs(v)} dB ${v > 0 ? "mais alto" : "mais baixo"}`);

/** Ligar e dar o volume a um som. A régua só guarda quando a mão pára. */
function LinhaDoSom(o: { id: string; titulo: string; detalhe: string; som: Som; varios?: boolean; guardar: (que: string, m: Partial<Som>) => void }) {
  const { valor, mudar } = useRascunho(o.id, o.som.volume_db, (_, volume_db) => o.guardar("volume", { volume_db }));
  return (
    <>
      <Interruptor ligado={o.som.ligado} onMudar={(ligado) => o.guardar(ligado ? "ligar" : "desligar", { ligado })} titulo={o.titulo} detalhe={o.detalhe} />
      {o.som.ligado && <Regua rotulo="Volume" valor={valor} min={-24} max={6} passo={1} texto={(v) => (o.varios && v === o.som.volume_db ? "diferente em cada uma" : textoDoVolume(v))} onMudar={mudar} />}
    </>
  );
}

function Transicoes({ projecto, edicao }: NoMontar) {
  const { transicoes } = projecto.imagem;
  const volumes = [...new Set(transicoes.map((t) => t.som.volume_db))];
  return (
    <LinhaDoSom
      id="transicoes"
      titulo="Pôr som nas transições"
      detalhe="baixa sozinho quando alguém fala"
      som={{ ligado: transicoes.some((t) => t.som.ligado), volume_db: volumes.length === 1 ? volumes[0] : 0 }}
      varios={volumes.length > 1}
      guardar={(que, m) =>
        void edicao
          .editar(`Som das transições: ${que}`, (p) => ({ ...p, imagem: { ...p.imagem, transicoes: p.imagem.transicoes.map((t) => ({ ...t, som: { ...t.som, ...m } })) } }))
          .catch(() => undefined)
      }
    />
  );
}

const segundos = (ms: number) => ms === 0 ? "logo no princípio" : `aos ${(ms / 1000).toFixed(1).replace(".", ",")} s`;

function SonsDaPublicidade({ projecto, edicao }: NoMontar) {
  const { momentos } = projecto.som;
  const onde = useOndeSoa(projecto);
  const guardar = (nome: string, m: (p: Projecto) => Partial<Momentos>) => void edicao.editar(nome, (p) => comMomentos(p, m(p))).catch(() => undefined);
  /** Quando soa, ou porque é que não se ouve. */
  const detalhe = (x: OndeSoa[keyof OndeSoa] | undefined, sem: string) => (!x ? sem : x.ms === null ? `não se ouve: ${x.porque}` : segundos(x.ms));
  return (
    <>
      {QUAIS.map(({ id, nome }) => (
        <LinhaDoSom
          key={id}
          id={id}
          titulo={nome}
          detalhe={detalhe(onde?.[id], "um som discreto nesse momento")}
          som={momentos?.[id] ?? DESLIGADO}
          guardar={(que, m) => guardar(`Som, ${nome.toLowerCase()}: ${que}`, (p) => ({ [id]: { ...(p.som.momentos?.[id] ?? DESLIGADO), ...m } }))}
        />
      ))}
      <Interruptor
        ligado={momentos?.fecho_da_musica ?? false}
        onMudar={(fecho_da_musica) => guardar(fecho_da_musica ? "A música acaba no logótipo" : "A música vai até ao fim", () => ({ fecho_da_musica }))}
        titulo="A música acaba no logótipo"
        detalhe={onde?.fecho_da_musica.ms != null ? `numa batida, ${segundos(onde.fecho_da_musica.ms)}, e depois fica o silêncio` : detalhe(onde?.fecho_da_musica, "numa batida, e depois fica o silêncio")}
      />
    </>
  );
}

/** Onde cai cada som neste vídeo. Pergunta-se ao Rust, que é quem o decide, sempre que os planos ou a música mudam. */
function useOndeSoa(projecto: Projecto): OndeSoa | null {
  const [onde, setOnde] = useState<OndeSoa | null>(null);
  const { linha_do_tempo, brutos, corte } = projecto;
  // Antes de os ligar também se diz onde ficariam: a chave é a mesma com eles ligados ou não.
  const chave = chaveDosMomentos(comMomentos(projecto, {}));
  useEffect(() => {
    let vivo = true;
    const espera = setTimeout(() => {
      ritmoMomentos(projecto).then((x) => vivo && setOnde(x)).catch(() => undefined);
    }, 300);
    return () => {
      vivo = false;
      clearTimeout(espera);
    };
  }, [linha_do_tempo, brutos, corte.transcricoes, chave]); // eslint-disable-line react-hooks/exhaustive-deps
  return onde;
}
