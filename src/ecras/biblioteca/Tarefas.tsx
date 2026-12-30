// O que está a correr na Biblioteca, em baixo: uma descarga, ou uma cópia a caminho de um módulo.
import { useEffect, useRef } from "react";
import { Botao } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { lerErro } from "../marcas/api";
import { Andamento, JaExistem, NaoComecou, Resumo } from "../marcas/Descargas";
import { levar, SAIU } from "./abrir";
import { copiar, correr, escolherPasta, fechar, mudar, pararTarefa, repetir, useTarefa, type Tarefa } from "./api";
import { PorLer, useTextosDaBiblioteca } from "./Biblioteca";
import { osQueFaltam, type Item } from "./dados";

export function Tarefas() {
  const x = useTarefa();
  const nav = useNavegacao();
  const { t, dizer } = useTextosDaBiblioteca();
  const aqui = useRef(true);
  useEffect(() => { aqui.current = true; return () => { aqui.current = false; }; }, []);

  const abrir = async ({ item, destino, caminho }: Extract<Tarefa, { fase: "copiado" }>) => {
    mudar({ fase: "a_abrir", item, destino });
    let frase: string | null | typeof SAIU;
    try {
      frase = await levar(destino, caminho, item.nome.replace(/\.[^.]+$/, ""), nav, t, () => aqui.current);
    } catch (e) {
      frase = lerErro(e).detalhe;
    }
    if (frase === SAIU) return mudar({ fase: "copiado", item, destino, caminho });
    mudar(frase === null ? null : { fase: "nao_abriu", item, destino, frase, erro: null });
  };
  // Só se abre sozinho a quem ficou à espera: quem saiu e voltou encontra o botão.
  const esperado = useRef<Item | null>(null);
  if (x?.fase === "a_copiar") esperado.current = x.item;
  useEffect(() => {
    if (x?.fase !== "copiado" || esperado.current !== x.item) return;
    esperado.current = null;
    void abrir(x);
  }, [x]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!x) return null;
  switch (x.fase) {
    case "existem":
      return <JaExistem nomes={x.nomes} fechar={fechar} responder={(r) => void correr(x.pedido, r)} />;
    case "a_correr":
      return <Andamento d={x} parar={pararTarefa} frase={x.total ? t("bl.d.a_descarregar", { feitos: x.feitos, total: x.total }) : t("mc.d.a_preparar")} />;
    case "a_copiar":
      return <Andamento d={x} parar={pararTarefa} frase={t("bl.d.a_copiar", { nome: x.item.nome })} />;
    case "erro":
      return <NaoComecou erro={x.erro} frase={dizer(x.erro)} tentar={() => void escolherPasta(x.pedido)} fechar={fechar} />;
    case "acabou":
      return (
        <Resumo pasta={x.pasta} ficheiros={x.ficheiros} nomeDe={(id) => x.pedido.nomes[id] ?? ""} dizer={dizer} fechar={fechar} repetir={osQueFaltam(x.ficheiros, x.porVer).length ? () => repetir(x) : null}>
          {x.porVer.length > 0 && <PorLer porVer={x.porVer} />}
        </Resumo>
      );
    case "a_abrir":
      return <section className="mc-descarga" aria-label={t("mc.d.titulo")}><b role="status">{t("bl.d.a_abrir", { nome: x.item.nome })}</b></section>;
    case "copiado":
      return (
        <section className="mc-descarga" aria-label={t("mc.d.titulo")}>
          <b className="cresce" role="status">{t("bl.d.pronto", { nome: x.item.nome })}</b>
          <Botao onClick={() => void abrir(x)}>{t("bl.d.abrir")}</Botao>
          <Botao variante="fantasma" onClick={fechar}>{t("mc.d.fechar")}</Botao>
        </section>
      );
    case "nao_abriu":
      return (
        <section className="mc-descarga" aria-label={t("mc.d.titulo")}>
          <p className="cresce mc-mau" role="alert"><b>{t("bl.d.nao_abri", { nome: x.item.nome })}</b> {x.erro ? dizer(x.erro) : x.frase} {x.erro?.detalhe && <span className="mc-detalhe">{x.erro.detalhe}</span>}</p>
          <Botao onClick={() => void copiar(x.item, x.destino)}>{t("mc.tentar")}</Botao>
          <Botao variante="fantasma" onClick={fechar}>{t("mc.d.fechar")}</Botao>
        </section>
      );
  }
}
