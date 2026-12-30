// A descarga à vista: as perguntas antes de escrever (licenças por confirmar, ficheiros que já existem), o andamento e o que
// ficou feito.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Botao } from "../base/componentes";
import { abrirPasta, correr, escolherPasta, fecharDescarga, osQueFaltam, pararDescarga, repetirOsQueFaltam, useDescarga, type Erro, type Resultado, type SeExistir } from "./api";
import { useTextos } from "./Marcas";
import { data, licenca, tamanho } from "./dados";

const MOSTRAR = 6;

export function Descargas() {
  const d = useDescarga();
  const { t, lingua, erro } = useTextos();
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
  if (d.fase === "existem") return <JaExistem nomes={d.nomes} fechar={fecharDescarga} responder={(r) => void correr(d.pedido, r)} />;
  if (d.fase === "a_correr") {
    const total = d.pedido.ficheiros.length;
    const comecou = d.bytesTotal !== null || d.feitos > 0 || d.bytes > 0;
    const frase = comecou ? t("mc.d.a_descarregar", { marca: d.pedido.marca.nome, feitos: d.feitos, total }) : t("mc.d.a_preparar");
    return <Andamento d={{ ...d, total }} frase={frase} parar={pararDescarga} />;
  }
  if (d.fase === "erro") return <NaoComecou erro={d.erro} frase={erro(d.erro)} tentar={() => void escolherPasta(d.pedido)} fechar={fecharDescarga} />;
  const nomeDe = (id: string) => d.pedido.ficheiros.find((f) => f.id === id)?.nome ?? "";
  return <Resumo pasta={d.pasta} ficheiros={d.ficheiros} nomeDe={nomeDe} dizer={erro} repetir={osQueFaltam(d).length > 0 ? () => repetirOsQueFaltam(d) : null} fechar={fecharDescarga} />;
}

// As peças da descarga, sem saberem de quem é: a Biblioteca usa as mesmas.

export function JaExistem({ nomes, fechar, responder }: { nomes: string[]; fechar: () => void; responder: (r: SeExistir) => void }) {
  const { t, n } = useTextos();
  return (
    <Pergunta titulo={t("mc.existem.titulo")} fechar={fechar}>
      <p>{n("mc.existem", nomes.length)}</p>
      <Nomes nomes={nomes} />
      <div className="mc-respostas">
        <Botao onClick={fechar}>{t("mc.cancelar")}</Botao>
        <Botao onClick={() => responder("substituir")}>{t("mc.existem.substituir")}</Botao>
        <Botao onClick={() => responder("saltar")}>{t("mc.existem.saltar")}</Botao>
        <Botao variante="principal" onClick={() => responder("outro_nome")}>{t("mc.existem.outro_nome")}</Botao>
      </div>
    </Pergunta>
  );
}

export function Andamento({ d, frase, parar }: { d: { feitos: number; total: number; bytes: number; bytesTotal: number | null; aParar: boolean }; frase: string; parar: () => void }) {
  const { t, lingua } = useTextos();
  // Pelos bytes quando se sabem todos; senão pelos ficheiros.
  const parte = d.bytesTotal ? Math.min(1, d.bytes / d.bytesTotal) : d.total ? d.feitos / d.total : 0;
  return (
    <section className="mc-descarga" aria-label={t("mc.d.titulo")}>
      <div className="cresce">
        {/* O leitor de ecrã ouve cada ficheiro acabado, não cada bocado. */}
        <b role="status">{frase}</b>
        <div className="mc-barra" role="progressbar" aria-label={t("mc.d.titulo")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(parte * 100)}><span style={{ width: `${parte * 100}%` }} /></div>
        {d.bytesTotal !== null && <span className="mut pequeno">{t("mc.d.bytes", { feito: tamanho(d.bytes, lingua), total: tamanho(d.bytesTotal, lingua) })}</span>}
      </div>
      <Botao onClick={parar} disabled={d.aParar}>{t(d.aParar ? "mc.d.a_parar" : "mc.d.parar")}</Botao>
    </section>
  );
}

export function NaoComecou({ erro, frase, tentar, fechar }: { erro: Erro; frase: string; tentar: () => void; fechar: () => void }) {
  const { t } = useTextos();
  return (
    <section className="mc-descarga" aria-label={t("mc.d.titulo")}>
      <p className="cresce mc-mau" role="alert"><b>{t("mc.d.nao_comecou")}</b> {frase} <span className="mc-detalhe">{erro.detalhe}</span></p>
      <Botao onClick={tentar}>{t("mc.tentar")}</Botao>
      <Botao variante="fantasma" onClick={fechar}>{t("mc.d.fechar")}</Botao>
    </section>
  );
}

/** O que ficou feito, o que falhou e porquê. `children`: o que só um dos módulos tem para dizer. */
export function Resumo({ pasta, ficheiros, nomeDe, dizer, repetir, fechar, children }: {
  pasta: string; ficheiros: Resultado[]; nomeDe: (id: string) => string; dizer: (e: Erro) => string; repetir: (() => void) | null; fechar: () => void; children?: ReactNode;
}) {
  const { t, n } = useTextos();
  const [naoAbriu, setNaoAbriu] = useState(false);
  useEffect(() => setNaoAbriu(false), [ficheiros]);
  const [feitos, saltados, falhas, parados] = ["descarregado", "saltado", "falhou", "parado"].map((como) => ficheiros.filter((r) => r.como === como));
  return (
    <section className="mc-descarga" aria-label={t("mc.d.titulo")}>
      <div className="cresce">
        <div role="status">
          <b>{n("mc.d.descarregados", feitos.length)}</b>
          {feitos.length + saltados.length > 0 && <span className="mc-caminho">{t("mc.d.em", { pasta })}</span>}
          {saltados.length > 0 && <p>{t("mc.d.saltados", { n: saltados.length })}</p>}
          {parados.length > 0 && <p>{t("mc.d.parados", { n: parados.length })}</p>}
          {falhas.length > 0 && <p className="mc-mau">{t("mc.d.falharam", { n: falhas.length })}</p>}
        </div>
        {falhas.length > 0 && <ul className="mc-falhas">{falhas.map((r) => <li key={r.id}><b>{r.nome || nomeDe(r.id)}</b> {r.erro && dizer(r.erro)} {r.erro?.codigo === "disco" && <span className="mc-detalhe">{r.erro.detalhe}</span>}</li>)}</ul>}
        {children}
        {naoAbriu && <p className="mc-mau" role="alert">{t("mc.d.nao_abri")}</p>}
      </div>
      {repetir && <Botao onClick={repetir}>{t("mc.d.os_que_faltam")}</Botao>}
      {feitos.length + saltados.length > 0 && <Botao onClick={() => void abrirPasta(pasta).catch(() => setNaoAbriu(true))}>{t("mc.d.abrir_pasta")}</Botao>}
      <Botao variante="fantasma" onClick={fechar}>{t("mc.d.fechar")}</Botao>
    </section>
  );
}

export function Nomes({ nomes }: { nomes: string[] }) {
  const { t } = useTextos();
  return (
    <ul className="mc-nomes">
      {nomes.slice(0, MOSTRAR).map((x, i) => <li key={i}>{x}</li>)}
      {nomes.length > MOSTRAR && <li className="mut">{t("mc.e_mais", { n: nomes.length - MOSTRAR })}</li>}
    </ul>
  );
}

/** Uma pergunta que se tem de responder: prende o foco, e Esc é cancelar. */
export function Pergunta({ titulo, fechar, children, classe = "" }: { titulo: string; fechar: () => void; children: ReactNode; classe?: string }) {
  const caixa = useRef<HTMLDialogElement>(null);
  // Fecha-se antes de sair da página, senão o foco não volta ao botão de onde se veio.
  useLayoutEffect(() => {
    const c = caixa.current;
    c?.showModal();
    return () => c?.close();
  }, []);
  return (
    <dialog ref={caixa} className={`mc-pergunta ${classe}`.trim()} aria-labelledby="mc-pergunta" onCancel={(e) => { e.preventDefault(); fechar(); }}>
      <h2 id="mc-pergunta">{titulo}</h2>
      {children}
    </dialog>
  );
}
