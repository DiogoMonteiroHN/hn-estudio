// O separador «Camadas»: por cima na lista é por cima na página.
import { useState } from "react";
import { useLingua } from "../../lingua/lingua";
import { BotaoIc } from "../foto/campos";
import { Seccao } from "../vetor/Painel";
import { nomeLivre } from "./Painel";
import { fazer } from "./trabalho";
import type { Estado } from "./tipos";

export function Camadas({ estado }: { estado: Estado }) {
  const { t } = useLingua();
  const [aMudar, setAMudar] = useState<number | null>(null);
  const { camadas, camada, quantos } = estado;
  return (
    <Seccao id="pg.camadas" nome={t("vt.p.camadas")} accao={<BotaoIc n="mais" nome={t("vt.g.camada_nova")} onClick={() => void fazer("layer.new", { name: nomeLivre(camadas.map((c) => c.name), t("pg.camada")) })} />}>
      <ul className="vetor-pilha pagina-camadas">
        {camadas.map((c, i) => {
          const nome = c.name.replace(/^Layer (?=\d+$)/, `${t("pg.camada")} `);
          return (
            <li key={c.id} aria-current={c.id === camada} data-camada={c.id}>
              <span className="vetor-cor-camada" style={{ background: `rgb(${c.color.join(" ")})` }} />
              {aMudar === c.id ? (
                <input autoFocus className="vetor-hex cresce" defaultValue={nome} aria-label={t("vt.x.nome")} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.currentTarget.value = nome; e.currentTarget.blur(); } }}
                  onBlur={(e) => { const name = e.currentTarget.value.trim(); setAMudar(null); if (name && name !== nome) void fazer("layer.set", { id: c.id, name }); }} />
              ) : <button type="button" className="cresce" title={t("vt.g.camada_actual")} onClick={() => void fazer("layer.activate", { id: c.id })} onDoubleClick={() => setAMudar(c.id)}>{nome}</button>}
              <BotaoIc n={c.visible ? "olho" : "olho_fechado"} nome={`${t("vt.x.mostrar")}: ${nome}`} aria-pressed={c.visible} onClick={() => void fazer("layer.set", { id: c.id, visible: !c.visible })} />
              <BotaoIc n="cadeado" className={c.locked ? "" : "vetor-apagado"} nome={`${t("vt.x.trancar")}: ${nome}`} aria-pressed={c.locked} onClick={() => void fazer("layer.set", { id: c.id, locked: !c.locked })} />
              <BotaoIc n="subir" nome={`${t("f.subir")}: ${nome}`} disabled={i === 0} onClick={() => void fazer("layer.move", { id: c.id, to: i - 1 })} />
              <BotaoIc n="descer" nome={`${t("f.descer")}: ${nome}`} disabled={i === camadas.length - 1} onClick={() => void fazer("layer.move", { id: c.id, to: i + 1 })} />
              <BotaoIc n="lixo" nome={`${t("vt.x.apagar")}: ${nome}`} disabled={camadas.length < 2} onClick={() => void fazer("layer.delete", { id: c.id })} />
            </li>
          );
        })}
      </ul>
      <p className="mut sem-espaco">{t(quantos ? "vt.g.camada_actual" : "pg.camada_nome")}</p>
    </Seccao>
  );
}
