// A ficha de um ficheiro: a imagem em grande, o que o Drive sabe dele e o que se pode fazer. E a pergunta do vídeo.
import { useEffect, useState } from "react";
import { Botao } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { useFoto } from "../foto/trabalho";
import { Vista } from "../marcas/CartaoDoFicheiro";
import { tamanho } from "../marcas/dados";
import { Pergunta } from "../marcas/Descargas";
import { useVetor } from "../vetor/trabalho";
import { projectoAberto, tituloDoProjecto } from "./abrir";
import { amostra, chaveDaImagem, type Destino } from "./api";
import { useTextosDaBiblioteca } from "./Biblioteca";
import { colocaSe, dataEHora, descarregaSe, moduloDe, temImagem, tipoDe, type Item } from "./dados";

export function FichaDoFicheiro({ item: i, onde, fechar, usar, descarregar, ocupado }: {
  item: Item; onde: string[]; fechar: () => void; usar: (i: Item, d: Destino | "video") => void; descarregar: () => void; ocupado: boolean;
}) {
  const { t, lingua, dizer } = useTextosDaBiblioteca();
  const foto = useFoto();
  const vetor = useVetor();
  const modulo = moduloDe(i);
  const abertos = ([["foto", foto], ["vetor", vetor]] as const).flatMap(([em, x]) => (x.fase === "aberto" && x.dados && x.caminho && colocaSe(i, em) ? [{ em, caminho: x.caminho, titulo: x.dados.titulo }] : []));
  const formato = i.especie === "do_google" ? "Google" : i.especie === "atalho" ? t("bl.atalho") : i.formato;
  const linhas: [string, string | null][] = [
    [t("bl.f.tipo"), `${t(`bl.tipo.${tipoDe(i)}`)}${formato === "?" ? "" : ` · ${formato}`}`],
    [t("bl.f.tamanho"), i.tamanho === null ? null : tamanho(i.tamanho, lingua)],
    [t("bl.f.modificado"), dataEHora(i.modificado, lingua)],
    [t("bl.f.criado"), dataEHora(i.criado, lingua)],
    [t("bl.f.pasta"), onde.join(" › ")],
  ];
  return (
    <Pergunta titulo={i.nome || t("mc.sem_nome")} fechar={fechar} classe="bl-ficha">
      <div className="fundo-xadrez"><Vista id={chaveDaImagem(i, true)} formato={formato} vista={temImagem(i) ? "imagem" : "nada"} nome={i.nome} ler={amostra} dizer={dizer} /></div>
      <dl>{linhas.map(([k, v]) => v && <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p className="mut pequeno">{t(modulo || abertos.length ? "bl.f.copia" : i.especie === "ficheiro" ? "bl.f.nao_abre" : "bl.e.so_no_drive")}</p>
      <div className="mc-respostas">
        <Botao onClick={fechar}>{t("mc.d.fechar")}</Botao>
        <a className="botao botao-secundario" href={i.no_drive} target="_blank" rel="noreferrer">{t("mc.ver_no_drive")}</a>
        {descarregaSe(i) && <Botao onClick={descarregar} disabled={ocupado}>{t("mc.descarregar")}</Botao>}
        {abertos.map((a) => <Botao key={a.em} disabled={ocupado} onClick={() => usar(i, { em: a.em, colocar: a.caminho })}>{t(`bl.por_em.${a.em}`, { titulo: a.titulo })}</Botao>)}
        {modulo && <Botao variante="principal" disabled={ocupado} onClick={() => usar(i, modulo === "video" ? "video" : { em: modulo, colocar: null })}>{t(`bl.abrir.${modulo}`)}</Botao>}
      </div>
    </Pergunta>
  );
}

/** Um vídeo ou um som entra num projecto: pergunta-se em qual. */
export function PerguntaDoVideo({ item, fechar, responder }: { item: Item; fechar: () => void; responder: (projecto: string | null) => void }) {
  const { t } = useTextosDaBiblioteca();
  const nav = useNavegacao();
  const [caminho] = useState(() => projectoAberto(nav));
  const [titulo, setTitulo] = useState<string | null | undefined>(caminho ? undefined : null);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    if (!caminho) return;
    let vivo = true;
    tituloDoProjecto(caminho).then((x) => vivo && setTitulo(x), () => vivo && (setTitulo(null), setFalhou(true)));
    return () => { vivo = false; };
  }, [caminho]);
  return (
    <Pergunta titulo={t("bl.video.titulo")} fechar={fechar}>
      <p>{t("bl.video.sobre", { nome: item.nome })}</p>
      {titulo === undefined && <p className="mut" role="status">{t("bl.video.a_ver")}</p>}
      {nav.peca && !caminho && <p>{t("bl.video.sem_projecto", { titulo: nav.peca.titulo })}</p>}
      {falhou && <p className="mut">{t("bl.video.sem_ultimo")}</p>}
      <div className="mc-respostas">
        <Botao onClick={fechar}>{t("mc.cancelar")}</Botao>
        {nav.peca && !caminho && <Botao onClick={() => { fechar(); nav.ir("montar"); }}>{t("bl.video.abrir_peca")}</Botao>}
        <Botao variante={titulo === null ? "principal" : "secundario"} onClick={() => responder(null)}>{t("bl.video.novo")}</Botao>
        {typeof titulo === "string" && <Botao variante="principal" onClick={() => responder(caminho)}>{t("bl.video.juntar", { titulo })}</Botao>}
      </div>
    </Pergunta>
  );
}
