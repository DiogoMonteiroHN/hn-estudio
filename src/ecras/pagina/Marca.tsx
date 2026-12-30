// O separador «Marca»: as cores e os logótipos que estão no Hub (Marketing → Marcas), e as amostras deste documento.
import { useState } from "react";
import { useLingua } from "../../lingua/lingua";
import { coresDeDestaque, type LogoDaMarca } from "../capa/marca";
import { BotaoIc } from "../foto/campos";
import type { Marcas } from "../vetor/doHub";
import { ABRE } from "../vetor/Marca";
import { Escolha, Seccao } from "../vetor/Painel";
import { CorNova, EscolherAmostra } from "./Cor";
import { nomeDe } from "./mensagens";
import { estaAEscrever, fazer, tentar } from "./trabalho";
import type { Estado } from "./tipos";

/** Pinta o que está à mão: as letras de quem escreve, senão o fundo ou o traço do objecto. */
const pintar = (swatch: string, traco: boolean) => void (estaAEscrever() ? fazer("type.char", { attrs: { fill: swatch } }) : fazer(traco ? "object.stroke" : "object.fill", { swatch }));

export function Marca({ estado, marcas, porLogotipo }: { estado: Estado; marcas: Marcas; porLogotipo: (l: LogoDaMarca) => void }) {
  const { t } = useLingua();
  const [traco, setTraco] = useState(false);
  const [nova, setNova] = useState(false);
  /** A cor que se quis apagar e está em uso, e a que fica no lugar dela. */
  const [aTrocar, setATrocar] = useState<{ nome: string; por: string } | null>(null);
  const apagar = async (name: string) => {
    const r = await tentar("swatch.delete", { name });
    if ("feito" in r) return setATrocar(null);
    if (r.erro.codigo === "cor_em_uso") return setATrocar({ nome: name, por: "[Black]" });
    void fazer("swatch.delete", { name }); // outro erro: diz-se como os outros
  };
  const { marca } = marcas;
  const lida = marca.tipo === "lida" ? marca.marca : null;
  const cores = lida ? coresDeDestaque(lida) : [];
  const serve = estado.quantos > 0 || !!estado.texto;
  /** A cor da marca entra no documento com o nome dela; a segunda vez já lá está. */
  const amostraDe = async (c: { nome: string; hex: string }) => {
    const ja = estado.amostras.find((a) => a.nome === c.nome && a.hex?.toLowerCase() === c.hex.toLowerCase());
    if (ja) return ja.nome;
    const r = await tentar<{ name: string }>("swatch.create", { name: c.nome, color: c.hex });
    return "feito" in r ? r.feito.name : null;
  };
  const guardar = async () => { for (const c of cores) await amostraDe(c); };
  return (
    <>
      <div className="segmentos" role="group" aria-label={t("pg.pintar")}>{[false, true].map((s) => <button key={String(s)} type="button" aria-pressed={traco === s} onClick={() => setTraco(s)}>{t(s ? "vt.p.traco" : "vt.p.preenchimento")}</button>)}</div>
      <Seccao id="pg.marca" nome={lida?.nome ?? t("vt.p.marca")}>
        {marcas.marcas.length > 1 && marcas.codigo && <Escolha nome={t("vt.x.marca")} valor={marcas.codigo} de={marcas.marcas.map((m) => [m.codigo, m.nome])} onMudar={marcas.escolher} />}
        {!lida ? <p className="mut sem-espaco">{marcas.erro ?? (marca.tipo === "indisponivel" ? marca.motivo : t(marcas.quem ? "hub.a_ligar" : "vt.g.sem_marca"))}</p> : (
          <>
            <div className="foto-amostras">{cores.map((c) => <button key={c.hex} type="button" disabled={!serve} title={`${c.nome} ${c.hex}`} aria-label={c.nome} style={{ background: c.hex }} onClick={() => void amostraDe(c).then((a) => { if (a) pintar(a, traco); })} />)}</div>
            <button type="button" className="botao botao-secundario" onClick={() => void guardar()}>{t("vt.x.guardar_marca")}</button>
            <ul className="vetor-lista" aria-label={t("vt.g.logotipos")}>{lida.logotipos.filter((l) => ABRE.includes(l.formato.toLowerCase())).map((l) => <li key={l.id}><button type="button" onClick={() => porLogotipo(l)}><span className="cresce">{l.nome}</span><span className="mut">{l.formato}</span></button></li>)}</ul>
          </>
        )}
      </Seccao>
      <Seccao id="pg.amostras" nome={t("vt.p.amostras")} accao={<BotaoIc n="mais" nome={t("pg.cor_nova")} aria-expanded={nova} onClick={() => setNova(!nova)} />}>
        {nova && <CorNova estado={estado} feita={() => setNova(false)} />}
        {aTrocar && estado.amostras.some((a) => a.nome === aTrocar.nome) && (
          <div role="alert" data-trocar-cor>
            <p className="sem-espaco">{t("pg.erro.cor_em_uso", { detalhe: aTrocar.nome })}</p>
            <EscolherAmostra nome={t("pg.trocar_por")} valor={aTrocar.por} estado={{ ...estado, amostras: estado.amostras.filter((a) => a.nome !== aTrocar.nome && a.nome !== "[None]") }} onMudar={(por) => setATrocar({ ...aTrocar, por })} />
            <div className="pagina-botoes">
              <button type="button" className="botao botao-secundario" onClick={() => { void fazer("swatch.delete", { name: aTrocar.nome, por: aTrocar.por }); setATrocar(null); }}>{t("pg.trocar_e_apagar")}</button>
              <button type="button" className="botao botao-secundario" onClick={() => setATrocar(null)}>{t("f.cancelar")}</button>
            </div>
          </div>
        )}
        <ul className="vetor-lista pagina-estilos">{estado.amostras.map((a) => (
          <li key={a.nome}>
            <button type="button" disabled={!serve} onClick={() => pintar(a.nome, traco)}><span className={`vetor-quadrado ${a.nome !== "[None]" && a.hex ? "" : "vetor-sem-cor"}`} style={{ background: a.hex ?? undefined }} /><span className="cresce">{nomeDe(t, a.nome)}</span></button>
            {!a.nome.startsWith("[") && <BotaoIc n="lixo" nome={`${t("vt.x.apagar")}: ${a.nome}`} onClick={() => void apagar(a.nome)} />}
          </li>
        ))}</ul>
      </Seccao>
    </>
  );
}
