// F2 · Música da peça: um ficheiro do computador, com volume, entrada e saída suaves, que baixa debaixo da voz.
// Vive na faixa de áudio «m1» da linha do tempo (projecto.ts · Musica); a mistura é de src-tauri/src/corte/musica.rs.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { Botao, Cartao } from "../base/componentes";
import { duracao, ficheirosExistem, testeGanchos } from "./api";
import type { NoMontar } from "../montar/contexto";
import type { Faixa, Musica as DadosDaMusica, Projecto } from "./projecto";

const ID_DA_FAIXA = "m1";
export const EXTENSOES = ["mp3", "wav", "m4a", "aac", "flac", "ogg", "aif", "aiff"];

const faixaDaMusica = (p: Projecto) => p.linha_do_tempo.faixas.find((f) => f.id === ID_DA_FAIXA);

function comFaixas(p: Projecto, faixas: Faixa[]): Projecto {
  return { ...p, linha_do_tempo: { ...p.linha_do_tempo, faixas } };
}

/** Põe a música na faixa m1 (cria-a se não existir), sem tocar nas outras faixas. */
export function porMusica(p: Projecto, musica: DadosDaMusica): Projecto {
  const f = p.linha_do_tempo.faixas;
  return comFaixas(
    p,
    f.some((x) => x.id === ID_DA_FAIXA)
      ? f.map((x) => (x.id === ID_DA_FAIXA ? { ...x, musica } : x))
      : [...f, { id: ID_DA_FAIXA, tipo: "audio", nome: "Música", clips: [], mudo: false, musica }],
  );
}

/** Outra música: a origem e a licença eram da anterior (ecras/ritmo volta a preenchê-las). */
export const semOrigem = (p: Projecto): Projecto => ({ ...p, ritmo: { ...p.ritmo, origem: null, licenca: null } });

const mudarMusica = (p: Projecto, m: Partial<DadosDaMusica>): Projecto => {
  const atual = faixaDaMusica(p)?.musica;
  return atual ? porMusica(p, { ...atual, ...m }) : p;
};

/** Trocar de música faz-se onde ela se escolheu: em «Escolhe o estilo e a música» (ecras/ritmo). */
const ABRIR_ESCOLHA = "hn:escolher-musica";
const abrirEscolha = () => void window.dispatchEvent(new Event(ABRIR_ESCOLHA));
export function useAoAbrirEscolha(f: () => void) {
  useEffect(() => {
    window.addEventListener(ABRIR_ESCOLHA, f);
    return () => window.removeEventListener(ABRIR_ESCOLHA, f);
  }, [f]);
}

/** Som · Profissional: como a música entra, sai e baixa debaixo da voz. */
export function MusicaPormenores({ projecto, alterar }: NoMontar) {
  const musica = faixaDaMusica(projecto)?.musica;
  if (!musica) return null;
  const mudar = (m: Partial<DadosDaMusica>) => alterar((p) => mudarMusica(p, m));
  return (
    <Cartao titulo="Entrada e saída da música">
      <div className="corte-linha">
          <Regua rotulo="Baixar debaixo da voz" valor={musica.baixar_db} min={6} max={20} passo={1} texto={(v) => `cerca de ${v} dB`} onMudar={(baixar_db) => mudar({ baixar_db })} />
          <Regua rotulo="Entrada suave" valor={musica.entrada_ms / 1000} min={0} max={5} passo={0.5} texto={segundos} onMudar={(s) => mudar({ entrada_ms: Math.round(s * 1000) })} />
          <Regua rotulo="Saída suave" valor={musica.saida_ms / 1000} min={0} max={5} passo={0.5} texto={segundos} onMudar={(s) => mudar({ saida_ms: Math.round(s * 1000) })} />
      </div>
    </Cartao>
  );
}

export function Musica({ projecto, alterar }: Pick<NoMontar, "projecto" | "alterar">) {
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
      const nova = await invoke<DadosDaMusica>("musica_ler", { caminho: c });
      // Trocar de música mantém os volumes que o Davi já afinou.
      alterar((p) => {
        const antes = faixaDaMusica(p)?.musica;
        return porMusica(
          semOrigem(p),
          antes
            ? { ...antes, caminho: nova.caminho, nome: nova.nome, duracao_ms: nova.duracao_ms, inicio_no_ficheiro_ms: 0 }
            : nova,
        );
      });
    } catch (e) {
      setErro(String(e));
    } finally {
      setALer(false);
    }
  };

  const mudar = (m: Partial<DadosDaMusica>) => alterar((p) => mudarMusica(p, m));
  const tirar = () => alterar((p) => comFaixas(p, p.linha_do_tempo.faixas.filter((f) => f.id !== ID_DA_FAIXA)));
  const mudo = () =>
    alterar((p) => comFaixas(p, p.linha_do_tempo.faixas.map((f) => (f.id === ID_DA_FAIXA ? { ...f, mudo: !f.mudo } : f))));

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
