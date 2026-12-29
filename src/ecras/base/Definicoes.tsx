// Definições do Estúdio: aspecto, língua, ligação ao Hub e versão. Só o que já se pode mudar.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { LINGUAS, escolherLingua, lerLingua, useLingua } from "../../lingua/lingua";
import { useSessaoDoHub } from "../inicio/hub";
import { Botao, Cabecalho, Cartao, EstadoHub } from "./componentes";
import { ENSAIO } from "./ensaio";
import { useNavegacao } from "./navegacao";

export function Definicoes() {
  const nav = useNavegacao();
  const { t, escolhida, daConta } = useLingua();
  const { quem, sair } = useSessaoDoHub();
  const [versao, setVersao] = useState<string | null>(null);
  useEffect(() => {
    invoke<string>("versao_do_editor").then(setVersao).catch(() => undefined);
  }, []);
  const nomeDaConta = LINGUAS.find((l) => l.id === daConta)?.nome;

  return (
    <div className="ecra definicoes">
      <Cabecalho titulo={t("m.definicoes")} />
      <Cartao titulo={t("defs.aspecto")}>
        <div className="segmentos" role="group" aria-label={t("defs.aspecto")}>
          {(["claro", "escuro"] as const).map((x) => (
            <button key={x} type="button" aria-pressed={nav.tema === x} onClick={() => nav.mudarTema(x)}>{t(`defs.${x}`)}</button>
          ))}
        </div>
      </Cartao>
      <Cartao titulo={t("lingua")}>
        <select className="botao botao-secundario" aria-label={t("lingua")} value={escolhida ?? ""} onChange={(e) => escolherLingua(lerLingua(e.target.value))}>
          <option value="">{nomeDaConta ? t("defs.lingua.da_conta", { lingua: nomeDaConta }) : t("defs.lingua.sem_conta")}</option>
          {LINGUAS.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
        </select>
        <p className="mut sem-espaco">{t("defs.lingua.parcial")}</p>
      </Cartao>
      <Cartao titulo={t("defs.hub")}>
        <div className="definicoes-linha">
          <EstadoHub estado={nav.ligacaoHub} />
          {quem && <span className="mut">{t("defs.hub.como", { nome: quem.nome ?? quem.email })}</span>}
          <span className="cresce" />
          {quem ? <Botao onClick={() => void sair()}>{t("defs.hub.sair")}</Botao> : <Botao onClick={() => nav.ir("hoje")}>{t("entrar.entrar")}</Botao>}
        </div>
      </Cartao>
      <Cartao titulo={t("defs.versao")}>
        <p className="sem-espaco">{[versao, ENSAIO && t("ensaio")].filter(Boolean).join(" · ") || "—"}</p>
        {ENSAIO && <p className="mut sem-espaco">{t("ensaio.sobre")}</p>}
      </Cartao>
    </div>
  );
}
