// F2 · Ecrã Áudio, versão simples: limpar o ruído, realçar a voz, volume da voz e da música. Só filtros do ffmpeg
// (src-tauri/src/corte/som.rs), tudo desligado por omissão. A música é o mesmo cartão do Corte.
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Botao, Cabecalho, Cartao, Interruptor } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { caminhoDoProjecto } from "../capa/projectoDaCapa";
import { Musica, Regua } from "../corte/Musica";
import { esperarGravacao, projectoAbrir, useProjecto, type Limpeza, type Projecto, type Som } from "../corte/projecto";
import { Visor } from "../corte/Visor";
import "../corte/corte.css";
import "./audio.css";

const LIMPEZAS: { id: Limpeza; nome: string }[] = [
  { id: "nao", nome: "Não" },
  { id: "pouco", nome: "Pouco" },
  { id: "muito", nome: "Muito" },
];

export default function Audio() {
  const nav = useNavegacao();
  const [aberto, setAberto] = useState<{ caminho: string; projecto: Projecto } | null>(null);
  const [aLer, setALer] = useState(() => Boolean(caminhoDoProjecto(nav.peca)));
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    const caminho = caminhoDoProjecto(nav.peca);
    setAberto(null);
    setErro(null);
    setALer(Boolean(caminho));
    if (!caminho) return;
    esperarGravacao(caminho)
      .then(() => projectoAbrir(caminho))
      .then((projecto) => vivo && setAberto({ caminho, projecto }))
      .catch((e) => vivo && setErro(`O projecto não abriu: ${String(e)}`))
      .finally(() => vivo && setALer(false));
    return () => {
      vivo = false;
    };
  }, [nav.peca]);

  const { projecto, alterar, estado } = useProjecto(aberto?.caminho ?? null, aberto?.projecto ?? null);
  const sobre = nav.peca ? `${nav.peca.tipo} · ${nav.peca.titulo}` : projecto?.peca.titulo;

  return (
    <div className="ecra corte audio">
      <Cabecalho sobre={sobre} titulo="Áudio" estadoHub={nav.ligacaoHub}>
        <Botao onClick={() => nav.ir("corte")}>Voltar ao Corte</Botao>
      </Cabecalho>
      {estado.tipo === "erro" && <p className="corte-erro" role="alert">O projecto não gravou: {estado.mensagem}</p>}
      {!aberto || !projecto ? (
        <Cartao>
          {erro ? (
            <p className="corte-erro" role="alert">{erro}</p>
          ) : (
            <p className="mut" role="status">
              {aLer
                ? "A abrir o projecto…"
                : nav.peca
                  ? "Esta peça ainda não tem projecto. Começa no Corte: importa os brutos e decide os cortes."
                  : "Nenhum projecto aberto. Escolhe uma peça no Início, ou começa uma no Corte."}
            </p>
          )}
        </Cartao>
      ) : projecto.brutos.length === 0 ? (
        <Cartao>
          <p className="mut">Este projecto ainda não tem brutos. Importa-os no Corte.</p>
        </Cartao>
      ) : (
        <div className="audio-grelha">
          <Visor projecto={projecto} alterar={alterar} pecaId={projecto.peca.id_hub} />
          <div className="corte-pilha audio-lado">
            <SomDaVoz projecto={projecto} alterar={alterar} />
            <Musica projecto={projecto} alterar={alterar} pecaId={projecto.peca.id_hub} />
          </div>
        </div>
      )}
    </div>
  );
}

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
            <span className="mut pequeno">tira o ruído do salão</span>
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
