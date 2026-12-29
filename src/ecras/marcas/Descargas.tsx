// A descarga à vista: as perguntas antes de escrever (licenças por confirmar, ficheiros que já existem), o andamento e o que
// ficou feito.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Botao } from "../base/componentes";
import { abrirPasta, correr, escolherPasta, fecharDescarga, osQueFaltam, pararDescarga, repetirOsQueFaltam, useDescarga } from "./api";
import { useTextos } from "./Marcas";
import { data, licenca, tamanho } from "./dados";

const MOSTRAR = 6;

export function Descargas() {
  const d = useDescarga();
  const { t, n, lingua, erro } = useTextos();
  const [naoAbriu, setNaoAbriu] = useState(false);
  useEffect(() => setNaoAbriu(false), [d]);
  if (!d) return null;

  if (d.fase === "licencas") {
    return (
      <Pergunta titulo={t("mc.lic.titulo")} fechar={fecharDescarga}>
        <p>{t("mc.lic.sobre")}</p>
        <Nomes nomes={d.ficheiros.map((f) => `${f.nome} (${f.formato}): ${t(`mc.lic.${licenca(f) ?? "falta"}`, { data: f.licenca_valida_ate ? data(f.licenca_valida_ate, lingua) : "" })}`)} />
        <div className="mc-respostas">
          <Botao onClick={fecharDescarga}>{t("mc.cancelar")}</Botao>
          <Botao variante="principal" onClick={() => void escolherPasta(d.pedido)}>{t("mc.continuar")}</Botao>
        </div>
      </Pergunta>
    );
  }
  if (d.fase === "existem") {
    return (
      <Pergunta titulo={t("mc.existem.titulo")} fechar={fecharDescarga}>
        <p>{n("mc.existem", d.nomes.length)}</p>
        <Nomes nomes={d.nomes} />
        <div className="mc-respostas">
          <Botao onClick={fecharDescarga}>{t("mc.cancelar")}</Botao>
          <Botao onClick={() => void correr(d.pedido, "substituir")}>{t("mc.existem.substituir")}</Botao>
          <Botao onClick={() => void correr(d.pedido, "saltar")}>{t("mc.existem.saltar")}</Botao>
          <Botao variante="principal" onClick={() => void correr(d.pedido, "outro_nome")}>{t("mc.existem.outro_nome")}</Botao>
        </div>
      </Pergunta>
    );
  }
  if (d.fase === "a_correr") {
    const total = d.pedido.ficheiros.length;
    const comecou = d.bytesTotal !== null || d.feitos > 0 || d.bytes > 0;
    // Pelos bytes quando se sabem todos; senão pelos ficheiros.
    const parte = d.bytesTotal ? Math.min(1, d.bytes / d.bytesTotal) : d.feitos / total;
    const frase = comecou ? t("mc.d.a_descarregar", { marca: d.pedido.marca.nome, feitos: d.feitos, total }) : t("mc.d.a_preparar");
    return (
      <section className="mc-descarga" aria-label={t("mc.d.titulo")}>
        <div className="cresce">
          {/* O leitor de ecrã ouve cada ficheiro acabado, não cada bocado. */}
          <b role="status">{frase}</b>
          <div className="mc-barra" role="progressbar" aria-label={t("mc.d.titulo")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(parte * 100)}><span style={{ width: `${parte * 100}%` }} /></div>
          {d.bytesTotal !== null && <span className="mut pequeno">{t("mc.d.bytes", { feito: tamanho(d.bytes, lingua), total: tamanho(d.bytesTotal, lingua) })}</span>}
        </div>
        <Botao onClick={pararDescarga} disabled={d.aParar}>{t(d.aParar ? "mc.d.a_parar" : "mc.d.parar")}</Botao>
      </section>
    );
  }
  if (d.fase === "erro") {
    return (
      <section className="mc-descarga" aria-label={t("mc.d.titulo")}>
        <p className="cresce mc-mau" role="alert"><b>{t("mc.d.nao_comecou")}</b> {erro(d.erro)} <span className="mc-detalhe">{d.erro.detalhe}</span></p>
        <Botao onClick={() => void escolherPasta(d.pedido)}>{t("mc.tentar")}</Botao>
        <Botao variante="fantasma" onClick={fecharDescarga}>{t("mc.d.fechar")}</Botao>
      </section>
    );
  }
  const de = (como: string) => d.ficheiros.filter((r) => r.como === como);
  const [feitos, saltados, falhas, parados] = ["descarregado", "saltado", "falhou", "parado"].map(de);
  const faltam = osQueFaltam(d);
  const nomeDe = (id: string) => d.pedido.ficheiros.find((f) => f.id === id)?.nome ?? "";
  return (
    <section className="mc-descarga" aria-label={t("mc.d.titulo")}>
      <div className="cresce">
        <div role="status">
          <b>{n("mc.d.descarregados", feitos.length)}</b>
          {feitos.length + saltados.length > 0 && <span className="mc-caminho">{t("mc.d.em", { pasta: d.pasta })}</span>}
          {saltados.length > 0 && <p>{t("mc.d.saltados", { n: saltados.length })}</p>}
          {parados.length > 0 && <p>{t("mc.d.parados", { n: parados.length })}</p>}
          {falhas.length > 0 && <p className="mc-mau">{t("mc.d.falharam", { n: falhas.length })}</p>}
        </div>
        {falhas.length > 0 && <ul className="mc-falhas">{falhas.map((r) => <li key={r.id}><b>{r.nome || nomeDe(r.id)}</b> {r.erro && erro(r.erro)} {r.erro?.codigo === "disco" && <span className="mc-detalhe">{r.erro.detalhe}</span>}</li>)}</ul>}
        {naoAbriu && <p className="mc-mau" role="alert">{t("mc.d.nao_abri")}</p>}
      </div>
      {faltam.length > 0 && <Botao onClick={() => repetirOsQueFaltam(d)}>{t("mc.d.os_que_faltam")}</Botao>}
      {feitos.length + saltados.length > 0 && <Botao onClick={() => void abrirPasta(d.pasta).catch(() => setNaoAbriu(true))}>{t("mc.d.abrir_pasta")}</Botao>}
      <Botao variante="fantasma" onClick={fecharDescarga}>{t("mc.d.fechar")}</Botao>
    </section>
  );
}

function Nomes({ nomes }: { nomes: string[] }) {
  const { t } = useTextos();
  return (
    <ul className="mc-nomes">
      {nomes.slice(0, MOSTRAR).map((x, i) => <li key={i}>{x}</li>)}
      {nomes.length > MOSTRAR && <li className="mut">{t("mc.e_mais", { n: nomes.length - MOSTRAR })}</li>}
    </ul>
  );
}

/** Uma pergunta que se tem de responder: prende o foco, e Esc é cancelar. */
function Pergunta({ titulo, fechar, children }: { titulo: string; fechar: () => void; children: ReactNode }) {
  const caixa = useRef<HTMLDialogElement>(null);
  // Fecha-se antes de sair da página, senão o foco não volta ao botão de onde se veio.
  useLayoutEffect(() => {
    const c = caixa.current;
    c?.showModal();
    return () => c?.close();
  }, []);
  return (
    <dialog ref={caixa} className="mc-pergunta" aria-labelledby="mc-pergunta" onCancel={(e) => { e.preventDefault(); fechar(); }}>
      <h2 id="mc-pergunta">{titulo}</h2>
      {children}
    </dialog>
  );
}
