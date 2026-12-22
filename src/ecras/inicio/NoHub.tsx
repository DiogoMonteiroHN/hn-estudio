// F3 · No Corte: se o projecto está guardado no Hub e, quando há dois diferentes, a escolha entre eles.
import { useState } from "react";
import { Botao } from "../base/componentes";
import { ABRIR_DO_HUB, AINDA_NAO_ABRE, ficarComOMeu, quando, trazerDoHub, useEstadoNoHub, useTextoNoHub, type Diferentes } from "./guardado";

export function EstadoDoProjectoNoHub({ caminho }: { caminho: string }) {
  const t = useTextoNoHub(caminho);
  if (!t) return null;
  return (
    <>
      <div className="corte-estado" title={t.motivo ?? undefined} role="status">
        <span className={"ponto" + (t.ok ? " ok" : " erro")} />
        {t.texto}
      </div>
      {!t.ok && t.motivo && !t.escolher && <p className="corte-aviso corte-largo">{t.motivo}</p>}
    </>
  );
}

/** Os dois projectos diferentes, lado a lado. Nada sobe nem se troca sem escolher. */
export function EscolherProjecto(props: { caminho: string; pecaId: string | null; antes: () => Promise<unknown>; abrir: (caminho: string) => void }) {
  const estado = useEstadoNoHub(props.caminho);
  const [aFazer, setAFazer] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [copia, setCopia] = useState<string | null>(null);
  const { caminho, pecaId } = props;

  const fazer = async (f: () => Promise<void>) => {
    setAFazer(true);
    setErro(null);
    try {
      await props.antes(); // o que ainda não estava gravado no disco
      await f();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setAFazer(false);
    }
  };
  const trazer = (d: Diferentes) =>
    fazer(async () => {
      const t = await trazerDoHub(pecaId!, d.hub.ficheiro_id, caminho);
      setCopia(t.copia);
      props.abrir(t.caminho);
    });

  if (estado?.tipo !== "diferentes" || !pecaId) {
    return copia ? <p className="corte-aviso">O projecto que tinhas neste computador ficou guardado em {copia}</p> : null;
  }
  const d = estado;
  return (
    <section className="cartao corte-pilha" role="alert" aria-label="Dois projectos desta peça">
      <div>
        <h2>{d.outro_projecto ? "O projecto desta peça no Hub é outro" : "Há duas edições desta peça"}</h2>
        <p className="mut">
          {d.outro_projecto
            ? "Este é uma cópia de uma versão, ou foi começado à parte. Escolhe qual passa a ser o da peça; o outro não se apaga."
            : "Alguém gravou noutro computador. Escolhe com qual ficas; o outro não se apaga."}
        </p>
      </div>
      <div className="corte-linha corte-entre">
        <span>
          <strong>Neste computador</strong> · gravado a {quando(d.local.em)}
        </span>
        <Botao disabled={aFazer} onClick={() => void fazer(() => ficarComOMeu(caminho, pecaId, d))}>
          Ficar com este
        </Botao>
      </div>
      <div className="corte-linha corte-entre">
        <span>
          <strong>No Hub</strong> · guardado a {quando(d.hub.em)}
          {d.hub.quem ? ` por ${d.hub.quem}` : ""}
        </span>
        <Botao disabled={aFazer || !ABRIR_DO_HUB} onClick={() => void trazer(d)}>
          Abrir o do Hub
        </Botao>
      </div>
      {!ABRIR_DO_HUB && (
        <p className="corte-aviso">{AINDA_NAO_ABRE} Se queres ficar com o do Hub, continua no computador onde foi gravado.</p>
      )}
      {erro && <p className="corte-erro">{erro}</p>}
    </section>
  );
}
