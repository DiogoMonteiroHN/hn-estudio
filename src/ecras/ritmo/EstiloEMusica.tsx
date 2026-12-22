// Ritmo · «Escolhe o estilo e a música», antes de montar: receitas, músicas deste computador e quem manda nos cortes.
// Abre no lugar do visor. Trocar mais tarde volta a acertar os cortes (Batidas.tsx).
import { useCallback, useEffect, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { ask, open } from "@tauri-apps/plugin-dialog";
import { Botao, Cartao } from "../base/componentes";
import { duracao, testeGanchos } from "../corte/api";
import { EXTENSOES, porMusica, semOrigem, useAoAbrirEscolha } from "../corte/Musica";
import { clipsDeVideo } from "../corte/edicao";
import type { Musica } from "../corte/projecto";
import { NoPalco, type NoMontar } from "../montar/contexto";
import { bibliotecaJuntar, bibliotecaLer, bibliotecaOuvir, bibliotecaResponder, bibliotecaTirar, receitaAplicar, receitaApagar, receitasLer, type ItemDaBiblioteca, type Receita, type RespostaDaOrigem } from "./api";
import { compassoDe, musicaDe, nomeDaOrigem, QUEM_MANDA, semExtensao } from "./ritmo";
import { Envato } from "../inicio/Envato";
import { avisarQueMudou, EscolherPasta, Pergunta, useAoMudarABiblioteca } from "./PastaVigiada";
import { propostaPara } from "./objectivos";
import "./ritmo.css";

export function EstiloEMusica(props: NoMontar) {
  const [aberto, setAberto] = useState(false);
  const { projecto } = props;
  const musica = musicaDe(projecto);
  useAoAbrirEscolha(useCallback(() => setAberto(true), []));
  const [receitas, setReceitas] = useState<Receita[]>([]);
  useEffect(() => {
    receitasLer().then(setReceitas).catch(() => undefined);
  }, [projecto.ritmo.receita_id]);
  const receita = receitas.find((r) => r.id === projecto.ritmo.receita_id);
  const proposta = receita ? undefined : receitas.find((r) => r.id === propostaPara(projecto)?.receita);
  const [erro, setErro] = useState<string | null>(null);
  return (
    <Cartao titulo="Estilo e música">
      <div className="corte-linha corte-entre">
        <span className="mut cresce">
          {receita || musica
            ? [receita?.nome, musica && `«${semExtensao(musica.nome)}»`].filter(Boolean).join(" · ")
            : clipsDeVideo(projecto).length > 0
              ? "Sem música. Podes juntar uma."
              : "Escolhe-os primeiro: o vídeo corta-se nas batidas da música."}
        </span>
        <Botao aria-expanded={aberto} onClick={() => setAberto(!aberto)}>{aberto ? "Fechar" : receita || musica ? "Mudar" : "Escolher"}</Botao>
      </div>
      {proposta && !aberto && (
        <div className="corte-linha corte-entre">
          <span className="mut cresce">Para este vídeo: «{proposta.nome}». {proposta.resumo}</span>
          <Botao
            onClick={() => {
              setErro(null);
              props.edicao.transformar(`Receita: ${proposta.nome}`, (p) => receitaAplicar(p, proposta)).catch((e) => setErro(String(e)));
            }}
          >
            Usar
          </Botao>
        </div>
      )}
      {erro && <p className="corte-erro" role="alert">{erro}</p>}
      {aberto && (
        <NoPalco>
          <Escolher {...props} fechar={() => setAberto(false)} />
        </NoPalco>
      )}
    </Cartao>
  );
}

function Escolher({ projecto, caminho, edicao, fechar }: NoMontar & { fechar: () => void }) {
  const [receitas, setReceitas] = useState<Receita[]>([]);
  const [itens, setItens] = useState<ItemDaBiblioteca[] | null>(null);
  const [aLer, setALer] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const falhou = useCallback((e: unknown) => setErro(String(e)), []);
  const actual = musicaDe(projecto);
  const topo = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    topo.current?.focus();
    receitasLer().then(setReceitas).catch(falhou);
    bibliotecaLer().then(setItens).catch((e) => {
      setItens([]);
      falhou(e);
    });
  }, [falhou]);

  // Respondeu-se à pergunta de um ficheiro que chegou: já entra na lista.
  useAoMudarABiblioteca(useCallback(() => void bibliotecaLer().then(setItens).catch(() => undefined), []));

  const proposta = propostaPara(projecto)?.receita;
  // A deste objectivo à frente; as outras pela ordem de sempre.
  const porOrdem = [...receitas.filter((r) => r.id === proposta), ...receitas.filter((r) => r.id !== proposta)];
  const usarReceita = (r: Receita) => {
    setErro(null);
    edicao.transformar(`Receita: ${r.nome}`, (p) => receitaAplicar(p, r)).catch(falhou);
  };
  const apagarReceita = async (r: Receita) => {
    if (!(await ask(`Apagar a receita «${r.nome}»? Os vídeos feitos com ela não mudam.`, { title: "Apagar receita", okLabel: "Apagar", cancelLabel: "Cancelar" }))) return;
    receitaApagar(r.id).then(() => setReceitas((v) => v.filter((x) => x.id !== r.id))).catch(falhou);
  };
  const usarMusica = async (caminho: string) => {
    setErro(null);
    try {
      const nova = await invoke<Musica>("musica_ler", { caminho });
      await edicao.editar(`Música: ${semExtensao(nova.nome)}`, (p) => {
        const antes = musicaDe(p);
        // Trocar de música mantém os volumes que o Davi já afinou.
        return porMusica(semOrigem(p), antes ? { ...antes, caminho: nova.caminho, nome: nova.nome, duracao_ms: nova.duracao_ms, inicio_no_ficheiro_ms: 0 } : nova);
      });
    } catch (e) {
      falhou(e);
    }
  };
  const juntar = async () => {
    setErro(null);
    try {
      const gancho = (await testeGanchos()).musica?.split("|").pop(); // só nos testes automáticos
      const c = gancho ?? (await open({ multiple: false, filters: [{ name: "Música", extensions: EXTENSOES }] }));
      if (typeof c !== "string") return;
      setALer(true);
      setItens(await bibliotecaJuntar(c));
    } catch (e) {
      falhou(e);
    } finally {
      setALer(false);
    }
  };
  const musicas = (itens ?? []).filter((x) => x.tipo === "musica" && !x.por_perguntar);
  const mudarQuemManda = (manda: (typeof QUEM_MANDA)[number]["id"], nome: string) =>
    void edicao.encaixar(`Manda: ${nome.toLowerCase()}`, false, (p) => ({ ...p, ritmo: { ...p.ritmo, manda } })).catch(falhou);

  return (
    <div className="ritmo-escolher">
      <div className="corte-linha corte-entre">
        <h1 ref={topo} tabIndex={-1}>Escolhe o estilo e a música</h1>
        <Botao variante={actual ? "principal" : "secundario"} onClick={fechar}>{actual ? "Montar com isto" : "Fechar"}</Botao>
      </div>
      {erro && <p className="corte-erro" role="alert">{erro}</p>}

      <h2>Começar por uma receita</h2>
      <div className="ritmo-receitas">
        {porOrdem.map((r) => (
          <div key={r.id} className="ritmo-receita">
            <button type="button" aria-pressed={projecto.ritmo.receita_id === r.id} onClick={() => usarReceita(r)}>
              <b>{r.nome}</b>
              {r.id === proposta && <span className="ritmo-proposta">Para este vídeo</span>}
              <span>{r.resumo}</span>
            </button>
            {!r.da_casa && <Botao variante="fantasma" aria-label={`Apagar a receita ${r.nome}`} onClick={() => void apagarReceita(r).catch(falhou)}>Apagar</Botao>}
          </div>
        ))}
      </div>

      <div className="corte-linha corte-entre">
        <h2>Música</h2>
        <Botao onClick={() => void juntar()} disabled={aLer}>{aLer ? "A contar as batidas…" : "Juntar do computador"}</Botao>
      </div>
      {itens === null && <p className="mut" role="status">A ler as músicas…</p>}
      {itens !== null && musicas.length === 0 && <p className="mut">Ainda não há músicas aqui. Junta uma do computador.</p>}
      <ul className="ritmo-musicas">
        {musicas.map((x) => (
          <LinhaDaMusica
            key={x.id}
            item={x}
            escolhida={actual?.caminho === x.caminho}
            usar={() => void usarMusica(x.caminho)}
            responder={(r) => bibliotecaResponder(x.id, r).then(setItens).then(avisarQueMudou).catch(falhou)}
            tirar={() => bibliotecaTirar(x.id).then(setItens).catch(falhou)}
          />
        ))}
      </ul>
      <EscolherPasta />
      <Envato projecto={projecto} caminho={caminho} />

      <h2>Quem manda nos cortes</h2>
      <div className="segmentos" role="group" aria-label="Quem manda nos cortes">
        {QUEM_MANDA.map((q) => (
          <button key={q.id} type="button" aria-pressed={projecto.ritmo.manda === q.id} onClick={() => mudarQuemManda(q.id, q.nome)}>{q.nome}</button>
        ))}
      </div>
      <p className="mut">
        {projecto.ritmo.batidas_ms.length > 0 && !projecto.ritmo.encaixar
          ? "Os cortes não seguem as batidas. Liga-se no separador Som, em «Cortar nas batidas»."
          : QUEM_MANDA.find((q) => q.id === projecto.ritmo.manda)?.explica}
      </p>
    </div>
  );
}

/** Só uma música toca de cada vez. */
let aTocar: HTMLAudioElement | null = null;

function LinhaDaMusica({ item, escolhida, usar, tirar, responder }: {
  item: ItemDaBiblioteca; escolhida: boolean; usar: () => void; tirar: () => void; responder: (r: RespostaDaOrigem) => Promise<void>;
}) {
  const [aDizer, setADizer] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [estado, setEstado] = useState<"parada" | "a_preparar" | "a_tocar" | "erro">("parada");
  const audio = useRef<HTMLAudioElement>(null);
  const c = item.contagem;
  const nome = semExtensao(item.nome);
  const ouvir = async () => {
    const a = audio.current;
    if (!a) return;
    if (estado === "a_tocar") return a.pause();
    try {
      if (!url) {
        setEstado("a_preparar");
        const u = convertFileSrc(await bibliotecaOuvir(item.caminho));
        setUrl(u);
        a.src = u;
      }
      if (aTocar !== a) aTocar?.pause();
      aTocar = a;
      await a.play();
    } catch {
      setEstado("erro");
    }
  };
  useEffect(() => () => void (aTocar === audio.current && (aTocar = null)), []);
  const forte = c && c.bpm && c.batidas_ms.length ? (compassoDe(c) * 60) / c.bpm : null;
  return (
    <li className={"ritmo-musica" + (escolhida ? " escolhida" : "")}>
      <button type="button" className="ritmo-ouvir" aria-label={`${estado === "a_tocar" ? "Parar" : "Ouvir"} ${nome}`} disabled={!item.existe || estado === "a_preparar"} onClick={() => void ouvir()}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={estado === "a_tocar" ? "M6 5h4v14H6zM14 5h4v14h-4z" : "M7 4v16l13-8z"} /></svg>
      </button>
      <audio ref={audio} onPlay={() => setEstado("a_tocar")} onPause={() => setEstado("parada")} onEnded={() => setEstado("parada")} />
      <div className="cresce">
        <div className="corte-nome" title={item.caminho}>{nome}</div>
        <div className="mut pequeno">
          {duracao(item.duracao_ms)}
          {c && (forte ? ` · ${String(c.bpm).replace(".", ",")} batidas por minuto, uma forte a cada ${forte.toFixed(1).replace(".", ",")} s` : " · sem batida que se siga")}
        </div>
        <div className="mut pequeno">
          {!item.existe
            ? "Não encontro o ficheiro: liga o disco onde está."
            : estado === "erro"
              ? "Não consegui tocá-la aqui, mas podes escolhê-la."
              : nomeDaOrigem(item.origem)
                ? `Do ${nomeDaOrigem(item.origem)}, ${item.licenca ? `licença ${item.licenca}` : "sem licença escrita"}`
                : "Origem por dizer"}
        </div>
      </div>
      {c && (
        <svg className="ritmo-onda" viewBox="0 0 440 36" preserveAspectRatio="none" aria-hidden="true">
          {c.onda.map((h, i) => <rect key={i} x={i * 4} y={18 - h * 17} width="2.6" height={Math.max(1, h * 34)} rx="1" />)}
        </svg>
      )}
      <div className="corte-linha">
        <Botao aria-pressed={escolhida} disabled={!item.existe || escolhida} onClick={usar}>{escolhida ? "Escolhida" : "Usar esta"}</Botao>
        <Botao variante="fantasma" aria-expanded={aDizer} onClick={() => setADizer(!aDizer)}>Licença</Botao>
        {!escolhida && <Botao variante="fantasma" title="Sai desta lista; o ficheiro fica onde está" onClick={tirar}>Tirar</Botao>}
      </div>
      {aDizer && <div className="ritmo-dizer"><Pergunta item={item} guardar={(r) => responder(r).then(() => setADizer(false))} /></div>}
    </li>
  );
}
