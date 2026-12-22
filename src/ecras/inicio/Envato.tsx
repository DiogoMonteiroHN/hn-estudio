// Hub · A Envato, com a conta de cada pessoa: procurar, licenciar e gerar. Mora em «Estilo e música», encolhida.
// O que chega entra pelo mesmo caminho da pasta vigiada (a biblioteca), já com a origem, a licença e «feito com IA».
import { useCallback, useEffect, useState } from "react";
import { Botao } from "../base/componentes";
import { brutosImportar, duracao } from "../corte/api";
import { alterarProjecto } from "../corte/projecto";
import type { NoMontar } from "../montar/contexto";
import { avisarQueMudou } from "../ritmo/PastaVigiada";
import {
  ENVATO, envatoDesligar, envatoEstado, envatoGerar, envatoGuardar, envatoLicenciar, envatoLigar, envatoProcurar, envatoVer,
  type EstadoDaEnvato, type FicheiroDaEnvato, type ItemDaEnvato, type TipoAGerar, type TipoDeItem,
} from "./envatoApi";

const TIPOS: { id: TipoAGerar; nome: string }[] = [
  { id: "musica", nome: "Música" },
  { id: "efeito", nome: "Efeito" },
  { id: "video", nome: "Vídeo" },
  { id: "imagem", nome: "Imagem" },
  { id: "voz", nome: "Voz" },
];
type Props = Pick<NoMontar, "projecto" | "caminho">;
/** O que falta confirmar. */
type AConfirmar = { accao: "licenciar"; item: ItemDaEnvato } | { accao: "gerar"; tipo: TipoAGerar; texto: string };

export function Envato(props: Props) {
  return ENVATO ? <Cartao {...props} /> : null;
}

function Cartao({ projecto, caminho }: Props) {
  const [estado, setEstado] = useState<EstadoDaEnvato | null>(null);
  const [aFazer, setAFazer] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [gerar, setGerar] = useState(false);
  const [tipo, setTipo] = useState<TipoAGerar>("musica");
  const [texto, setTexto] = useState("");
  const [itens, setItens] = useState<ItemDaEnvato[] | null>(null);
  const [aConfirmar, setAConfirmar] = useState<AConfirmar | null>(null);
  /** Já pago e por descarregar. */
  const [porGuardar, setPorGuardar] = useState<FicheiroDaEnvato | null>(null);

  const ver = useCallback(() => envatoEstado().then(setEstado), []);
  useEffect(() => {
    ver().catch((e) => setErro(String(e)));
  }, [ver]);

  /** Uma coisa de cada vez; o erro fica à vista até à seguinte. */
  const fazer = async (nome: string, f: () => Promise<void>) => {
    setErro(null);
    setAviso(null);
    setAFazer(nome);
    try {
      await f();
    } catch (e) {
      setErro(String(e));
      await ver().catch(() => undefined); // a ligação pode ter acabado
    }
    setAFazer(null);
  };

  const guardar = async (f: FicheiroDaEnvato) => {
    setPorGuardar(f);
    const g = await envatoGuardar(f);
    setPorGuardar(null);
    avisarQueMudou();
    const creditos = f.creditos === null ? "" : ` Gastou ${f.creditos} ${f.creditos === 1 ? "crédito" : "créditos"}.`;
    if (g.tipo === "video") {
      const [i] = await brutosImportar([g.caminho], projecto.peca.id_hub);
      if (!i?.bruto) throw new Error(`O vídeo ficou em ${g.caminho}, mas não o juntei à peça: ${i?.erro ?? "não se leu"}.`);
      const bruto = i.bruto;
      await alterarProjecto(caminho, projecto.id, (p) => (p.brutos.some((b) => b.original.caminho === bruto.original.caminho) ? p : { ...p, brutos: [...p.brutos, bruto] }));
      setAviso(`«${f.nome}» está nos brutos da peça.${creditos}`);
    } else setAviso((g.tipo === "musica" ? `«${f.nome}» está na lista de músicas.` : `Ficou em ${g.caminho}.`) + creditos);
  };
  const confirmar = (c: AConfirmar) => {
    setAConfirmar(null);
    const pedido = crypto.randomUUID();
    const peca = projecto.peca.id_hub;
    void fazer(c.accao === "gerar" ? "A gerar na Envato… pode levar uns minutos." : `A licenciar «${c.item.nome}»…`, async () =>
      guardar(c.accao === "gerar" ? await envatoGerar(pedido, c.tipo, c.texto, peca) : await envatoLicenciar(pedido, c.item.id, projecto.peca.titulo, peca)));
  };

  const mudarModo = (g: boolean) => {
    setGerar(g);
    setAConfirmar(null);
    if (!g && tipo === "voz") setTipo("musica");
  };
  const pronto = estado?.pode && estado.disponivel && estado.ligada;
  const ocupado = aFazer !== null;
  return (
    <details className="corte-definicoes">
      <summary>Envato <span className="mut">· {estado?.ligada ? "ligada" : "por ligar"}</span></summary>
      <div className="corte-pilha">
        {estado && !estado.pode && <p className="mut">A tua conta do Hub ainda não pode usar a Envato. Fala com o Diogo.</p>}
        {estado?.pode && !estado.disponivel && <p className="mut">A Envato ainda não está ligada no Hub.</p>}
        {estado?.pode && estado.disponivel && !estado.ligada && (
          <>
            <p className="mut">Entras na tua conta Envato no navegador. Só tu a usas: ninguém da equipa lhe chega.</p>
            <div className="corte-linha">
              {/* Sem `disabled`: se fechou a página do navegador, pode começar outra vez. */}
              <Botao variante="principal" onClick={() => void fazer("À espera de que autorizes no navegador…", async () => { await envatoLigar(); await ver(); })}>
                {ocupado ? "Abrir outra vez" : "Ligar a minha conta"}
              </Botao>
            </div>
          </>
        )}
        {pronto && (
          <>
            <div className="segmentos" role="group" aria-label="O que fazer na Envato">
              <button type="button" aria-pressed={!gerar} onClick={() => mudarModo(false)}>Procurar</button>
              <button type="button" aria-pressed={gerar} onClick={() => mudarModo(true)}>Gerar com IA</button>
            </div>
            <div className="segmentos" role="group" aria-label="Tipo">
              {TIPOS.filter((t) => gerar || t.id !== "voz").map((t) => (
                <button key={t.id} type="button" aria-pressed={tipo === t.id} onClick={() => { setTipo(t.id); setAConfirmar(null); }}>{t.nome}</button>
              ))}
            </div>
            <form
              className="corte-pilha-curta"
              onSubmit={(e) => {
                e.preventDefault();
                if (gerar) setAConfirmar({ accao: "gerar", tipo, texto: texto.trim() });
                else void fazer("A procurar…", async () => { setItens(null); setItens(await envatoProcurar(texto.trim(), tipo as TipoDeItem)); });
              }}
            >
              <label className="corte-campo">
                <span>{gerar ? "O que queres gerar" : "O que procuras"}</span>
                <input className="ritmo-escolha" value={texto} maxLength={gerar ? 2000 : 200} onChange={(e) => { setTexto(e.target.value); setAConfirmar(null); }} placeholder={gerar ? "Ex.: piano calmo, natal, 20 segundos" : "Ex.: natal calmo"} />
              </label>
              {!aConfirmar && <div className="corte-linha"><Botao type="submit" variante="principal" disabled={ocupado || !texto.trim()}>{gerar ? "Gerar" : "Procurar"}</Botao></div>}
            </form>
            {aConfirmar && (
              <div className="corte-pilha-curta" role="alertdialog" aria-label="Confirmar">
                <p>
                  {aConfirmar.accao === "gerar"
                    ? "Gerar gasta créditos da tua conta Envato. Quantos, a Envato só diz no fim, se disser."
                    : `Licenciar «${aConfirmar.item.nome}» na tua conta Envato, para «${projecto.peca.titulo}»?`}
                </p>
                <div className="corte-linha">
                  <Botao variante="principal" disabled={ocupado} onClick={() => confirmar(aConfirmar)}>{aConfirmar.accao === "gerar" ? "Gerar e gastar créditos" : "Licenciar e descarregar"}</Botao>
                  <Botao variante="fantasma" onClick={() => setAConfirmar(null)}>Cancelar</Botao>
                </div>
              </div>
            )}
            {!gerar && itens?.length === 0 && <p className="mut">A Envato não encontrou nada com essas palavras.</p>}
            {!gerar && itens && itens.length > 0 && (
              <ul className="ritmo-musicas">
                {itens.map((i) => (
                  <li key={i.id} className="corte-linha corte-entre">
                    <span className="corte-nome cresce" title={i.nome}>{i.nome} <span className="mut">{[i.autor, i.duracao_s !== null && duracao(i.duracao_s * 1000)].filter(Boolean).join(" · ")}</span></span>
                    <span className="corte-linha">
                      {i.pagina && <Botao variante="fantasma" onClick={() => void envatoVer(i.pagina!).catch((e) => setErro(String(e)))}>Ver na Envato</Botao>}
                      <Botao disabled={ocupado} onClick={() => setAConfirmar({ accao: "licenciar", item: i })}>Licenciar</Botao>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {aFazer && <p className="mut" role="status">{aFazer}</p>}
        {aviso && <p role="status">{aviso}</p>}
        {erro && <p className="corte-erro" role="alert">{erro}</p>}
        {porGuardar && !ocupado && (
          <div className="corte-linha">
            <Botao variante="principal" onClick={() => void fazer("A descarregar…", () => guardar(porGuardar))}>Guardar «{porGuardar.nome}»</Botao>
          </div>
        )}
        {estado?.ligada && (
          <div className="corte-linha">
            <Botao variante="fantasma" disabled={ocupado} onClick={() => void fazer("A desligar…", async () => {
              const anulada = await envatoDesligar();
              setItens(null);
              setAConfirmar(null);
              await ver();
              setAviso(anulada ? "A tua conta Envato ficou desligada." : "Apagámos a ligação do Hub, mas a Envato não confirmou. Tira o HN Estúdio nas definições da tua conta Envato.");
            })}>Desligar a minha conta</Botao>
          </div>
        )}
      </div>
    </details>
  );
}
