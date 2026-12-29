// A janela que um menu abre: fica ao lado da imagem, sem a tapar, e o que se mexe vê-se logo. Só fica com «Aplicar».
import { useState } from "react";
import { useLingua } from "../../lingua/lingua";
import { Botao } from "../base/componentes";
import type { CorDaMarca } from "../capa/marca";
import { accaoDe, camposDa } from "./accoes";
import { ajusteDe } from "./ajustes";
import { Quadros } from "./Quadros";
import { BotaoIc } from "./campos";
import { Campos } from "./campos-das-janelas";
import { EFEITOS, type EfeitoNaJanela } from "./efeitos";
import { aplicarAccao, cancelarAccao, mudarAccao, reporAccao, situacao, verAntes } from "./janelas";
import { mesaAgora, useMesa } from "./mesa";

export function JanelaDaAccao({ daMarca }: { daMarca: CorDaMarca[] }) {
  const { t } = useLingua();
  const { accao: j } = useMesa();
  const x = j && accaoDe(j.id);
  if (!j || !x) return null;
  const nome = t(x.nome).replace(/…$/, "");
  const agora = () => mesaAgora().accao?.valores ?? j.valores;
  const ajuste = ajusteDe(x.ajuste);
  const mudar = (v: Record<string, unknown>) => {
    // Com a corrente fechada, um lado leva o outro atrás.
    const { largura, altura } = j.antes;
    if (x.id === "image.imageSize") {
      const manter = v.manter ?? j.valores.manter;
      if (manter && (v.width !== undefined || v.manter)) v = { ...v, height: Math.max(1, Math.round((Number(v.width ?? j.valores.width) * altura) / largura)) };
      else if (manter && v.height !== undefined) v = { ...v, width: Math.max(1, Math.round((Number(v.height) * largura) / altura)) };
    }
    // A cor escolhida à mão toma o lugar das que se apanharam na imagem.
    if (x.pontos && v.color) v = { ...v, points: undefined, subtractPoints: undefined };
    mudarAccao(v);
  };
  return (
    <section
      className={`foto-accao ${x.janela === "efeitos" ? "larga" : ""}`} role="dialog" aria-label={nome} data-janela={x.id}
      onKeyDown={(e) => {
        const el = e.target as HTMLElement;
        if (e.key === "Enter" && !el.closest("button, select") ) { e.preventDefault(); e.stopPropagation(); el.blur(); void aplicarAccao(); }
      }}
    >
      <header><h2>{nome}</h2><BotaoIc n="fechar" nome={t("f.cancelar")} onClick={() => void cancelarAccao()} /></header>
      <div className="foto-accao-meio foto-painel-campos">
        {x.pontos && <p className="mut pequeno sem-espaco">{t("f.jan.pontos")}</p>}
        {x.gestos && <p className="mut pequeno sem-espaco">{t(x.gestos === "tracos" ? "f.dl.como" : "f.pi.como")}</p>}
        {x.janela === "efeitos" ? <Efeitos valores={j.valores.efeitos as Record<string, EfeitoNaJanela>} daMarca={daMarca} />
          : ajuste ? <Quadros ajuste={ajuste} valores={j.valores} daMarca={daMarca} mudar={mudar} agora={agora} />
          : <Campos campos={camposDa(x, situacao(j.antes))} valores={j.valores} daMarca={daMarca} mudar={mudar} agora={agora} />}
      </div>
      <footer>
        {!x.semPrevia && <label className="foto-visto"><input type="checkbox" data-opcao="previa" checked={j.previa} onChange={(e) => verAntes(e.target.checked)} />{t("f.jan.previa")}</label>}
        <Botao onClick={reporAccao}>{t("f.jan.repor")}</Botao>
        <span className="cresce" />
        <Botao onClick={() => void cancelarAccao()}>{t("f.cancelar")}</Botao>
        <Botao variante="principal" onClick={() => void aplicarAccao()}>{t("f.aplicar")}</Botao>
      </footer>
    </section>
  );
}

function Efeitos({ valores, daMarca }: { valores: Record<string, EfeitoNaJanela>; daMarca: CorDaMarca[] }) {
  const { t } = useLingua();
  const primeiro = mesaAgora().accao?.valores.abrir as string | undefined;
  const [qual, setQual] = useState(primeiro ?? EFEITOS.find((e) => valores[e.id].ligado)?.id ?? "dropShadow");
  const e = EFEITOS.find((x) => x.id === qual)!;
  const por = (id: string, x: Partial<EfeitoNaJanela>) => {
    const agora = mesaAgora().accao!.valores.efeitos as Record<string, EfeitoNaJanela>;
    mudarAccao({ efeitos: { ...agora, [id]: { ...agora[id], ...x } } });
  };
  return (
    <div className="foto-efeitos">
      <ul>
        {EFEITOS.map((x) => (
          <li key={x.id} className={qual === x.id ? "escolhido" : ""}>
            <input type="checkbox" aria-label={t("f.fx.ligar", { nome: t(x.nome) })} data-efeito={x.id} checked={valores[x.id].ligado} onChange={(ev) => { setQual(x.id); por(x.id, { ligado: ev.target.checked }); }} />
            <button type="button" aria-pressed={qual === x.id} onClick={() => { setQual(x.id); if (!valores[x.id].ligado) por(x.id, { ligado: true }); }}>{t(x.nome)}</button>
          </li>
        ))}
      </ul>
      <div className="foto-painel-campos"><b>{t(e.nome)}</b>
        <Campos
          key={qual} campos={e.campos} valores={valores[qual].valores} daMarca={daMarca} agora={() => (mesaAgora().accao!.valores.efeitos as Record<string, EfeitoNaJanela>)[qual].valores}
          mudar={(v) => por(qual, { ligado: true, valores: { ...(mesaAgora().accao!.valores.efeitos as Record<string, EfeitoNaJanela>)[qual].valores, ...v } })}
        />
      </div>
    </div>
  );
}
