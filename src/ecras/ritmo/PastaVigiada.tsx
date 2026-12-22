// Ritmo · A pasta onde o Davi descarrega, da Envato ou de outro sítio. O editor repara no que chegou, pergunta de onde
// veio e guarda a licença; não descarrega nada por aqui.
import { useCallback, useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Botao, Cartao } from "../base/componentes";
import { brutosImportar, duracao } from "../corte/api";
import { cadenciaAoImportar } from "../corte/cadencia";
import { alterarProjecto } from "../corte/projecto";
import type { NoMontar } from "../montar/contexto";
import { bibliotecaLer, bibliotecaResponder, bibliotecaTirar, ritmoContar, vigiaLer, vigiaMudar, vigiaVer, type ItemDaBiblioteca, type PastaVigiada, type RespostaDaOrigem } from "./api";
import { comFontes, origensPara, semExtensao } from "./ritmo";

const DE_QUANTO_EM_QUANTO_MS = 8000;

// O que falta perguntar, partilhado: pergunta-se de tempos a tempos num só sítio.
const AO_MUDAR = "hn-ritmo-biblioteca";
export const avisarQueMudou = () => void window.dispatchEvent(new Event(AO_MUDAR));
export function useAoMudarABiblioteca(f: () => void) {
  useEffect(() => {
    window.addEventListener(AO_MUDAR, f);
    return () => window.removeEventListener(AO_MUDAR, f);
  }, [f]);
}

/** Na coluna da IA: aparece só quando chegou alguma coisa. */
export function ChegouDaPasta({ projecto, caminho }: NoMontar) {
  const [itens, setItens] = useState<ItemDaBiblioteca[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [aJuntar, setAJuntar] = useState<string | null>(null);
  const ver = useCallback(() => {
    vigiaVer().then(setItens).catch(() => undefined); // a pasta pode estar num disco desligado: tenta-se na volta seguinte
  }, []);
  useEffect(() => {
    ver();
    const t = setInterval(ver, DE_QUANTO_EM_QUANTO_MS);
    window.addEventListener("focus", ver); // vem do navegador, onde descarregou
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", ver);
    };
  }, [ver]);

  // Os brutos e a música que se conhecem levam para o projecto a origem e a licença.
  const { id, brutos } = projecto;
  const musica = projecto.linha_do_tempo.faixas.find((f) => f.musica)?.musica?.caminho;
  const acertar = useCallback(() => {
    bibliotecaLer()
      .then((v) => {
        if (comFontes(projecto, v) !== projecto) return alterarProjecto(caminho, id, (p) => comFontes(p, v));
      })
      .catch(() => undefined);
  }, [caminho, id, brutos, musica]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(acertar, [acertar]);
  useAoMudarABiblioteca(acertar);

  if (aJuntar) return <Cartao titulo="Pasta vigiada"><p className="mut" role="status">A juntar «{aJuntar}» à peça…</p></Cartao>;
  if (itens.length === 0) {
    return erro ? <Cartao titulo="Pasta vigiada"><p className="corte-erro" role="alert">Não juntei o vídeo à peça: {erro}. Podes juntá-lo em «Importar brutos».</p></Cartao> : null;
  }
  const x = itens[0];
  const responder = async (r: RespostaDaOrigem, juntar: boolean) => {
    setErro(null);
    try {
      await bibliotecaResponder(x.id, r);
      if (x.tipo === "musica") await ritmoContar(x.caminho).catch(() => undefined); // já fica contada na lista
      else if (juntar) {
        setAJuntar(semExtensao(x.nome)); // ler um vídeo (e procurar a claquete) leva uns segundos
        const [i] = await brutosImportar([x.caminho], projecto.peca.id_hub);
        if (!i?.bruto) throw new Error(i?.erro ?? "o vídeo não se leu");
        const bruto = i.bruto;
        await alterarProjecto(caminho, id, (p) => (p.brutos.some((b) => b.original.caminho === bruto.original.caminho) ? p : cadenciaAoImportar({ ...p, brutos: [...p.brutos, bruto] })));
      }
    } catch (e) {
      setErro(String(e));
    }
    setAJuntar(null);
    avisarQueMudou();
    ver();
  };
  return (
    <Cartao titulo={itens.length === 1 ? "Chegou um ficheiro" : `Chegaram ${itens.length} ficheiros`}>
      <Pergunta key={x.id} item={x} guardar={responder} ignorar={() => void bibliotecaTirar(x.id).then(ver, (e) => setErro(String(e)))} />
      {erro && <p className="corte-erro" role="alert">{erro}</p>}
    </Cartao>
  );
}

/** De onde veio, com que licença e se foi feito com IA. */
export function Pergunta({ item, guardar, ignorar }: { item: ItemDaBiblioteca; guardar: (r: RespostaDaOrigem, juntar: boolean) => Promise<void> | void; ignorar?: () => void }) {
  const origens = origensPara(item.origem);
  // Um palpite gravado antes pode ser de uma origem que já não se escolhe.
  const [origem, setOrigem] = useState(item.origem ?? origens.find((o) => o.id === item.palpite)?.id ?? null);
  const [licenca, setLicenca] = useState(item.licenca ?? "");
  const [ia, setIa] = useState<boolean | null>(item.origem ? item.feito_com_ia : null);
  const [aGuardar, setAGuardar] = useState(false);
  const video = item.tipo === "video";
  const falta = !origem ? "Escolhe de onde veio." : ia === null ? "Diz se foi feito com IA." : null;
  const responder = async (juntar: boolean) => {
    if (falta) return;
    setAGuardar(true);
    await guardar({ origem, licenca, feito_com_ia: ia === true }, juntar);
    setAGuardar(false);
  };
  return (
    <div className="corte-pilha">
      <div className="corte-pilha-curta">
        <span className="corte-nome" title={item.caminho}>{semExtensao(item.nome)}</span>
        <span className="mut">{video ? "Vídeo" : "Música"} · {duracao(item.duracao_ms)}</span>
      </div>
      <span className="forte">De onde veio?</span>
      <div className="segmentos" role="group" aria-label="De onde veio">
        {origens.map((o) => <button key={o.id} type="button" aria-pressed={origem === o.id} onClick={() => setOrigem(o.id)}>{o.nome}</button>)}
      </div>
      <label className="corte-campo">
        <span>Licença <span className="mut">como está na tua conta</span></span>
        <input value={licenca} onChange={(e) => setLicenca(e.target.value)} placeholder={origem === "envato" ? "Ex.: projecto Reel de Natal" : "Ex.: comercial, até 12/2027"} />
      </label>
      <span className="forte">Foi feito com IA?</span>
      <div className="segmentos" role="group" aria-label="Foi feito com IA">
        <button type="button" aria-pressed={ia === false} onClick={() => setIa(false)}>Não</button>
        <button type="button" aria-pressed={ia === true} onClick={() => setIa(true)}>Sim</button>
      </div>
      {ia && video && <p className="mut">Serve só de ambiente. Unhas, resultado e cor do produto são sempre filmados.</p>}
      {!licenca.trim() && origem && <p className="mut">Sem licença escrita, o Entregar avisa-te antes de publicares.</p>}
      <div className="corte-linha">
        {ignorar && video && <Botao variante="principal" disabled={Boolean(falta) || aGuardar} title={falta ?? undefined} onClick={() => void responder(true)}>Guardar e juntar à peça</Botao>}
        <Botao variante={ignorar && !video ? "principal" : "secundario"} disabled={Boolean(falta) || aGuardar} title={falta ?? undefined} onClick={() => void responder(false)}>Guardar</Botao>
        {ignorar && <Botao variante="fantasma" disabled={aGuardar} onClick={ignorar} title="Não entra no editor; o ficheiro fica onde está">Não é para aqui</Botao>}
      </div>
    </div>
  );
}

/** No ecrã «Estilo e música»: que pasta se vigia. */
export function EscolherPasta() {
  const [v, setV] = useState<PastaVigiada | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    vigiaLer().then(setV).catch((e) => setErro(String(e)));
  }, []);
  const mudar = (pasta: string | null) => {
    setErro(null);
    vigiaMudar(pasta).then(setV).catch((e) => setErro(String(e)));
  };
  const escolher = async () => {
    const c = await open({ directory: true, defaultPath: v?.pasta ?? v?.sugestao ?? undefined });
    if (typeof c === "string") mudar(c);
  };
  if (!v && !erro) return null;
  return (
    <div className="ritmo-pasta">
      <div className="cresce">
        <b>Envato e outros ficheiros</b>
        <p className="mut">
          {v?.pasta
            ? "Descarrega no site como sempre. O que chegar a esta pasta aparece no Montar, e o editor pergunta-te a origem e a licença."
            : "Diz ao editor onde guardas o que descarregas, e ele repara no que chegar a partir de agora. Os ZIP abrem-se primeiro."}
        </p>
        {v?.pasta && <p className="corte-nome" title={v.pasta}>{v.pasta}</p>}
        {v?.pasta && !v.existe && <p className="corte-erro">Não encontro esta pasta. Liga o disco ou escolhe outra.</p>}
        {erro && <p className="corte-erro" role="alert">{erro}</p>}
      </div>
      <div className="corte-linha">
        {!v?.pasta && v?.sugestao && <Botao onClick={() => mudar(v.sugestao)} title={v.sugestao}>Vigiar as Transferências</Botao>}
        <Botao onClick={() => void escolher().catch((e) => setErro(String(e)))}>{v?.pasta ? "Mudar de pasta" : "Escolher outra pasta"}</Botao>
        {v?.pasta && <Botao variante="fantasma" onClick={() => mudar(null)}>Deixar de vigiar</Botao>}
      </div>
    </div>
  );
}
