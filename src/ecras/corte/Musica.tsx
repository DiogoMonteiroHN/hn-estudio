// F2 · Música da peça: um ficheiro do computador, com volume, entrada e saída suaves, que baixa debaixo da voz.
// Vive na faixa de áudio «m1» da linha do tempo (projecto.ts · Musica); a mistura é de src-tauri/src/corte/musica.rs.
import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Botao, Cartao } from "../base/componentes";
import { duracao, ficheirosExistem, testeGanchos } from "./api";
import { mudarDeMusica } from "../ritmo/Batidas";
import { entrarComAMusica } from "../ritmo/contar";
import { semMusicaNenhuma } from "../ritmo/musicaNova";
import type { NoMontar } from "../montar/contexto";
import { comMudo, faixaDaMusica, mudarMusica } from "./musicaDaPeca";
import type { Musica as DadosDaMusica } from "./projecto";

export const EXTENSOES = ["mp3", "wav", "m4a", "aac", "flac", "ogg", "aif", "aiff"];

/** Trocar de música faz-se onde ela se escolheu: em «Escolhe o estilo e a música» (ecras/ritmo). */
const ABRIR_ESCOLHA = "hn:escolher-musica";
/** Pediu-se antes de ela estar no ecrã (a vista de um clique só a mostra em «Editar»): abre-se assim que lá estiver. */
let porAbrir = false;
export const abrirEscolha = () => {
  porAbrir = true;
  window.dispatchEvent(new Event(ABRIR_ESCOLHA));
};
export function useAoAbrirEscolha(f: () => void) {
  useEffect(() => {
    const abrir = () => {
      porAbrir = false;
      f();
    };
    if (porAbrir) abrir();
    window.addEventListener(ABRIR_ESCOLHA, abrir);
    return () => window.removeEventListener(ABRIR_ESCOLHA, abrir);
  }, [f]);
}

/** Som · Profissional: como a música entra e sai. O quanto baixa debaixo da voz está em ecras/ritmo/SomProfissional. */
export function MusicaPormenores({ projecto, alterar }: NoMontar) {
  const musica = faixaDaMusica(projecto)?.musica;
  if (!musica) return null;
  const mudar = (m: Partial<DadosDaMusica>) => alterar((p) => mudarMusica(p, m));
  return (
    <Cartao titulo="Entrada e saída da música">
      <div className="corte-linha">
          <Regua rotulo="Entrada suave" valor={musica.entrada_ms / 1000} min={0} max={5} passo={0.5} texto={segundos} onMudar={(s) => mudar({ entrada_ms: Math.round(s * 1000) })} />
          <Regua rotulo="Saída suave" valor={musica.saida_ms / 1000} min={0} max={5} passo={0.5} texto={segundos} onMudar={(s) => mudar({ saida_ms: Math.round(s * 1000) })} />
      </div>
    </Cartao>
  );
}

export function Musica({ projecto, caminho: ficheiro, alterar, edicao }: NoMontar) {
  const faixa = faixaDaMusica(projecto);
  const musica = faixa?.musica ?? null;
  const [erro, setErro] = useState<string | null>(null);
  const [aLer, setALer] = useState(false);
  const [emFalta, setEmFalta] = useState(false);

  const caminho = musica?.caminho;
  useEffect(() => {
    let vivo = true;
    setEmFalta(false);
    if (caminho) {
      ficheirosExistem([caminho])
        .then(([existe]) => vivo && setEmFalta(!existe))
        .catch(() => {});
    }
    return () => {
      vivo = false;
    };
  }, [caminho]);

  const escolher = async () => {
    setErro(null);
    try {
      const gancho = (await testeGanchos()).musica?.split("|")[0]; // só nos testes automáticos
      const c = gancho ?? (await open({ multiple: false, filters: [{ name: "Música", extensions: EXTENSOES }] }));
      if (typeof c !== "string") return;
      setALer(true);
      await mudarDeMusica(edicao, projecto.id, c);
    } catch (e) {
      setErro(String(e));
    } finally {
      setALer(false);
    }
  };

  const mudar = (m: Partial<DadosDaMusica>) => alterar((p) => mudarMusica(p, m));
  const tirar = () => void edicao.encaixar("Tirar a música", false, semMusicaNenhuma).catch((e) => setErro(String(e)));
  const mudo = () => {
    alterar((p) => comMudo(p, !faixaDaMusica(p)?.mudo));
    // Calada, ficou onde estava enquanto se mexeu no vídeo.
    if (faixa?.mudo && projecto.ritmo.inicio_por === "montagem") void entrarComAMusica(ficheiro, projecto.id, edicao, false).catch(() => undefined);
  };

  return (
    <Cartao titulo="Música">
      <div className="corte-pilha">
        {!musica ? (
          <div className="corte-linha corte-entre">
            <span className="mut">Escolhe um ficheiro do computador. A música baixa sozinha quando há voz.</span>
            <Botao onClick={escolher} disabled={aLer}>
              {aLer ? "A ler…" : "Escolher música"}
            </Botao>
          </div>
        ) : (
          <>
            <div className="corte-linha corte-entre">
              <div className="corte-pilha-curta">
                <span className="corte-nome" title={musica.caminho}>
                  {musica.nome}
                </span>
                <span className="mut">
                  {duracao(musica.duracao_ms)}
                  {faixa?.mudo && " · em mudo"}
                </span>
              </div>
              <div className="corte-linha">
                <Botao onClick={mudo}>{faixa?.mudo ? "Ligar o som" : "Pôr em mudo"}</Botao>
                <Botao onClick={abrirEscolha}>Mudar</Botao>
                <Botao onClick={tirar}>Tirar</Botao>
              </div>
            </div>
            {emFalta && (
              <p className="corte-erro">Não encontro este ficheiro. Liga o disco onde está ou escolhe outra música.</p>
            )}
            <div className="corte-linha">
              <Regua rotulo="Volume" valor={musica.volume_db} min={-30} max={0} passo={1} texto={(v) => distanciaAVoz(v, projecto.som.voz_db)} onMudar={(volume_db) => mudar({ volume_db })} />
            </div>
          </>
        )}
        {erro && <p className="corte-erro">{erro}</p>}
      </div>
    </Cartao>
  );
}

/** A distância a que fica mesmo, já com o «Volume da voz» do ecrã Áudio; a música nunca passa a voz (musica.rs). */
const distanciaAVoz = (volume: number, voz: number) => {
  const abaixo = Math.max(0, voz - volume);
  return abaixo === 0 ? "igual à voz" : `${abaixo} dB abaixo da voz`;
};
const segundos = (s: number) => `${String(s).replace(".", ",")} s`;

export function Regua(props: {
  rotulo: string;
  valor: number;
  min: number;
  max: number;
  passo: number;
  texto: (v: number) => string;
  onMudar: (v: number) => void;
}) {
  return (
    <label className="corte-campo corte-cresce">
      <span>
        {props.rotulo} · <span className="mut">{props.texto(props.valor)}</span>
      </span>
      <input
        type="range"
        style={{ accentColor: "var(--brand)" }}
        min={props.min}
        max={props.max}
        step={props.passo}
        value={props.valor}
        onChange={(e) => props.onMudar(Number(e.target.value))}
      />
    </label>
  );
}
