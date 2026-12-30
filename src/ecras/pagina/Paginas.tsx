// A coluna das páginas: as folhas por ordem, com o desenho de cada uma. Clica-se para lá ir; em baixo, as páginas-mestras.
import { useEffect, useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import { BotaoIc } from "../foto/campos";
import { nomeDaMestra } from "./comandos";
import { estaAMeio, fazer, miniatura, mostrarFolha, mudarDeMesa, usePagina } from "./trabalho";
import type { Folha } from "./tipos";

const LADO = 160;
/** O nome da folha na coluna: «1», «2 – 3». */
export const nomeDaFolha = (f: Folha) => [f.paginas[0], f.paginas[f.paginas.length - 1]].map((p) => p.nome).filter((n, i, v) => n && v.indexOf(n) === i).join(" – ");

export function Paginas({ folha: aqui, inserir }: { folha: number; inserir: () => void }) {
  const { t } = useLingua();
  const { estado } = usePagina();
  const [desenhos, setDesenhos] = useState<Record<number, string>>({});
  const caixa = useRef<HTMLUListElement>(null);
  const chave = estado ? `${estado.abertura}.${estado.aEditarMestras}` : "";
  const [descida, setDescida] = useState(0);
  const jaFeitas = useRef(new Map<number, string>());
  useEffect(() => { setDesenhos({}); jaFeitas.current.clear(); }, [chave]);
  // Só se desenham as que se vêem na coluna, uma de cada vez, e depois de a mão parar: um catálogo tem dezenas.
  useEffect(() => {
    if (!estado || !caixa.current) return;
    let vivo = true;
    const relogio = setTimeout(async () => {
      const moldura = caixa.current!.getBoundingClientRect();
      for (const li of [...caixa.current!.querySelectorAll<HTMLElement>("[data-folha]")]) {
        const r = li.getBoundingClientRect();
        if (r.bottom < moldura.top - 200 || r.top > moldura.bottom + 200) continue;
        while (vivo && estaAMeio()) await new Promise((ok) => setTimeout(ok, 200));
        if (!vivo) return;
        const i = Number(li.dataset.folha);
        const versao = `${chave}.${estado.revisao}`;
        if (jaFeitas.current.get(i) === versao) continue; // descer a coluna não volta a desenhar o que já está em dia
        const d = await miniatura(i, LADO);
        if (!vivo) return;
        if (d) { jaFeitas.current.set(i, versao); setDesenhos((x) => ({ ...x, [i]: d })); }
      }
    }, 300);
    return () => { vivo = false; clearTimeout(relogio); };
  }, [estado?.revisao, chave, aqui, descida]);
  useEffect(() => { caixa.current?.querySelector(`[data-folha="${aqui}"]`)?.scrollIntoView({ block: "nearest" }); }, [aqui]);
  if (!estado) return null;
  const nasMestras = estado.aEditarMestras;
  return (
    <aside className="pagina-coluna" aria-label={t("pg.menu.paginas")}>
      <ul ref={caixa} className="pagina-folhas" onScroll={(e) => setDescida(Math.round(e.currentTarget.scrollTop / 80))}>
        {estado.folhas.map((f, i) => {
          const nome = nasMestras ? nomeDaMestra(estado.mestras[i]?.label ?? "") : nomeDaFolha(f);
          const m = [...new Set(f.paginas.map((p) => p.mestra).filter((x): x is string => !!x))].map((x) => x.split("-")[0]).join(" ");
          return (
            <li key={i} data-folha={i}>
              <button type="button" aria-current={i === aqui} aria-label={t(nasMestras ? "pg.mestra_n" : "pg.pagina_n", { n: nome })} onClick={() => mostrarFolha(i)}>
                <span className="pagina-miniatura" style={{ aspectRatio: `${f.caixa[2] - f.caixa[0]} / ${f.caixa[3] - f.caixa[1]}` }}>{desenhos[i] && <img src={desenhos[i]} alt="" />}</span>
                <span>{nome}{!nasMestras && m && <small className="mut" title={t("pg.x.mestra")}> {m}</small>}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {!nasMestras && <div className="pagina-accoes"><BotaoIc n="mais" nome={t("pg.inserir")} onClick={inserir} /><BotaoIc n="lixo" nome={t("pg.apagar_esta")} disabled={estado.paginas <= (estado.folhas[aqui]?.paginas.length ?? 1)} onClick={() => void fazer("layout.pages.delete", { pages: estado.folhas[aqui].paginas.map((p) => p.indice) })} /></div>}
      <div className="pagina-mestras">
        <b>{t("pg.mestras")}</b>
        {estado.mestras.map((m, i) => <button key={m.id} type="button" aria-pressed={nasMestras && i === aqui} data-mestra={m.label} title={t("pg.editar_mestras")} onClick={() => (nasMestras ? mostrarFolha(i) : void mudarDeMesa(true, m.label, i))}>{nomeDaMestra(m.label)}</button>)}
        {nasMestras && <button type="button" className="pagina-sair" onClick={() => void mudarDeMesa(false)}>{t("pg.sair_da_mestra")}</button>}
      </div>
    </aside>
  );
}
