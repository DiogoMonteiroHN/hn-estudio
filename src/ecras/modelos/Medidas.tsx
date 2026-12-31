// Várias medidas: o que se escreve à esquerda vai para todas; à direita vê-se cada uma, com o que ficou mal nela.
import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { paraErro, type ErroDoMotor } from "../../motores/erro";
import { Botao, Cabecalho, Cartao } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { TextoAMais } from "../base/TextoAMais";
import { testeGanchos } from "../corte/api";
import { nomeDeFicheiro } from "../entregar/entrega";
import { EscolherCor } from "../foto/campos";
import { IMAGENS } from "../foto/Editor";
import { MEDIDAS } from "../foto/medidas";
import { fraseDoAviso, Miniatura, useAbrirNoEditor, useCoresDaMarca, useTextos } from "./comum";
import { escreveu, mandou, estarNoEcra, gravou, largarMudancas, naoGravou, abrirConjunto, calarErro, conjuntoAgora, conjuntos, exportarTodas, fecharConjunto, juntarMedida, mudarEmTodas, porMandar, relerConjunto, tudoGravado, useConjunto, type MedidaAberta } from "./conjunto";
import type { Conjunto, IdDaMedida, ParteVista, TrabalhoDoConjunto } from "./tipos";
import "./modelos.css";

/** Num botão que se desliga enquanto se grava: carregar nele tirava o cursor do campo, isso mandava gravar, e o carregar perdia-se.
 *  Quem precisa do que está no campo tira-lhe o cursor já no clique (`receberOCursor`): a cor escrita à mão só se aceita ao sair. */
const semTirarOCursor = (x: MouseEvent) => x.preventDefault();
const receberOCursor = (x: MouseEvent<HTMLButtonElement>) => x.currentTarget.focus();
const doConjunto = (m: MedidaAberta) => m.trabalho.dados?.conjunto as Conjunto;

export function Medidas() {
  const { id } = useConjunto();
  return id ? <UmConjunto key={id} /> : <Lista />;
}

function Lista() {
  const { t, n, erro: dizer } = useTextos();
  const nav = useNavegacao();
  const [lista, setLista] = useState<TrabalhoDoConjunto[][] | null>(null);
  const [erro, setErro] = useState<ErroDoMotor | null>(null);
  useEffect(() => { conjuntos().then(setLista, (e) => setErro(paraErro(e))); }, []);
  return (
    <div className="ecra modelos">
      <Cabecalho titulo={t("md.varias")} sobre={t("md.v.sobre")}><Botao variante="principal" onClick={() => nav.ir("modelos")}>{t("md.v.de_modelo")}</Botao></Cabecalho>
      {erro ? <p className="aviso-erro" role="alert">{dizer(erro)}</p> : !lista ? <p className="mut" role="status">{t("md.a_ler")}</p> : !lista.length ? <p className="mut">{t("md.v.nenhum")}</p> : (
        <ul className="modelos-grelha" aria-label={t("md.varias")}>
          {lista.map((v) => {
            const c = v[0].dados?.conjunto as Conjunto;
            return <li key={c.id}><button type="button" className="modelos-cartao" onClick={() => void abrirConjunto(v)}><Miniatura src={v[0].dados?.miniatura} /><b>{c.titulo}</b><span className="mut pequeno">{n("md.v.n_medidas", v.length)}</span></button></li>;
          })}
        </ul>
      )}
    </div>
  );
}

function UmConjunto() {
  const { t, erro: dizer, medida } = useTextos();
  const e = useConjunto();
  const abrirNoEditor = useAbrirNoEditor();
  const [erro, setErro] = useState<ErroDoMotor | null>(null);
  // De volta da Foto ou do Vetor: o que lá se acertou lê-se do disco. Acabado de criar, já se está a abrir.
  useEffect(() => { const c = conjuntoAgora(); if (c.id && !c.aFazer) void relerConjunto(c.id); }, []);
  useEffect(estarNoEcra, []);
  const abertas = e.medidas.filter((m) => m.aberto);
  const primeira = abertas[0];
  const partes = primeira ? doConjunto(primeira).partes : [];
  const cores = useCoresDaMarca(primeira ? doConjunto(primeira).marca : null);
  const vistaDe = (m: MedidaAberta, n: number) => m.aberto?.partes.find((p) => p.id === doConjunto(m).partes[n]?.id);
  /** A parte em cada medida onde ainda existe: na Foto pode ter-se apagado numa. */
  const vistas = (n: number) => abertas.map((m) => vistaDe(m, n)).filter((p): p is ParteVista => !!p);
  const faltam = MEDIDAS.filter((m) => !e.medidas.some((x) => doConjunto(x).medida === m.id));
  const acertar = async (m: MedidaAberta) => { if (!(await tudoGravado())) return; const agora = conjuntoAgora().medidas.find((x) => x.trabalho.caminho === m.trabalho.caminho) ?? m; setErro(await abrirNoEditor(e.ferramenta, agora.trabalho)); };
  const falhou = erro ?? e.erro;
  return (
    <div className="ecra modelos">
      <Cabecalho titulo={e.titulo} sobre={t("md.v.nota")}>
        <span className="mut" role="status">{t(e.aFazer ? "md.v.a_fazer" : e.porGravar || e.aEscrever ? "md.v.por_gravar" : "md.v.guardado")}</span>
        {e.porGravar > 0 && <Botao disabled={e.aFazer} onMouseDown={semTirarOCursor} onClick={() => { setErro(null); largarMudancas(); }}>{t("md.v.largar")}</Botao>}
        <Botao onClick={() => void fecharConjunto()}>{t("md.v.outras")}</Botao>
      </Cabecalho>
      {falhou && <p className="aviso-erro sem-espaco" role="alert">{dizer(falhou)} <Botao onClick={() => { setErro(null); calarErro(); }}>{t("f.fechar")}</Botao></p>}
      <div className="modelos-corpo ao-contrario">
        <Cartao className="modelos-campos" rotulo={t("md.v.em_todas")}>
          {partes.map((p, n) => {
            const v = vistas(n);
            if (!p.muda || !v.length) return null;
            const diferente = v.some((x) => (p.tipo === "texto" ? x.texto !== v[0].texto : p.tipo === "cor" && x.cor !== v[0].cor));
            return (
              <div key={n} className="modelos-campo">
                {p.tipo === "texto" && <Texto nome={p.nome} valor={v[0].texto ?? ""} onMudar={(s) => mudarEmTodas(n, (m, q) => m.mudarTexto(q.id, s))} />}
                {p.tipo === "cor" && <Cor nome={p.nome} valor={v[0].cor ?? "#FFFFFF"} daMarca={cores} onMudar={(c) => mudarEmTodas(n, (m, q) => m.mudarCor(q.id, c))} />}
                {p.tipo === "imagem" && <Imagem nome={p.nome} disabled={e.aFazer} onMudar={(c) => void mudarEmTodas(n, (m, q) => m.trocarImagem(q.id, c, q.lugar))} />}
                {diferente && <span className="mut pequeno">{t("md.v.diferente")}</span>}
              </div>
            );
          })}
          {faltam.length > 0 && primeira && (
            <div className="modelos-campo"><b>{t("md.v.juntar")}</b><div className="foto-linha">{faltam.map((m) => <Botao key={m.id} disabled={e.aFazer} onMouseDown={semTirarOCursor} onClick={(x) => { receberOCursor(x); void juntarMedida(m.id); }}>{t(m.nome)}</Botao>)}</div></div>
          )}
          <Exportar />
        </Cartao>
        <ul className="modelos-lado cresce" aria-label={t("md.medidas")}>
          {e.medidas.map((m) => {
            const c = doConjunto(m);
            const nome = medida(c.medida);
            return (
              <li key={m.trabalho.caminho} className="cartao">
                <div className="modelos-topo"><b>{nome.nome}</b><span className="mut pequeno">{nome.numeros}</span></div>
                <span className="modelos-folha">{m.imagem ? <img src={m.imagem} alt={`${e.titulo}, ${nome.nome}`} /> : !m.erro && <span className="mut" role="status">{t("f.a_abrir")}</span>}</span>
                {m.erro && <p className="aviso-erro sem-espaco" role="alert">{dizer(m.erro)}</p>}
                {m.aberto && (m.avisos.length ? (
                  <ul className="modelos-avisos" aria-label={t("md.v.avisos")}>{m.avisos.map((a, i) => <li key={i}>{fraseDoAviso(t, a, m.aberto!)}</li>)}</ul>
                ) : <span className="chip chip-ok">{t("md.v.tudo_cabe")}</span>)}
                <Botao aria-label={`${t("md.v.acertar")}: ${nome.nome}`} disabled={!m.aberto && !m.erro} onClick={() => void acertar(m)}>{t(m.trabalho.dados?.peca ? "md.v.acertar_entregar" : "md.v.acertar")}</Botao>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/** Espera que se pare de escrever ou de arrastar: cada mudança grava todas as medidas. Ao sair do campo, vai logo. */
function useAoParar<T>(valor: T, onMudar: (v: T) => Promise<boolean>) {
  const [vivo, setVivo] = useState<T | null>(null);
  const relogio = useRef<ReturnType<typeof setTimeout> | null>(null);
  const porIr = useRef<{ v: T } | null>(null);
  const ultimo = useRef<{ v: T } | null>(null);
  const saiu = useRef(false);
  const mandar = useRef(onMudar);
  mandar.current = onMudar;
  const ja = useCallback(() => {
    if (relogio.current) clearTimeout(relogio.current);
    const p = porIr.current;
    porIr.current = null;
    if (!p) return mandou(ja);
    ultimo.current = p;
    // Só o último que se mandou devolve o campo ao que está gravado: um mais antigo a chegar apagava o que se escreveu depois.
    // Se falhou, o que se escreveu fica no campo, e volta a mandar-se antes de sair, exportar ou juntar uma medida.
    void mandar.current(p.v).then((certo) => {
      if (porIr.current || ultimo.current !== p) return;
      if (certo) { setVivo(null); gravou(ja); return; }
      if (saiu.current) return; // diz-se quando se voltar
      porIr.current = p;
      naoGravou(ja, () => { porIr.current = null; mandou(ja); setVivo(null); });
    });
    mandou(ja); // só depois de se pedir a gravação: pelo meio não se diz «Guardado»
  }, []);
  useEffect(() => { saiu.current = false; porMandar.add(ja); return () => { saiu.current = true; porMandar.delete(ja); ja(); gravou(ja); }; }, [ja]);
  const mudar = (v: T) => {
    setVivo(v);
    porIr.current = { v };
    escreveu(ja);
    if (relogio.current) clearTimeout(relogio.current);
    relogio.current = setTimeout(ja, 800);
  };
  return { mostrado: vivo ?? valor, mudar, ja };
}
function Texto({ nome, valor, onMudar }: { nome: string; valor: string; onMudar: (v: string) => Promise<boolean> }) {
  const { mostrado, mudar, ja } = useAoParar(valor, onMudar);
  return <label className="modelos-linha">{nome}<textarea className="campo" rows={Math.min(5, mostrado.split("\n").length + 1)} value={mostrado} onChange={(e) => mudar(e.target.value)} onBlur={ja} /></label>;
}
function Cor({ nome, valor, daMarca, onMudar }: { nome: string; valor: string; daMarca: ReturnType<typeof useCoresDaMarca>; onMudar: (v: string) => Promise<boolean> }) {
  const { mostrado, mudar } = useAoParar(valor, onMudar);
  return <EscolherCor nome={nome} cor={mostrado} daMarca={daMarca} onMudar={mudar} />;
}
function Imagem({ nome, disabled, onMudar }: { nome: string; disabled: boolean; onMudar: (caminho: string) => void }) {
  const { t } = useTextos();
  const escolher = async () => {
    const c = (await testeGanchos()).foto ?? (await open({ multiple: false, filters: [{ name: t("f.imagens"), extensions: IMAGENS }] }));
    if (typeof c === "string") onMudar(c);
  };
  return <div className="modelos-topo"><b className="cresce">{nome}</b><Botao aria-label={`${t("md.v.trocar")}: ${nome}`} disabled={disabled} onMouseDown={semTirarOCursor} onClick={(x) => { receberOCursor(x); void escolher(); }}>{t("md.v.trocar")}</Botao></div>;
}

function Exportar() {
  const { t, medida } = useTextos();
  const e = useConjunto();
  const [aceite, setAceite] = useState(false);
  const [feito, setFeito] = useState<string[] | null>(null);
  const [pasta, setPasta] = useState<string | null>(null);
  const aMais = [...new Set(e.medidas.flatMap((m) => m.avisos.filter((a) => a.tipo === "texto_nao_cabe").map((a) => m.aberto?.partes.find((p) => p.id === a.id)?.texto ?? "")))];
  const textos = aMais.join("\n");
  // Um sim vale para os textos que se viram; mudou algum, volta a perguntar-se.
  useEffect(() => setAceite(false), [textos]);
  // O que se exportou é da peça como estava: mudou alguma coisa, já não é este.
  const aEscrever = e.aEscrever > 0;
  useEffect(() => setFeito(null), [e.medidas, aEscrever]);
  const prontas = e.medidas.length > 0 && e.medidas.every((m) => m.aberto);
  const jaExiste = e.erro?.codigo === "ja_existe" && pasta;
  async function gravar(onde: string, sobrepor: boolean) {
    setFeito(null);
    setPasta(onde);
    if (!(await tudoGravado())) return;
    const nome = (m: IdDaMedida) => `${onde.replace(/[\\/]+$/, "")}/${nomeDeFicheiro(`${e.titulo} ${medida(m).nome}`)}.${e.ferramenta === "foto" ? "jpg" : "png"}`;
    setFeito(await exportarTodas(nome, sobrepor, aceite ? aMais : []));
  }
  const escolher = async () => {
    const onde = (await testeGanchos()).exportar ?? (await open({ directory: true }));
    if (typeof onde === "string") await gravar(onde, false);
  };
  return (
    <div className="modelos-campo">
      <TextoAMais textos={aMais} aceite={aceite} onAceitar={setAceite} />
      {jaExiste && <div className="foto-pergunta" role="alert"><p className="sem-espaco">{t("md.v.ja_existem")}</p><div className="foto-linha"><Botao onClick={() => void gravar(jaExiste, true)}>{t("f.original.por_cima")}</Botao></div></div>}
      <Botao variante="principal" disabled={!prontas || e.aFazer || (aMais.length > 0 && !aceite)} onMouseDown={semTirarOCursor} onClick={(x) => { receberOCursor(x); void escolher(); }}>{t("md.v.exportar")}</Botao>
      {feito && <div role="status"><b>{t("f.exportado")}</b>{feito.map((c) => <span key={c} className="mut pequeno foto-caminho">{c}</span>)}</div>}
    </div>
  );
}
