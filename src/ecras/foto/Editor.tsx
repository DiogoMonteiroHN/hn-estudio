// O ecrã de editar uma imagem: em cima o que se regula na ferramenta, à esquerda as ferramentas, ao meio a imagem, à direita
// a camada escolhida e a lista das camadas.
import { COPIA } from "../base/copia";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import type { Chave } from "../../lingua/textos";
import { Botao } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { coresDeDestaque, useMarcaDaPeca } from "../capa/marca";
import { useSessaoDoHub } from "../inicio/hub";
import { seFosseImagem, accaoDaTecla, escreverTecla, type Accao } from "./accoes";
import { BotaoIc } from "./campos";
import { Camadas, duplicar } from "./Camadas";
import { Avisos, EntregaFalhada, Entregar, Exportar } from "./Dialogos";
import { degradeDe, useLivros } from "./biblioteca";
import { pelaTecla } from "./catalogo";
import { BarraDeLado } from "./BarraDeLado";
import { encontrar, juntar, limitesDe, raizes } from "./geometria";
import { Ic } from "./icones";
import { eStory, medidaDaPeca, semForma } from "./medidas";
import { fraseDoErro, frasesDosAvisos } from "./mensagens";
import { aplicar, arrumarMesa, cancelar, escolherFerramenta, escreverProporcao, haPorAplicar, mesaAgora, mudouOAlvo, mudarMesa, mudarValor, transformar, trocarCores, useMesa, valoresDe } from "./mesa";
import { motor, viaDosPixeis } from "./motor";
import { Opcoes } from "./Opcoes";
import { abrirAccao, aplicarAccao, cancelarAccao, recuarAccao, situacao } from "./janelas";
import { JanelaDaAccao } from "./JanelaDaAccao";
import { Menus } from "./Menus";
import { Amostras, Caminhos, Canais, Historico } from "./Paineis";
import { Painel } from "./Painel";
import { Histograma } from "./Quadros";
import { Tela, type ComandosDaTela } from "./Tela";
import { sairDaMascara } from "./passos";
import { calarAvisos, calarErro, colocar, colocarBytes, desfazer, emCurso, fazer, fotoAgora, guardarJa, novoGesto, previa, reabrir, refazer, sair, useFoto } from "./trabalho";
import "./foto.css";

export const IMAGENS = ["jpg", "jpeg", "png", "webp", "psd", "psb"];
/** Para os ensaios (e2e/foto-ferramentas.mjs): o que está aberto, só para ler. Não muda nada para quem usa. */
declare global { interface Window { __hnFoto?: () => { doc: ReturnType<typeof fotoAgora>["doc"]; guardado: string; ocupado: boolean; mesa: ReturnType<typeof mesaAgora>; via: string } } }
window.__hnFoto = () => ({ doc: fotoAgora().doc, guardado: fotoAgora().guardado, ocupado: emCurso(), mesa: mesaAgora(), via: viaDosPixeis() });

const EM_CIMA = ["propriedades", "amostras", "histograma"] as const;
const EM_BAIXO = ["camadas", "canais", "caminhos", "historico"] as const;

/** O que só muda a vista não fecha o que está a meio: aproxima-se para acertar o recorte. */
const SO_DE_VER = ["aproximar", "afastar", "ajustar", "igual", "vista_direita", "reguas", "guias", "grelha", "encaixe"];

export function Editor() {
  const { t } = useLingua();
  const nav = useNavegacao();
  const foto = useFoto();
  if (foto.fase === "aberto" && foto.doc && foto.dados) return <Aberto />;
  return (
    <div className="ecra foto-vazio">
      {foto.fase === "a_abrir" ? <p className="mut" role="status">{t("f.a_abrir")}</p> : (
        <>
          <p role={foto.erro ? "alert" : undefined}>{foto.erro ? fraseDoErro(t, foto.erro) : t("f.nada_aberto")}</p>
          <div className="foto-linha">
            {foto.caminho && <Botao variante="principal" onClick={() => void reabrir()}>{t("f.reabrir")}</Botao>}
            <Botao variante={foto.caminho ? "secundario" : "principal"} onClick={() => nav.ir("foto")}>{t("f.ir_ao_inicio")}</Botao>
          </div>
        </>
      )}
      {foto.aTrabalhar && <Demora />}
    </div>
  );
}

function Separadores<T extends string>({ itens, qual, escolher }: { itens: readonly T[]; qual: T; escolher: (x: T) => void }) {
  const { t } = useLingua();
  return (
    <div className="foto-separadores" role="tablist">
      {itens.map((x) => <button key={x} type="button" role="tab" data-painel={x} aria-selected={qual === x} onClick={() => escolher(x)}>{t(x === "camadas" ? "f.camadas" : (`f.pn.${x}` as Chave))}</button>)}
    </div>
  );
}

/** Quando o motor demora mais do que é razoável, há como o parar. */
function Demora() {
  const { t } = useLingua();
  const [muito, setMuito] = useState(false);
  useEffect(() => {
    const r = setTimeout(() => setMuito(true), 15_000);
    return () => clearTimeout(r);
  }, []);
  return <div className="foto-demora" role="status"><span>{t(muito ? "f.demora" : "f.a_trabalhar")}</span>{muito && <Botao onClick={() => void motor.parar()}>{t("f.parar")}</Botao>}</div>;
}

function Aberto() {
  const { t } = useLingua();
  const foto = useFoto();
  const doc = foto.doc!;
  const dados = foto.dados!;
  const mesa = useMesa();
  const { ferramenta } = mesa;
  useLivros();
  const [zona, setZona] = useState(true);
  const [nota, setNota] = useState<number | null>(null);
  const [janela, setJanela] = useState<"exportar" | "entregar" | null>(null);
  const [zoom, setZoom] = useState(1);
  const [fontes, setFontes] = useState<string[]>(["Montserrat"]);
  const [focoNoTexto, setFoco] = useState(0);
  const [dica, setDica] = useState<Chave | null>(null);
  const [emCima, setEmCima] = useState<(typeof EM_CIMA)[number]>("propriedades");
  const [emBaixo, setEmBaixo] = useState<(typeof EM_BAIXO)[number]>("camadas");
  const comandos = useRef<ComandosDaTela | null>(null);
  const activa = encontrar(doc.camadas, doc.activa);
  const story = eStory(doc.largura, doc.altura);
  const { quem } = useSessaoDoHub();
  const estadoDaMarca = useMarcaDaPeca(quem ? dados.peca?.marca : null);
  const marca = estadoDaMarca.tipo === "lida" ? estadoDaMarca.marca : null;
  const daMarca = useMemo(() => coresDeDestaque(marca).slice(0, 12), [marca]);
  const avisos = frasesDosAvisos(t, foto.avisos);

  useEffect(() => {
    motor.fontes().then(({ families }) => setFontes([...new Set(["Montserrat", ...families])]), () => undefined);
    return () => void sair(); // sair do ecrã grava já
  }, []);
  useEffect(() => {
    if (!dica) return void (aSeguir.current = null);
    // As que trazem um botão ficam mais tempo: há que ler e decidir.
    const r = setTimeout(() => setDica(null), dica.startsWith("f.so_pixeis") || dica === "f.fora_da_mascara" ? 12000 : 5000);
    return () => clearTimeout(r);
  }, [dica]);

  // Outro trabalho, ou a medida que mudou com um desfazer: o que estava a meio já não é desta imagem.
  useEffect(() => { arrumarMesa(); setNota(null); }, [doc.abertura, doc.largura, doc.altura]);
  useEffect(() => setDica(null), [ferramenta, doc.activa]);

  const porImagem = async () => {
    const c = await open({ multiple: true, filters: [{ name: t("f.imagens"), extensions: IMAGENS }] });
    for (const caminho of c ?? []) await colocar(caminho);
    escolherFerramenta("mover");
  };
  const porLogotipo = async (id: string, formato: string, nome: string) => {
    const b = await invoke<ArrayBuffer | number[]>("hub_marca_ficheiro", { id }).catch(() => null);
    if (!b) return setDica("f.logotipo.falhou");
    await colocarBytes(new Uint8Array(b as ArrayBuffer), formato.toLowerCase(), nome);
    escolherFerramenta("mover");
  };

  /** O que os menus e as teclas mandam: o que é do ecrã faz-se aqui, o resto vai para o motor ou abre a janela dele. */
  const executar = (x: Accao) => {
    if (mesaAgora().accao) return;
    setDica(null); // o recado era da acção anterior
    // Numa imagem importada, num texto ou numa forma: diz o que falta, e o botão do recado passa-a e continua.
    if (seFosseImagem(x, situacao())) { aSeguir.current = x; return setDica(activa?.tipo === "objecto" ? "f.so_pixeis.imagem" : "f.so_pixeis"); }
    if (x.pode && !x.pode(situacao())) return;
    // O recorte ou a transformação a meio fecham-se primeiro; recusados, fica tudo como está. Só depois se olha para a imagem.
    if (haPorAplicar() && !SO_DE_VER.includes(x.id)) return void aplicar().then(() => setTimeout(() => !haPorAplicar() && executarAgora.current(x)));
    const m = mesaAgora();
    const doEcra: Record<string, () => unknown> = {
      transformar: () => comecarTransformar(), deformar: () => comecarTransformar(true), duplicar: () => activa && (doc.seleccao && activa.tipo === "pixeis" ? fazer({ id: "layer.new.layerViaCopy" }) : duplicar(activa, t)),
      transformar_seleccao: () => doc.seleccao && transformar(doc.seleccao, "seleccao"),
      aproximar: () => comandos.current?.aproximar(1.25), afastar: () => comandos.current?.aproximar(0.8), ajustar: () => comandos.current?.ajustar(), igual: () => comandos.current?.igual(), vista_direita: () => mudarMesa({ angulo: 0 }),
      reguas: () => mudarMesa({ reguas: !m.reguas }), guias: () => mudarMesa({ guias: !m.guias }), grelha: () => mudarMesa({ grelha: !m.grelha }), encaixe: () => mudarMesa({ encaixe: !m.encaixe }),
    };
    if (x.doEcra) return void doEcra[x.id]();
    if (["edit.copy", "edit.copyMerged", "edit.cut"].includes(x.id)) return copiarCom(x.id);
    abrirAccao(x, undefined, setDica);
  };
  /** O que se mandou fazer e espera que a camada passe a imagem. */
  const aSeguir = useRef<Accao | null>(null);
  /** O recado veio de um gesto na imagem: o que se pediu antes num menu já não conta. */
  const avisarDaTela = (d: Chave) => { aSeguir.current = null; setDica(d); };
  const passarAImagem = async (layer: number) => {
    const x = aSeguir.current;
    setDica(null);
    calarErro();
    if ((await fazer({ id: "layer.rasterize.layer", params: { layer } })) && x) setTimeout(() => executarAgora.current(x));
  };
  const executarAgora = useRef(executar);
  executarAgora.current = executar;
  // O que se copia daqui fica no motor. Escreve-se também na área de transferência, para um Ctrl+V a seguir saber que o último foi este.
  const aCopiar = useRef("edit.copy");
  const copiarCom = (id: string) => {
    aCopiar.current = id;
    document.execCommand("copy");
    aCopiar.current = "edit.copy";
  };

  // Largar ficheiros em cima da janela, e colar uma imagem.
  const nomeDaColada = useRef("");
  nomeDaColada.current = t("f.camada.colada");
  useEffect(() => {
    let largar: (() => void) | undefined;
    let fora = false;
    getCurrentWebview().onDragDropEvent((ev) => {
      if (ev.payload.type !== "drop" || mesaAgora().accao) return;
      const bons = ev.payload.paths.filter((p) => IMAGENS.includes(p.split(".").pop()?.toLowerCase() ?? ""));
      if (!bons.length) return setDica("f.erro.formato_desconhecido");
      void (async () => { for (const p of bons) await colocar(p); })();
    }).then((f) => (fora ? f() : (largar = f)), () => undefined);
    // Conta onde está o cursor agora: o alvo do acontecimento é o último campo onde se escreveu, mesmo já de volta à imagem.
    const noutroSitio = () => !!document.activeElement?.closest("textarea, input:not([type=range]):not([type=checkbox])") || !!document.querySelector("dialog[open]") || mesaAgora().accao !== null;
    const copiar = (e: ClipboardEvent) => {
      if (noutroSitio() || getSelection()?.toString()) return;
      e.preventDefault();
      e.clipboardData?.setData("text/plain", COPIA.foto);
      const id = e.type === "cut" ? "edit.cut" : aCopiar.current;
      void (async () => {
        if (haPorAplicar()) await aplicar();
        if (!haPorAplicar() && (await fazer({ id }))) mudarMesa({ copiado: true });
      })();
    };
    const colar = (e: ClipboardEvent) => {
      // Numa caixa de escrita cola-se o texto: o Excel e o PowerPoint copiam também uma imagem dele.
      if (noutroSitio()) return;
      const f = [...(e.clipboardData?.files ?? [])].find((x) => ["image/png", "image/jpeg", "image/webp"].includes(x.type));
      e.preventDefault();
      if (!f && !mesaAgora().copiado) return setDica("f.ac.nada_copiado");
      void (async () => {
        if (haPorAplicar()) await aplicar();
        if (haPorAplicar()) return;
        if (!f) await fazer({ id: "edit.paste" });
        else await colocarBytes(new Uint8Array(await f.arrayBuffer()), f.type.slice(6), nomeDaColada.current);
      })();
    };
    window.addEventListener("paste", colar);
    window.addEventListener("copy", copiar);
    window.addEventListener("cut", copiar);
    return () => {
      fora = true;
      largar?.();
      window.removeEventListener("paste", colar);
      window.removeEventListener("copy", copiar);
      window.removeEventListener("cut", copiar);
    };
  }, []);

  // Os atalhos. Uma referência, para não ligar e desligar a cada mudança.
  const setas = useRef<{ chave: string; dx: number; dy: number } | null>(null);
  const tecla = useRef<(e: KeyboardEvent) => void>(() => undefined);
  tecla.current = (e) => {
    const campo = e.key === "Escape" && !janela ? (e.target as HTMLElement).closest?.<HTMLElement>(".foto textarea, .foto input[type=text]") : null;
    if (campo) {
      // Esc sai do campo; a escrever uma selecção em forma de texto, desiste dela.
      campo.blur();
      return void (mesa.textoParaSeleccao !== null && cancelar());
    }
    if (janela || document.querySelector("dialog[open]") || (e.target as HTMLElement).closest?.("textarea, select, input:not([type=range]):not([type=checkbox])")) return;
    const k = e.key.toLowerCase();
    const fazerEste = (f: () => unknown) => {
      e.preventDefault();
      void f();
    };
    const zooms = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey ? { "+": 1.25, "=": 1.25, "-": 0.8 }[k] : undefined;
    if (zooms) return fazerEste(() => comandos.current?.aproximar(zooms));
    // Com uma janela aberta só há aplicar, desistir e recuar.
    if (mesa.accao) {
      if (k === "escape") return fazerEste(cancelarAccao);
      if (k === "enter" && !(e.target as HTMLElement).closest?.("button")) return fazerEste(aplicarAccao);
      if (k === "z" && (e.ctrlKey || e.metaKey)) return fazerEste(recuarAccao);
      return;
    }
    const v = valoresDe(ferramenta);
    const noBotao = (e.target as HTMLElement).closest?.("button, [role=option], [role=menu]");
    // Antes do Ctrl: num teclado português escrevem-se com AltGr, que o Windows dá como Ctrl e Alt juntos. Com Shift o mesmo
    // teclado dá outra coisa, e por isso a dureza também anda com «,» e «.».
    if ((k === "[" || k === "]") && "tamanho" in v) return fazerEste(() => { const n = Number(v.tamanho); mudarValor("tamanho", k === "]" ? Math.min(1000, Math.max(n + 1, Math.round(n * 1.2))) : Math.max(1, Math.min(n - 1, Math.round(n / 1.2)))); });
    if (["{", "}", ",", "."].includes(k) && !e.ctrlKey && "dureza" in v) return fazerEste(() => mudarValor("dureza", Math.min(100, Math.max(0, Number(v.dureza) + (k === "}" || k === "." ? 25 : -25)))));
    if (e.ctrlKey || e.metaKey) {
      if (k === "z") return fazerEste(e.shiftKey ? refazer : mesa.transformar ? cancelar : desfazer);
      if (k === "y") return fazerEste(refazer);
      if (k === "s") return fazerEste(e.shiftKey ? () => setJanela("exportar") : guardarJa);
      if (e.shiftKey && k === "+") return fazerEste(() => comandos.current?.aproximar(1.25));
      if (["c", "x", "v"].includes(k) && !e.shiftKey && !e.altKey) return; // o navegador diz «copiar», «cortar» e «colar» a seguir
      // Num teclado português o AltGr chega como Ctrl e Alt juntos: aí só contam as letras e os números.
      const x = accaoDaTecla(escreverTecla(e));
      if (x && !mesa.transformar) return fazerEste(() => executar(x));
      return;
    }
    if (e.altKey) return;
    if (k === "f5" && e.shiftKey) return fazerEste(() => executar(accaoDaTecla("Shift+F5")!));
    if (k === "escape") return fazerEste(() => {
      if (comandos.current?.largar()) return;
      if (haPorAplicar()) return cancelar();
      if (mesa.angulo) return mudarMesa({ angulo: 0 });
      return doc.seleccao && fazer({ id: "select.deselect" });
    });
    if (k === "enter" && !noBotao) return fazerEste(() => comandos.current?.acabar() || (haPorAplicar() && aplicar()));
    if (k === "delete" || k === "backspace") return fazerEste(() => comandos.current?.apagar() || (activa && !haPorAplicar() && fazer(doc.seleccao ? { id: "edit.clear" } : { id: "layer.delete" })));
    if (k.startsWith("arrow") && ferramenta === "mover" && activa && !mesa.transformar && (e.target as HTMLElement).closest?.("input, [role=option]") === null) {
      const n = e.shiftKey ? 10 : 1;
      const [dx, dy] = { arrowleft: [-n, 0], arrowright: [n, 0], arrowup: [0, -n], arrowdown: [0, n] }[k] ?? [0, 0];
      // Com a tecla em baixo é um gesto só, que se desfaz de uma vez.
      const s = e.repeat && setas.current ? setas.current : { chave: novoGesto("setas"), dx: 0, dy: 0 };
      setas.current = { chave: s.chave, dx: s.dx + dx, dy: s.dy + dy };
      return fazerEste(() => previa(s.chave, [{ id: "layer.translate", params: { dx: s.dx + dx, dy: s.dy + dy } }]));
    }
    if (e.repeat || mesa.transformar) return;
    if (/^[0-9]$/.test(k) && !e.shiftKey && "opacidade" in v) return fazerEste(() => {
      // Dois algarismos seguidos dão o número certo: 4 e 5 são 45%.
      const agora = Date.now();
      const n = agora - algarismo.current.em < 600 ? algarismo.current.n * 10 + Number(k) : Number(k) * 10 || 100;
      algarismo.current = agora - algarismo.current.em < 600 ? { em: 0, n: 0 } : { em: agora, n: Number(k) };
      mudarValor("opacidade", Math.min(100, Math.max(1, n)));
    });
    if (k === "x") return fazerEste(trocarCores);
    if (k === "d") return fazerEste(() => mudarMesa({ frente: "#000000", fundo: "#FFFFFF" }));
    if (k === "q") return fazerEste(() => fazer({ id: "select.editInQuickMaskMode", params: { on: !doc.mascaraRapida } }));
    const f = pelaTecla(k, e.shiftKey, ferramenta, mesaAgora().ultimas);
    if (f) fazerEste(() => escolherFerramenta(f));
  };
  const algarismo = useRef({ em: 0, n: 0 });
  const escolhidas = `${doc.activa}|${doc.seleccionadas.join()}`;
  useEffect(() => mudouOAlvo, [escolhidas]);
  const comecarTransformar = (malha = false) => {
    if (!activa) return setDica("f.sem_camada");
    const caixa = juntar(raizes(doc.camadas, doc.seleccionadas).map((c) => (c.trancada ? null : limitesDe(c))));
    if (!caixa) return setDica("f.erro.camada_bloqueada");
    transformar(doc.seleccao && activa.tipo === "pixeis" ? doc.seleccao : caixa, "camada", "livre", malha);
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => tecla.current(e);
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, []);

  // Com uma janela aberta, o resto do ecrã espera por ela.
  const comJanela = mesa.accao !== null;
  useEffect(() => { document.querySelectorAll<HTMLElement>(".foto > :not(.foto-meio-ecra)").forEach((x) => { x.inert = comJanela; }); }, [comJanela]);

  const pede = dados.peca && !semForma(dados.peca.destinos) && medidaDaPeca(dados.peca.destinos);

  return (
    // Depois de carregar num botão com o rato, o teclado volta à imagem: senão o Espaço, que arrasta a vista, carregava-o outra vez.
    <div className="foto" onClick={(e) => e.detail > 0 && !(e.target as Element).closest("[role=dialog], [role=menu]") && (e.target as Element).closest("button")?.blur()}>
      <header className="foto-topo">
        <BotaoIc n="desfazer" nome={t("f.desfazer")} disabled={!doc.podeDesfazer} onClick={() => void (mesa.transformar ? cancelar() : desfazer())} />
        <BotaoIc n="refazer" nome={t("f.refazer")} disabled={!doc.podeRefazer} onClick={() => void refazer()} />
        <b className="foto-titulo" title={dados.titulo}>{dados.titulo}</b>
        <Menus fazer={executar} />
        <span className="chip foto-medida">{pede ? `${t(pede.nome)}, ` : ""}{doc.largura} × {doc.altura}</span>
        <span className={`foto-guardado ${foto.guardado}`} role="status">{t(`f.guardado.${foto.guardado}`)}</span>
        {foto.guardado === "falhou" && <Botao onClick={() => void guardarJa()}>{t("f.tentar")}</Botao>}
        <span className="cresce" />
        {story && <label className="foto-visto"><input type="checkbox" checked={zona} onChange={(e) => setZona(e.target.checked)} />{t("f.zona")}</label>}
        <div className="foto-zoom">
          <button type="button" className="foto-ic" aria-label={t("f.afastar")} title={t("f.afastar")} onClick={() => comandos.current?.aproximar(0.8)}>−</button>
          <button type="button" className="foto-ic foto-zoom-valor" title={t("f.ajustar_ao_ecra")} onClick={() => comandos.current?.ajustar()}>{Math.round(zoom * 100)}%</button>
          <button type="button" className="foto-ic" aria-label={t("f.aproximar")} title={t("f.aproximar")} onClick={() => comandos.current?.aproximar(1.25)}>+</button>
        </div>
        <Botao disabled={comJanela} onClick={() => setJanela("exportar")}>{t("f.exportar")}</Botao>
        {dados.peca && <Botao variante="principal" disabled={!quem || comJanela} title={quem ? undefined : t("f.ent.sem_hub")} onClick={() => setJanela("entregar")}>{t("f.entregar")}</Botao>}
      </header>

      <Opcoes doc={doc} fontes={fontes} daMarca={daMarca} comandos={comandos} />
      <BarraDeLado doc={doc} daMarca={daMarca} />

      <div className="foto-meio-ecra">
        <Tela
          doc={doc} zona={zona && story && !mesa.recorte} degrade={degradeDe(valoresDe("gradiente").degrade)} nota={nota} mudarNota={setNota}
          aoEscolherTexto={() => { setEmCima("propriedades"); setFoco((n) => n + 1); }} comandos={comandos} aoMudarZoom={setZoom} avisar={avisarDaTela}
        />
        <div className="foto-recados">
          {janela !== "entregar" && <EntregaFalhada />}
          {foto.erro && <div className="aviso-erro foto-recado" role="alert"><span className="cresce">{fraseDoErro(t, foto.erro)}</span>{foto.erro.codigo === "precisa_de_pixeis" && activa && ["objecto", "texto", "forma", "cor"].includes(activa.tipo) && !comJanela && <Botao onClick={() => void passarAImagem(activa.id)}>{t(activa.tipo === "objecto" ? "f.retocar_imagem" : "f.passar_a_imagem")}</Botao>}
            {foto.erro.codigo === "na_mascara" && (doc.mascaraRapida || doc.alvoMascara) && <Botao onClick={() => { calarErro(); void fazer(sairDaMascara(doc)); }}>{t("f.sair_da_mascara")}</Botao>}<BotaoIc n="fechar" nome={t("f.fechar")} onClick={calarErro} /></div>}
          {dica && <div className="foto-recado" role="status"><span className="cresce">{t(dica)}</span>{dica.startsWith("f.so_pixeis") && activa && <Botao onClick={() => void passarAImagem(activa.id)}>{t(activa.tipo === "objecto" ? "f.retocar_imagem" : "f.passar_a_imagem")}</Botao>}
            {dica === "f.fora_da_mascara" && <Botao onClick={() => { setDica(null); void fazer(sairDaMascara(doc)); }}>{t("f.sair_da_mascara")}</Botao>}</div>}
          {avisos.length > 0 && <div className="foto-recado foto-recado-avisos"><Avisos titulo={t("f.avisos.abrir")} frases={avisos} /><BotaoIc n="fechar" nome={t("f.fechar")} onClick={calarAvisos} /></div>}
        </div>
        {foto.aTrabalhar && <Demora />}
        <JanelaDaAccao daMarca={daMarca} />
      </div>

      <aside className="foto-lado">
        <div className="foto-cartao foto-cartao-cima">
          <Separadores itens={EM_CIMA} qual={emCima} escolher={setEmCima} />
          {emCima === "amostras" ? <Amostras daMarca={daMarca} comMarca={!!marca} /> : emCima === "histograma" ? <Histograma />
            : activa ? <Painel camada={activa} doc={doc} fontes={fontes} daMarca={daMarca} focoNoTexto={focoNoTexto} aoFocar={() => setFoco(0)} /> : <section className="foto-painel"><p className="mut sem-espaco"><Ic n="outra" /> {t("f.sem_camada")}</p></section>}
        </div>
        <div className="foto-cartao foto-cartao-baixo">
          <Separadores itens={EM_BAIXO} qual={emBaixo} escolher={setEmBaixo} />
          {emBaixo === "canais" ? <Canais doc={doc} /> : emBaixo === "caminhos" ? <Caminhos doc={doc} /> : emBaixo === "historico" ? <Historico doc={doc} />
            : <Camadas doc={doc} marca={marca} porImagem={() => void porImagem()} porLogotipo={(id, f, n) => void porLogotipo(id, f, n)} />}
        </div>
      </aside>

      {janela === "exportar" && <Exportar doc={doc} dados={dados} fechar={() => setJanela(null)} />}
      {janela === "entregar" && <Entregar doc={doc} dados={dados} fechar={() => setJanela(null)} recortar={(p) => { setJanela(null); escolherFerramenta("recortar", escreverProporcao(p)); }} />}
    </div>
  );
}
