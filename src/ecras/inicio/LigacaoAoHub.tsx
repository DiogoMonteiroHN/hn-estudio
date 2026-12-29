// F3 · Entrar com a conta do Hub, e a lista das peças: cada peça abre no Montar (ou no Filmar) e mostra o roteiro, a nota
// e o cronómetro em «Ver mais».
// Subir para a peça, o texto da publicação e «Para aprovar» são do ecrã Entregar (F4).
import { useEffect, useState, type ReactNode } from "react";
import { useLingua } from "../../lingua/lingua";
import { Botao } from "../base/componentes";
import { eDaFoto } from "../base/modulos";
import { useNavegacao } from "../base/navegacao";
import { fraseDoErro } from "../foto/mensagens";
import { abrirPeca, daFoto, fotoAgora } from "../foto/trabalho";
import { paraOInicio } from "./paraOInicio";
import "./hub.css";
import {
  escolherMarca,
  hub,
  HUB_NO_NAVEGADOR,
  maiorQueCabe,
  NOME_DO_ESTADO,
  ouvirSubidas,
  pecaNoHub,
  prazoEmPalavras,
  textoDoTempo,
  type PecaNaFila,
  type QuemEntrou,
  type ResultadoDoTeste,
  type ProgressoDaSubida,
} from "./hub";

export function Entrar({ onEntrar, erro }: { onEntrar: (e: string, p: string) => Promise<boolean>; erro: string | null }) {
  const { t } = useLingua();
  const [email, setEmail] = useState("");
  const [palavraPasse, setPalavraPasse] = useState("");
  const [aEntrar, setAEntrar] = useState(false);
  return (
    <form
      className="card hub-entrar"
      onSubmit={async (ev) => {
        ev.preventDefault();
        setAEntrar(true);
        const ok = await onEntrar(email, palavraPasse);
        setAEntrar(false);
        if (ok) setPalavraPasse("");
      }}
    >
      <h2>{t("entrar.titulo")}</h2>
      <p className="mut">{t("entrar.sobre")}</p>
      <label>
        {t("entrar.email")}
        <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </label>
      <label>
        {t("entrar.palavra_passe")}
        <input
          type="password"
          autoComplete="current-password"
          value={palavraPasse}
          onChange={(e) => setPalavraPasse(e.target.value)}
          required
        />
      </label>
      {erro && <p className="hub-erro" role="alert">{erro}</p>}
      <button className="hub-botao principal" type="submit" disabled={aEntrar}>
        {t(aEntrar ? "entrar.a_entrar" : "entrar.entrar")}
      </button>
    </form>
  );
}

function Peca({ peca, destaque, soVideos, onMudou }: { peca: PecaNaFila; destaque: boolean; soVideos: boolean; onMudou: () => void }) {
  const { t } = useLingua();
  const [aberta, setAberta] = useState(false);
  const [aFazer, setAFazer] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const nav = useNavegacao();

  async function fazer(nome: string, accao: () => Promise<unknown>) {
    setAFazer(nome);
    setErro(null);
    try {
      await accao();
      onMudou();
    } catch (e) {
      setErro(typeof e === "string" ? e : String(e));
    } finally {
      setAFazer(null);
    }
  }

  const emEdicao = peca.estado === "em_edicao";
  const podeEntregar = ["por_fazer", "em_edicao", "alteracoes_pedidas"].includes(peca.estado);
  const prazo = prazoEmPalavras(peca.prazo);

  // O Hub não diz se já foi filmada: numa peça por fazer há os dois caminhos.
  const porFazer = peca.estado === "por_fazer";

  return (
    <li className={`hub-peca ${aberta ? "aberta" : ""}`}>
      <div className="hub-linha">
        <span className="hub-titulo">
          <b>{peca.titulo}</b>
          <span className="mut">
            {[peca.tipo, peca.redes.join(", "), !peca.e_video && "não é vídeo"].filter(Boolean).join(" · ")}
          </span>
          {peca.nota && <span className="hub-nota-curta">{peca.nota}</span>}
        </span>
        <span className={`hub-prazo ${prazo === "hoje" || prazo.startsWith("atrasada") ? "urgente" : ""}`}>{prazo}</span>
        <span className={`hub-chip estado-${peca.estado}`}>{NOME_DO_ESTADO[peca.estado]}</span>
        <span className="hub-linha-accoes">
          {peca.e_video && (
            <>
              {porFazer && <Botao onClick={() => nav.ir("filmar", paraOInicio(peca))} aria-label={`Filmar ${peca.titulo}`}>Filmar</Botao>}
              <Botao variante={destaque ? "principal" : "secundario"} onClick={() => nav.ir("montar", paraOInicio(peca))} aria-label={`Abrir ${peca.titulo}`}>Abrir</Botao>
            </>
          )}
          {!soVideos && eDaFoto(peca) && (
            <Botao
              aria-label={`${t("f.abrir_na_foto")}: ${peca.titulo}`}
              disabled={aFazer !== null}
              onClick={async () => {
                // Só se muda de ecrã se abrir: senão ficava-se a olhar para a peça que lá estava antes.
                setAFazer("foto");
                setErro(null);
                const abriu = await abrirPeca(daFoto(peca));
                setAFazer(null);
                const { erro: x } = fotoAgora();
                if (abriu) nav.ir("fotoEditar");
                else if (x) setErro(fraseDoErro(t, x));
              }}
            >
              {t(peca.e_video ? "f.abrir_na_foto" : "f.abrir")}
            </Botao>
          )}
          <Botao variante="fantasma" onClick={() => setAberta(!aberta)} aria-expanded={aberta} aria-label={`${aberta ? "Ver menos" : "Ver mais"} de ${peca.titulo}`}>
            {aberta ? "Ver menos" : "Ver mais"}
          </Botao>
        </span>
      </div>
      {aberta && (
        <div className="hub-detalhe">
          {peca.nota && (
            <div className="hub-nota">
              <b>Alterações pedidas</b>
              <p>{peca.nota}</p>
            </div>
          )}
          <dl>
            <dt>Marca</dt>
            <dd>
              {peca.marcas_possiveis.length > 1 && (!peca.marca || peca.marca_de_onde === "escolhida") ? (
                <select
                  aria-label="Marca desta peça"
                  value={peca.marca ?? ""}
                  onChange={(e) => {
                    escolherMarca(peca.id, e.target.value);
                    onMudou();
                  }}
                >
                  <option value="" disabled>
                    Sai em contas de marcas diferentes — escolhe
                  </option>
                  {peca.marcas_possiveis.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              ) : (
                <>
                  {peca.marca ?? "—"}
                  {peca.marca_de_onde === "contas" && <span className="mut"> · pelas contas onde sai</span>}
                </>
              )}
            </dd>
            <dt>Para onde vai</dt>
            <dd>
              {peca.destino ?? "—"}
              {peca.redes.length > 0 && ` · ${peca.redes.join(", ")}`}
              {peca.contas.length > 0 && ` · contas ${peca.contas.join(", ")}`}
            </dd>
            <dt>No Hub</dt>
            <dd>
              <a href={pecaNoHub(peca.id)} target="_blank" rel="noreferrer">abrir a peça no Hub</a>
            </dd>
            <dt>Pasta no Drive</dt>
            <dd>
              {peca.pasta_do_drive_url ? (
                <a href={peca.pasta_do_drive_url} target="_blank" rel="noreferrer">abrir a pasta</a>
              ) : (
                "ainda sem pasta (cria-se ao subir o primeiro ficheiro)"
              )}
            </dd>
            <dt>Tempo de edição</dt>
            <dd>
              {textoDoTempo(peca.tempo_de_edicao_segundos)} <span className="mut">· contado pelo cronómetro da peça no Hub</span>
            </dd>
            {peca.pedida_por && (
              <>
                <dt>Pedida por</dt>
                <dd>{peca.pedida_por}</dd>
              </>
            )}
          </dl>
          {peca.briefing && (
            <div>
              <b>Briefing</b>
              <p className="hub-texto">{peca.briefing}</p>
            </div>
          )}
          <div>
            <b>Roteiro</b>
            <p className="hub-texto">{peca.roteiro ?? "Sem roteiro no calendário do Hub."}</p>
          </div>

          <div className="hub-accoes">
            {podeEntregar && (
              <button
                className="hub-botao"
                disabled={!!aFazer}
                onClick={() => fazer("edicao", () => (emEdicao ? hub.pararEdicao(peca.id) : hub.comecarEdicao(peca.id)))}
              >
                {aFazer === "edicao" ? "…" : emEdicao ? "Parar a edição" : "Começar a edição"}
              </button>
            )}
            <button className="hub-botao" onClick={() => nav.ir("destino", paraOInicio(peca))}>Para onde vai</button>
            <button className="hub-botao" onClick={() => nav.ir("entregar", paraOInicio(peca))}>
              Abrir no Entregar
            </button>
          </div>
        </div>
      )}
      {erro && <p className="hub-erro" role="alert">{erro}</p>}
    </li>
  );
}

const TAMANHOS_DE_TESTE = [10, 100, 300, 600, 1000];

/** «Testar a subida»: mede até que tamanho a subida para o Drive aguenta (ver teste.rs). */
function TestarSubida() {
  const [aCorrer, setACorrer] = useState(false);
  const [resultados, setResultados] = useState<ResultadoDoTeste[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [progresso, setProgresso] = useState<ProgressoDaSubida | null>(null);
  const [subidaId] = useState(() => `teste-${Math.random().toString(36).slice(2)}`);

  useEffect(() => {
    let parar: (() => void) | undefined;
    ouvirSubidas((p) => p.subida_id === subidaId && setProgresso(p)).then((f) => (parar = f));
    return () => parar?.();
  }, [subidaId]);

  const rapido = resultados?.filter((r) => r.ok && r.mb_por_segundo).slice(-1)[0]?.mb_por_segundo ?? null;
  return (
    <details className="hub-subir">
      <summary>Testar a subida para o Drive</summary>
      <p className="mut">
        Sobe ficheiros de teste de {TAMANHOS_DE_TESTE.join(", ")} MB (sem dados nenhuns) para a pasta «HN Estúdio —
        testes de subida» do Drive do Marketing e manda-os para o lixo a seguir. Pára no primeiro que falhar. Pode
        demorar vários minutos e gasta internet.
      </p>
      <div className="hub-accoes">
        <button
          className="hub-botao"
          disabled={aCorrer}
          onClick={async () => {
            setACorrer(true);
            setErro(null);
            setResultados(null);
            try {
              setResultados(await hub.testarSubida(subidaId, TAMANHOS_DE_TESTE));
            } catch (e) {
              setErro(typeof e === "string" ? e : String(e));
            } finally {
              setACorrer(false);
              setProgresso(null);
            }
          }}
        >
          {aCorrer ? "A testar…" : "Testar a subida"}
        </button>
      </div>
      {aCorrer && progresso && progresso.total > 0 && (
        <div className="hub-progresso" aria-label="Progresso do teste">
          <span style={{ width: `${Math.round((progresso.enviados / progresso.total) * 100)}%` }} />
          <em>
            {Math.round(progresso.enviados / 1048576)} de {Math.round(progresso.total / 1048576)} MB
          </em>
        </div>
      )}
      {resultados && (
        <table className="hub-tabela">
          <thead>
            <tr><th>Tamanho</th><th>Resultado</th><th>Tempo</th><th>Velocidade</th></tr>
          </thead>
          <tbody>
            {resultados.map((r) => (
              <tr key={r.tamanho_mb}>
                <td>{r.tamanho_mb} MB</td>
                <td>
                  {r.ok ? (r.foi_para_o_lixo ? "subiu (já no lixo)" : "subiu (apagar à mão do Drive)") : r.erro ?? "falhou"}
                </td>
                <td>{r.segundos} s</td>
                <td>{r.mb_por_segundo ? `${r.mb_por_segundo} MB/s` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rapido && (
        <p className="mut">
          A esta velocidade, cabem num pedido até cerca de {maiorQueCabe(rapido, 150)} MB se o Hub tiver o limite de
          150 s, ou {maiorQueCabe(rapido, 400)} MB com o de 400 s. Copia esta tabela para o Diogo.
        </p>
      )}
      {erro && <p className="hub-erro" role="alert">{erro}</p>}
    </details>
  );
}

/** As peças da fila, por prazo, com as acções sobre o Hub e o Drive. */
export function PecasNoHub({
  quem,
  fila,
  sair,
  soVideos: soOsVideos = false,
  children,
}: {
  quem: QuemEntrou;
  fila: { pecas: PecaNaFila[]; aCarregar: boolean; erro: string | null; lidaEm: Date | null; recarregar: () => void };
  sair: () => void;
  /** No módulo Vídeo: só vídeos, sem escolha, e sem o teste da subida (está em «O meu trabalho»). */
  soVideos?: boolean;
  /** O que as outras frentes põem em «O meu trabalho», a seguir às peças. */
  children?: ReactNode;
}) {
  const [soVideos, setSoVideos] = useState(soOsVideos); // «O meu trabalho» abre com tudo: é o que o número no Início conta
  // Por prazo; as peças sem prazo vão para o fim.
  const pecas = fila.pecas
    .filter((p) => p.e_video || !soVideos)
    .sort((a, b) => (a.prazo ?? "9999").localeCompare(b.prazo ?? "9999"));
  /** A mais urgente em que há alguma coisa a fazer agora no editor. */
  const primeira = pecas.find((p) => p.e_video && ["por_fazer", "em_edicao", "alteracoes_pedidas"].includes(p.estado));
  return (
    <section className="hub-fila" aria-label="As tuas peças">
      <header>
        <span className="mut">
          As tuas peças, a mais urgente primeiro
          {fila.lidaEm ? `. Lidas do Hub às ${fila.lidaEm.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}` : ""}.
        </span>
        <span className="hub-espaco" />
        {!soOsVideos && <label className="mut">
          <input type="checkbox" checked={soVideos} onChange={(e) => setSoVideos(e.target.checked)} /> só vídeos
        </label>}
        <Botao onClick={fila.recarregar} disabled={fila.aCarregar}>{fila.aCarregar ? "A ler…" : "Actualizar"}</Botao>
      </header>
      {fila.erro && <p className="hub-erro" role="alert">{fila.erro}</p>}
      {!fila.aCarregar && pecas.length === 0 && !fila.erro && (
        <p className="mut">Não tens peças em teu nome por fazer no Hub.</p>
      )}
      <ul className="hub-lista">
        {pecas.map((p) => (
          <Peca key={p.id} peca={p} destaque={p === primeira} soVideos={soOsVideos} onMudou={fila.recarregar} />
        ))}
      </ul>
      {children}
      <footer>
        <span className="mut">Entraste como {quem.nome ?? quem.email}. A aprovação continua no Hub.</span>
        <a className="botao botao-secundario" href={`${HUB_NO_NAVEGADOR}/marketing`} target="_blank" rel="noreferrer">Abrir o Hub</a>
        <Botao variante="fantasma" onClick={sair}>Sair do Hub</Botao>
      </footer>
      {!soOsVideos && <TestarSubida />}
    </section>
  );
}
