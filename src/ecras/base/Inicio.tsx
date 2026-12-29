// O Início do Estúdio: a grelha dos módulos e o último projecto. Só mostra o que existe: os números são os da fila do Hub
// de quem entrou, e um módulo por fazer diz «Em breve» sem ser um botão.
import { useEffect, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import { esperarGravacao, projectoAbrir } from "../corte/projecto";
import { projectoDaPeca } from "../inicio/guardado";
import { useFilaDoHub, useSessaoDoHub } from "../inicio/hub";
import { abrirNoMontar, lerUltimo } from "../montar/abrirProjecto";
import { Icone } from "./Icone";
import { MODULOS, porFazer } from "./modulos";
import { useNavegacao } from "./navegacao";

export function Inicio() {
  const nav = useNavegacao();
  const { t } = useLingua();
  const { quem } = useSessaoDoHub();
  const { pecas } = useFilaDoHub(!!quem);
  const contas: Record<string, number> = porFazer(pecas);

  return (
    <div className="inicio">
      <h1 className="so-leitor">HN Estúdio</h1>
      <ul className="inicio-grelha" aria-label={t("inicio.modulos")}>
        {MODULOS.map(({ id, nome, icone, abre, cor }) => {
          const n = contas[id] ?? 0;
          const quantas = n === 1 ? t("inicio.por_fazer.um") : t("inicio.por_fazer", { n });
          const dentro = (
            <>
              <span className={`inicio-icone cor-${cor}`}>
                <Icone nome={icone} tamanho={36} />
                {n > 0 && <b className="inicio-conta" title={quantas}>{n}</b>}
              </span>
              <span className="inicio-nome">{t(nome)}</span>
            </>
          );
          return (
            <li key={id}>
              {abre ? (
                <button type="button" className="inicio-modulo" onClick={() => nav.ir(abre)} aria-label={n > 0 ? `${t(nome)}, ${quantas}` : undefined}>{dentro}</button>
              ) : (
                <div className="inicio-modulo por-vir">
                  {dentro}
                  <span className="inicio-breve">{t("em_breve")}</span>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <Continuar />
    </div>
  );
}

/** O último projecto aberto no Montar neste computador, se ainda abrir. */
function Continuar() {
  const nav = useNavegacao();
  const { t } = useLingua();
  const [ultimo, setUltimo] = useState<{ caminho: string; titulo: string } | null>(null);
  useEffect(() => {
    const caminho = lerUltimo();
    if (!caminho) return;
    let vivo = true;
    esperarGravacao(caminho)
      .then(() => projectoAbrir(caminho))
      .then((p) => vivo && setUltimo({ caminho, titulo: p.peca.titulo }))
      .catch(() => undefined); // apagado ou num disco desligado: não há o que continuar
    return () => {
      vivo = false;
    };
  }, []);
  if (!ultimo) return null;
  // A peça escolhida só se larga se o projecto não for o dela (ver abrirNoMontar).
  const daPeca = nav.peca && (nav.peca.projecto ?? projectoDaPeca(nav.peca.id)) === ultimo.caminho;
  return (
    <button type="button" className="inicio-continuar" onClick={() => (daPeca ? nav.ir("montar") : abrirNoMontar(nav, ultimo.caminho))}>
      <Icone nome="video" tamanho={24} />
      <span>
        <span className="mut">{t("inicio.continuar")}</span>
        <b>{ultimo.titulo}</b>
      </span>
    </button>
  );
}
