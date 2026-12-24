// Separador Plano: os brutos do projecto (importar, curva de cor, tirar), as cópias no Hub e o estado do ffmpeg.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ask, open } from "@tauri-apps/plugin-dialog";
import type { Bruto, Projecto } from "../corte/projecto";
import {
  brutosFontes,
  duracao,
  EXTENSOES_GRAVADOR,
  EXTENSOES_VIDEO,
  ferramentasEstado,
  fps,
  nomeDaCurva,
  testeGanchos,
  type EstadoFerramentas,
  type FonteDoBruto,
} from "../corte/api";
import { Botao } from "../base/componentes";
import { BrutosNoHub } from "../inicio/BrutosNoHub"; // F3
import type { NoMontar } from "./contexto";
import { importarBrutos, useImportacao } from "./importacao";
import { usePreparacao } from "../corte/visorEventos";
import { calados, gravacoesSem, temImagem } from "../camaras/camaras"; // várias câmaras

export function BrutosDoProjecto({ projecto, caminho, alterar }: NoMontar) {
  return (
    <>
      <Brutos projecto={projecto} caminho={caminho} alterar={alterar} />
      <BrutosNoHub projecto={projecto} caminho={caminho} />
      <Ferramentas />
    </>
  );
}

function Brutos(props: { projecto: Projecto; caminho: string; alterar: (f: (p: Projecto) => Projecto) => void }) {
  const { projecto, alterar } = props;
  const { aLer, erros, avisos, naRede } = useImportacao(projecto.id);
  const preparar = usePreparacao();
  const [fontes, setFontes] = useState<Record<string, FonteDoBruto>>({}); // F2

  const soImagem = calados(projecto);
  // Aberta enquanto houver um bruto por analisar ou sem cor escolhida; depois fica como a pessoa a deixar.
  const porTratar = projecto.brutos.some((b) => (temImagem(b) && !b.media.cor.curva) || (!soImagem.has(b.id) && !projecto.corte.transcricoes.some((t) => t.bruto_id === b.id)));
  const [aberta, setAberta] = useState(porTratar);
  useEffect(() => setAberta(porTratar), [porTratar]);

  const caminhos = useMemo(() => projecto.brutos.map((b) => b.original.caminho), [projecto.brutos]);
  useEffect(() => {
    if (projecto.brutos.length === 0) return;
    let vivo = true;
    const ver = () =>
      void brutosFontes(projecto)
        .then((r) => vivo && setFontes(Object.fromEntries(r.map((f) => [f.bruto_id, f]))))
        .catch(() => undefined);
    ver();
    // Ligar ou desligar o disco faz-se fora do editor: ao voltar à janela, vê-se outra vez.
    window.addEventListener("focus", ver);
    return () => {
      vivo = false;
      window.removeEventListener("focus", ver);
    };
  }, [projecto.brutos, projecto.destino]); // eslint-disable-line react-hooks/exhaustive-deps

  const importar = async () => {
    const gancho = (await testeGanchos()).importar; // só nos testes automáticos
    // Vários vídeos separados por «|»: cada clique importa o próximo que ainda não está no projecto.
    const doGancho = gancho?.split("|").filter((c) => !caminhos.includes(c)).slice(0, 1);
    const escolha = doGancho ?? await open({ multiple: true, filters: [{ name: "Vídeo, ou o som de um gravador", extensions: [...EXTENSOES_VIDEO, ...EXTENSOES_GRAVADOR] }] });
    if (!escolha) return;
    const lista = (Array.isArray(escolha) ? escolha : [escolha]).filter((c) => !caminhos.includes(c));
    if (lista.length === 0) return;
    await importarBrutos(projecto, props.caminho, lista);
  };

  const mudarCurva = (id: string, curva: string) =>
    alterar((p) => ({
      ...p,
      brutos: p.brutos.map((b) =>
        b.id === id
          ? {
              ...b,
              media: {
                ...b.media,
                cor: {
                  curva: curva || null,
                  gamut: curva === "s-log3" ? "s-gamut3.cine" : curva === "rec709" ? "rec709" : null,
                  fonte: "manual",
                },
              },
            }
          : b,
      ),
    }));

  // Tirar do projecto um bruto importado por engano. Sai também das transcrições, sugestões e clips; as legendas
  // fazem-se de novo se ele estava na linha do tempo. O ficheiro original NUNCA se apaga (o editor só guarda o caminho).
  const tirar = async (b: Bruto) => {
    const naLinha = projecto.linha_do_tempo.faixas.some((f) => f.clips.some((c) => c.bruto_id === b.id));
    const emTeste = Boolean((await testeGanchos()).importar); // os testes não chegam à janela do Windows
    const ok = emTeste || await ask(
      `Tirar «${b.nome}» deste projecto?\n\nO ficheiro original fica onde está, não se apaga.` +
        (naLinha ? "\nSai também da linha do tempo, e as legendas terão de ser feitas de novo." : ""),
      { title: "Tirar bruto do projecto", kind: "warning", okLabel: "Tirar do projecto", cancelLabel: "Cancelar" },
    ).catch(() => window.confirm(`Tirar «${b.nome}» deste projecto? O ficheiro original não se apaga.`));
    if (!ok) return;
    alterar((p) => semBruto(p, b.id));
  };

  const emFalta = projecto.brutos.filter((b) => fontes[b.id]?.de === "nenhuma");
  const daCopia = projecto.brutos.filter((b) => fontes[b.id]?.de === "copia");
  const discos = [...new Set(emFalta.map((b) => b.original.disco).filter(Boolean))];

  return (
    <section className="cartao corte-pilha">
      <div className="corte-linha corte-entre">
        <div>
          <h2>Brutos</h2>
          <div className="mut">
            {projecto.brutos.length === 0
              ? "Ainda nenhum. Os originais ficam onde estão (disco externo); o editor só guarda o caminho."
              : `${projecto.brutos.length} importado${projecto.brutos.length === 1 ? "" : "s"}`}
          </div>
        </div>
        <Botao variante={projecto.brutos.length === 0 ? "principal" : "secundario"} onClick={importar} disabled={aLer !== null}>
          {aLer ? "A importar…" : "Importar brutos"}
        </Botao>
      </div>

      {aLer && (
        <Barra fraccao={aLer.fraccao || null} nome="Importação dos brutos">
          {[`A ler os vídeos: ${aLer.prontos} de ${aLer.total}`, aLer.nome, aLer.falta].filter(Boolean).join(" · ")}
        </Barra>
      )}
      {!aLer && preparar && (
        <Barra fraccao={preparar.fraccao || null} nome="Preparação dos brutos">
          {`A preparar para ver: ${preparar.prontos} de ${preparar.total}. Já podes trabalhar.`}
          {naRede && " Estão na rede, por isso demora mais. Os originais ficam onde estão."}
        </Barra>
      )}

      {emFalta.length > 0 && (
        <p className="corte-aviso">
          {emFalta.length} bruto{emFalta.length === 1 ? "" : "s"} não está{emFalta.length === 1 ? "" : "ão"} acessível
          {emFalta.length === 1 ? "" : "is"}
          {discos.length > 0 ? ` — liga o disco ${discos.join(", ")}.` : " — o disco onde estavam não está ligado?"}
        </p>
      )}

      {daCopia.length > 0 && (
        <p className="corte-aviso" role="status">
          {daCopia.length === 1 ? "Um bruto está" : `${daCopia.length} brutos estão`} a usar a cópia comprimida, no visor e na
          exportação: {daCopia.some((b) => fontes[b.id].trocado)
            ? "no lugar do original está outro vídeo com o mesmo nome."
            : "o original não está acessível."}{" "}
          Quando ligares o disco{[...new Set(daCopia.map((b) => b.original.disco).filter(Boolean))].map((d) => ` ${d}`).join(",")}, o
          editor volta ao original sozinho.
          {daCopia.some((b) => fontes[b.id].curta) && " Para este destino, a cópia tem menos resolução do que devia."}
        </p>
      )}

      {projecto.brutos.length > 0 && (
        <details className="corte-definicoes" open={aberta} onToggle={(e) => setAberta(e.currentTarget.open)}>
        <summary>Ver os brutos e a cor de cada um</summary>
        <ul className="corte-brutos">
          {projecto.brutos.map((b) => (
            <LinhaBruto key={b.id} b={b} emFalta={fontes[b.id]?.de === "nenhuma"} daCopia={fontes[b.id]?.de === "copia"} mudarCurva={mudarCurva} tirar={tirar} />
          ))}
        </ul>
        </details>
      )}

      {avisos.length > 0 && (
        <div className="corte-aviso" role="status">
          {avisos.map((a, i) => (
            <div key={i}>
              <strong>{a.caminho.split(/[\\/]/).pop()}</strong>: {a.aviso}
            </div>
          ))}
        </div>
      )}

      {erros.length > 0 && (
        <div className="corte-erro">
          {erros.map((e, i) => (
            <div key={i}>
              <strong>{e.caminho.split(/[\\/]/).pop()}</strong>: {e.erro}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Barra({ fraccao, nome, children }: { fraccao: number | null; nome: string; children: ReactNode }) {
  const pct = fraccao == null ? undefined : Math.round(fraccao * 100);
  return (
    <div className="corte-pilha-curta">
      <div className="mut" role="status">{children}</div>
      <div className="corte-barra" role="progressbar" aria-label={nome} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <div className={pct === undefined ? "indeterminada" : ""} style={{ width: pct === undefined ? "30%" : `${pct}%` }} />
      </div>
    </div>
  );
}

/** O projecto sem o bruto `id`: sai dos brutos, das transcrições, das sugestões e dos clips. */
export function semBruto(p: Projecto, id: string): Projecto {
  const tinhaClips = p.linha_do_tempo.faixas.some((f) => f.clips.some((c) => c.bruto_id === id));
  return {
    ...p,
    brutos: p.brutos.filter((b) => b.id !== id),
    ...(p.gravacoes ? { gravacoes: gravacoesSem(p, id) } : {}),
    corte: {
      ...p.corte,
      transcricoes: p.corte.transcricoes.filter((t) => t.bruto_id !== id),
      sugestoes: p.corte.sugestoes.filter((s) => s.bruto_id !== id),
    },
    linha_do_tempo: {
      ...p.linha_do_tempo,
      // Onde ele estava por cima de quem fala, volta a ver-se a pessoa.
      faixas: p.linha_do_tempo.faixas.map((f) => ({ ...f, clips: f.clips.filter((c) => c.bruto_id !== id).map((c) => (c.por_cima?.bruto_id === id ? { ...c, cor: c.por_cima.cor ?? null, por_cima: null } : c)) })),
    },
    ia: { ...p.ia, decisoes: p.ia.decisoes.filter((d) => d.por_cima?.de.bruto_id !== id) },
    // As legendas são da linha do tempo decidida; sem os clips dele ficariam com frases que já não estão lá.
    legendas: tinhaClips ? { ...p.legendas, blocos: [] } : p.legendas,
  };
}

function LinhaBruto(props: {
  b: Bruto;
  emFalta: boolean;
  daCopia: boolean;
  mudarCurva: (id: string, curva: string) => void;
  tirar: (b: Bruto) => void;
}) {
  const { b } = props;
  const m = b.media;
  const detalhes = [
    m.largura && m.altura ? `${m.largura}×${m.altura}` : null,
    fps(b),
    m.bits ? `${m.bits} bits` : null,
    m.codec_video?.toUpperCase(),
    m.audio ? `som ${m.audio.canais === 1 ? "mono" : m.audio.canais === 2 ? "estéreo" : `${m.audio.canais} canais`}` : "sem som",
  ].filter(Boolean);
  const curva = m.cor.curva;
  const q = b.claquete;
  return (
    <li className={"corte-bruto" + (props.emFalta ? " em-falta" : "")}>
      <div className="corte-duracao mono">{duracao(m.duracao_ms)}</div>
      <div className="corte-pilha-curta corte-cresce">
        <div className="corte-nome">
          {b.nome}
          {q && (q.cena || q.take) && (
            <span className="mut"> · Cena {q.cena ?? "?"}{q.plano ? ` · plano ${q.plano}` : ""}{q.take ? ` · take ${q.take}` : ""} · QR</span>
          )}
        </div>
        <div className="mut" title={detalhes.join(" · ")}>
          {[!m.audio && "sem som", !temImagem(b) && "só som", props.daCopia ? "da cópia comprimida" : b.original.disco && `disco ${b.original.disco}`].filter(Boolean).join(" · ")}
        </div>
      </div>
      {temImagem(b) && <label className={"corte-chip" + (curva === "s-log3" ? " log" : curva ? "" : " aviso")} title={
        m.cor.fonte === "xml-sony" ? "Lido do XML da Sony ao lado do ficheiro"
          : m.cor.fonte === "xml-sony-embutido" ? "Lido do XML da Sony dentro do ficheiro"
          : m.cor.fonte === "ffprobe" ? "Lido das etiquetas do ficheiro"
          : m.cor.fonte === "imagem" ? "O ficheiro não diz; pela imagem, não é log"
          : m.cor.fonte === "vizinhos" ? "O ficheiro não diz; os outros da peça não são log"
          : m.cor.fonte === "manual" ? "Escolhido à mão" : "O ficheiro não diz: escolhe à mão"
      }>
        <select value={curva ?? ""} onChange={(e) => props.mudarCurva(b.id, e.target.value)} aria-label={`Curva de cor de ${b.nome}`}>
          <option value="">{nomeDaCurva(null)}</option>
          <option value="s-log3">S-Log3</option>
          <option value="rec709">Rec.709</option>
          <option value="hlg">HLG</option>
          {curva && !["s-log3", "rec709", "hlg"].includes(curva) && <option value={curva}>{nomeDaCurva(curva)}</option>}
        </select>
      </label>}
      <Botao variante="fantasma" onClick={() => props.tirar(b)} aria-label={`Tirar ${b.nome} do projecto`} title="Tirar do projecto (o ficheiro original não se apaga)">
        Tirar
      </Botao>
    </li>
  );
}

function Ferramentas() {
  const [estado, setEstado] = useState<EstadoFerramentas | null>(null);
  useEffect(() => {
    ferramentasEstado().then(setEstado).catch(() => setEstado(null));
  }, []);
  if (!estado) return null;
  const faltam = Object.entries(estado).flatMap(([nome, r]) => ("Err" in r ? [`${nome}: ${r.Err}`] : []));
  if (faltam.length > 0) return <p className="corte-erro" role="alert">O editor está incompleto, volta a instalá-lo. {faltam.join(" · ")}</p>;
  return null; // tudo no sítio: não há nada a dizer ao Davi
}
