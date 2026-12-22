// F2 · Separador Som, em Simples: limpar o ruído, realçar a voz, volume da voz e da música. Só filtros do ffmpeg
// (src-tauri/src/corte/som.rs), tudo desligado por omissão.
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Botao, Cartao, Interruptor } from "../base/componentes";
import { Musica, Regua } from "../corte/Musica";
import type { Limpeza, Projecto, Som } from "../corte/projecto";
import type { NoMontar } from "../montar/contexto";

const LIMPEZAS: { id: Limpeza; nome: string }[] = [
  { id: "nao", nome: "Não" },
  { id: "pouco", nome: "Pouco" },
  { id: "muito", nome: "Muito" },
];

const SEM_BRUTOS = <Cartao titulo="Som"><p className="mut">Importa primeiro os brutos, no separador Plano.</p></Cartao>;

export const SomDaVozNoSom = ({ projecto, alterar }: NoMontar) =>
  projecto.brutos.length > 0 ? <SomDaVoz projecto={projecto} alterar={alterar} /> : SEM_BRUTOS;

/** Também sem brutos: a música pode escolher-se primeiro. */
export const MusicaNoSom = ({ projecto, alterar }: NoMontar) => <Musica projecto={projecto} alterar={alterar} />;

/** Só se realça e a sala está perto da voz: o realce levanta também o ruído (som.rs). Sem medida, não se avisa. */
function useSalaRuidosa(projecto: Projecto): boolean {
  const { brutos, linha_do_tempo, som } = projecto;
  const medir = som.realcar && som.limpar === "nao";
  const usados = useMemo(() => {
    const ids = new Set(linha_do_tempo.faixas.filter((f) => f.tipo === "video" && !f.mudo).flatMap((f) => f.clips.map((c) => c.bruto_id)));
    return ids.size > 0 ? brutos.filter((b) => ids.has(b.id)) : brutos; // ainda sem cortes: o visor toca-os todos
  }, [brutos, linha_do_tempo]);
  const [ruidosa, setRuidosa] = useState(false);
  useEffect(() => {
    setRuidosa(false);
    if (!medir) return;
    let vivo = true;
    invoke<boolean>("som_sala_ruidosa", { brutos: usados })
      .then((r) => vivo && setRuidosa(r))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [medir, usados]);
  return medir && ruidosa;
}

function SomDaVoz({ projecto, alterar }: { projecto: Projecto; alterar: (f: (p: Projecto) => Projecto) => void }) {
  const { som } = projecto;
  const mudar = (m: Partial<Som>) => alterar((p) => ({ ...p, som: { ...p.som, ...m } }));
  const ruidosa = useSalaRuidosa(projecto);
  const comMusica = projecto.linha_do_tempo.faixas.some((f) => f.tipo === "audio" && !f.mudo && f.musica);
  return (
    <Cartao titulo="Limpar o som">
      <div className="corte-pilha">
        <div className="corte-linha corte-entre">
          <div className="corte-pilha-curta">
            <span className="forte">Limpar o ruído</span>
            <span className="mut pequeno">tira o ruído de fundo</span>
          </div>
          <div className="corte-linha" role="group" aria-label="Limpar o ruído">
            {LIMPEZAS.map((l) => (
              <Botao key={l.id} className="visor-liga" aria-pressed={som.limpar === l.id} onClick={() => mudar({ limpar: l.id })}>
                {l.nome}
              </Botao>
            ))}
          </div>
        </div>
        <Interruptor
          ligado={som.realcar}
          onMudar={(realcar) => mudar({ realcar })}
          titulo="Realçar a voz"
          detalhe="mais clara, e as frases com volumes mais próximos"
        />
        <Interruptor
          ligado={som.ambiente}
          onMudar={(ambiente) => mudar({ ambiente })}
          titulo="Ligar os planos"
          detalhe="o som da sala continua de um plano para o outro, e os cortes notam-se menos"
        />
        {ruidosa && (
          <p className="corte-aviso" role="status">
            Há ruído perto da voz, e realçar também o levanta. Experimenta «Limpar o ruído».
          </p>
        )}
        {comMusica ? (
          <Regua
            rotulo="Volume da voz"
            valor={som.voz_db}
            min={-6}
            max={6}
            passo={1}
            texto={(v) => (v === 0 ? "como está" : `${Math.abs(v)} dB ${v > 0 ? "mais alta" : "mais baixa"} em relação à música`)}
            onMudar={(voz_db) => mudar({ voz_db })}
          />
        ) : (
          <p className="mut pequeno">
            O volume da voz ajusta-se em relação à música. Sem música, o vídeo sai sempre no volume certo para o destino.
          </p>
        )}
      </div>
    </Cartao>
  );
}
