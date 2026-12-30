// O separador «Marca»: as cores e os logótipos que estão no Hub (Marketing → Marcas), e o que se guarda no próprio desenho:
// amostras, símbolos e pincéis.
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import type { LogoDaMarca } from "../capa/marca";
import { coresDeDestaque } from "../capa/marca";
import { BotaoIc } from "../foto/campos";
import type { Marcas } from "./doHub";
import { Escolha, Seccao } from "./Painel";
import { motor } from "./motor";
import { nomeDaAmostra, nomeVisivel } from "./nomes";
import { fazer, mudarOpcao, type Estado } from "./trabalho";

/** O que o motor sabe abrir. */
export const ABRE = ["svg", "ai", "eps", "pdf", "png", "jpg", "jpeg", "webp"];
export const lerLogotipo = async (l: LogoDaMarca) => new Uint8Array((await invoke<ArrayBuffer | number[]>("hub_marca_ficheiro", { id: l.id })) as ArrayBuffer);

interface AmostraDoMotor { name: string; kind: string; hex?: string; global?: boolean; spot?: boolean }
export function Marca({ estado, marcas, porLogotipo }: { estado: Estado; marcas: Marcas; porLogotipo: (l: LogoDaMarca) => void }) {
  const { t } = useLingua();
  const { marca } = marcas;
  const [amostras, setAmostras] = useState<AmostraDoMotor[]>([]);
  const [simbolos, setSimbolos] = useState<{ name: string; instances: number }[]>([]);
  const [pinceis, setPinceis] = useState<{ name: string; type: string }[]>([]);
  const [estilos, setEstilos] = useState<{ name: string; fill: string; stroke: string }[]>([]);
  useEffect(() => {
    let vivo = true;
    void Promise.all([motor.ler<{ swatches: AmostraDoMotor[] }>("swatch.list"), motor.ler<{ symbols: typeof simbolos }>("symbol.list"), motor.ler<{ brushes: typeof pinceis }>("brush.list"), motor.ler<{ styles: typeof estilos }>("graphicStyle.list")]).then(([a, s, p, g]) => {
      if (!vivo) return;
      setAmostras(a.swatches.filter((x) => x.kind === "color" && x.hex && !x.name.startsWith("[")));
      setSimbolos(s.symbols);
      setPinceis(p.brushes);
      setEstilos(g.styles);
    }, () => undefined);
    return () => { vivo = false; };
  }, [estado.revisao, estado.abertura]);
  const lida = marca.tipo === "lida" ? marca.marca : null;
  const cores = lida ? coresDeDestaque(lida) : [];
  const n = estado.documento.selection.length as number;
  const pintar = (p: Record<string, unknown>) => void fazer(estado.tintas.fillActive ? "paint.setFill" : "paint.setStroke", p);
  const porCores = async () => { for (const c of cores) if (!amostras.some((a) => a.name === c.nome)) await fazer("swatch.new", { name: c.nome, color: c.hex, global: true }); };
  return (
    <>
      <Seccao id="marca" nome={lida?.nome ?? t("vt.p.marca")}>
        {marcas.marcas.length > 1 && marcas.codigo && <Escolha nome={t("vt.x.marca")} valor={marcas.codigo} de={marcas.marcas.map((m) => [m.codigo, m.nome])} onMudar={marcas.escolher} />}
        {!lida ? <p className="mut sem-espaco">{marcas.erro ?? (marca.tipo === "indisponivel" ? marca.motivo : t(marcas.quem ? "hub.a_ligar" : "vt.g.sem_marca"))}</p> : (
          <>
            <div className="foto-amostras">{cores.map((c) => <button key={c.hex} type="button" title={`${c.nome} ${c.hex}`} aria-label={c.nome} style={{ background: c.hex }} onClick={() => pintar({ color: c.hex })} />)}</div>
            <button type="button" className="botao botao-secundario" onClick={() => void porCores()}>{t("vt.x.guardar_marca")}</button>
            {lida.logotipos.some((l) => ABRE.includes(l.formato.toLowerCase())) && (
              <ul className="vetor-lista" aria-label={t("vt.g.logotipos")}>{lida.logotipos.filter((l) => ABRE.includes(l.formato.toLowerCase())).map((l) => <li key={l.id}><button type="button" onClick={() => porLogotipo(l)}><span className="cresce">{l.nome}</span><span className="mut">{l.formato}</span></button></li>)}</ul>
            )}
          </>
        )}
      </Seccao>
      <Seccao id="amostras" nome={t("vt.p.amostras")} accao={<BotaoIc n="mais" nome={t("vt.x.guardar_amostra")} onClick={() => void fazer("swatch.new", { global: true })} />}>
        <div className="foto-amostras">{amostras.map((a) => <button key={a.name} type="button" title={nomeDaAmostra(a.name, a.hex)} aria-label={nomeDaAmostra(a.name, a.hex)} className={a.global ? "vetor-global" : ""} style={{ background: a.hex }} onClick={(e) => (e.altKey ? void fazer("swatch.delete", { names: [a.name] }) : pintar({ swatch: a.name }))} />)}</div>
      </Seccao>
      <Seccao id="simbolos" nome={t("vt.p.simbolos")} aberta={false} accao={<BotaoIc n="mais" nome={t("vt.x.novo_simbolo")} disabled={!n} onClick={() => void fazer("symbol.new", { name: `${t("vt.n.simbolo")} ${simbolos.length + 1}` })} />}>
        <ul className="vetor-lista">{simbolos.map((s) => <li key={s.name}><button type="button" onClick={() => void fazer("symbol.place", { name: s.name })}><span className="cresce">{nomeVisivel(t, s.name)}</span><span className="mut">{s.instances}</span></button></li>)}</ul>
      </Seccao>
      <Seccao id="estilos" nome={t("vt.p.estilos")} aberta={false} accao={<BotaoIc n="mais" nome={t("vt.x.novo_estilo")} disabled={!n} onClick={() => void fazer("graphicStyle.new", { name: `${t("vt.n.estilo")} ${estilos.length + 1}` })} />}>
        {/* Com a ferramenta de estilo dos símbolos na mão, o estilo é o que ela vai pintar; senão aplica-se ao que está escolhido. */}
        <ul className="vetor-lista">{estilos.map((s) => <li key={s.name}><button type="button" data-estilo={s.name} aria-pressed={estado.opcoes?.style === s.name} disabled={!n && estado.ferramenta !== "symbolStyler"} onClick={() => void (estado.ferramenta === "symbolStyler" ? mudarOpcao({ style: s.name }) : fazer("graphicStyle.apply", { name: s.name }))}><span className={`vetor-quadrado ${s.fill === "None" ? "vetor-sem-cor" : ""}`} style={{ background: s.fill === "None" ? undefined : s.fill, borderColor: s.stroke === "None" ? undefined : s.stroke }} /><span className="cresce">{nomeVisivel(t, s.name)}</span></button></li>)}</ul>
      </Seccao>
      <Seccao id="pinceis" nome={t("vt.p.pinceis")} aberta={false}>
        <ul className="vetor-lista">{pinceis.map((p) => <li key={p.name}><button type="button" onClick={() => void fazer("brush.apply", { name: p.name })}><span className="cresce">{nomeVisivel(t, p.name)}</span></button></li>)}</ul>
      </Seccao>
    </>
  );
}
