// O topo do Montar: título, destino, o que está guardado (computador e Hub), desfazer e as ferramentas. «Entregar» está no topo do módulo.
import { useEffect, useRef, useState } from "react";
import { Botao } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { mudarDestino } from "../corte/cadencia";
import { DESTINOS_ESCOLHIVEIS, destinoDoProjecto } from "../corte/destino";
import { useMontagem } from "./montagem";
import { estaPronto } from "./pronto";
import { useASeguir } from "./useASeguir";
import type { Edicao } from "../corte/edicaoDoProjecto";
import type { EstadoGravacao, Projecto } from "../corte/projecto";
import { AFazer } from "../computador/AFazer"; // F3
import { EstadoDoProjectoNoHub } from "../inicio/NoHub"; // F3

function textoGravacao(estado: EstadoGravacao, agora: number): string {
  switch (estado.tipo) {
    case "a_gravar": return "A guardar…";
    case "por_gravar": return "Por guardar";
    case "erro": return "Não guardou";
    case "gravado": {
      const s = Math.max(0, Math.round((agora - estado.em.getTime()) / 1000));
      return s < 60 ? `Guardado há ${s} s` : `Guardado há ${Math.round(s / 60)} min`;
    }
  }
}

export function Topo(props: {
  projecto: Projecto;
  estado: EstadoGravacao;
  caminho: string;
  alterar: (f: (p: Projecto) => Projecto) => void;
  edicao: Edicao;
  reabrir: () => void;
  avisoDestino: string | null;
  mudouDestino: () => void;
  aEditar: boolean;
  mudarAEditar: (sim: boolean) => void;
}) {
  const { projecto: p, estado, edicao } = props;
  const nav = useNavegacao();
  const { passo } = useASeguir(p);
  const aTrabalhar = useMontagem(p.id).passo !== null;
  const pronto = estaPronto(p, passo) && !aTrabalhar;
  // «Entregar» só chama a atenção quando já não há nada por decidir. Na vista simples a acção principal é «Exportar».
  const { mudarProntoParaEntregar } = nav;
  const destacar = pronto && props.aEditar;
  useEffect(() => {
    mudarProntoParaEntregar(destacar);
    return () => mudarProntoParaEntregar(false);
  }, [destacar, mudarProntoParaEntregar]);
  const [agora, setAgora] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const [nota, setNota] = useState<string | null>(null);
  const feito = edicao.historico.feitos[edicao.historico.feitos.length - 1];
  const desfeito = edicao.historico.desfeitos[edicao.historico.desfeitos.length - 1];
  const andar = (sentido: "desfazer" | "refazer") => {
    setNota(null);
    if (!(sentido === "desfazer" ? feito : desfeito)) return;
    edicao
      .andar(sentido)
      .then((nome) => {
        if (nome === null) setNota("O projecto mudou entretanto por outro lado, por isso já não dá para voltar atrás a partir daqui.");
      })
      .catch((e) => setNota(`Não ficou feito: ${String(e)}`));
  };
  const actual = useRef(andar);
  actual.current = andar;
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target instanceof HTMLElement ? e.target : null;
      const aEscrever = alvo?.closest('input:not([type="range"], [type="checkbox"], [type="radio"]), select, textarea, [contenteditable]');
      if (e.defaultPrevented || e.altKey || !(e.ctrlKey || e.metaKey) || aEscrever) return;
      const k = e.key.toLowerCase();
      if (k !== "z" && k !== "y") return;
      e.preventDefault();
      actual.current(k === "y" || e.shiftKey ? "refazer" : "desfazer");
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, []);

  const d = p.destino;
  const medidas = `${d.largura}×${d.altura} · ${d.codec_video.toUpperCase()} · ${String(d.volume_lufs).replace("-", "−")} LUFS`;
  return (
    <header className="montar-topo">
      <h1 className="so-leitor">Montar</h1>
      <input
        className="corte-titulo"
        value={p.peca.titulo}
        onChange={(e) => {
          const titulo = e.target.value;
          props.alterar((x) => ({ ...x, peca: { ...x.peca, titulo } }));
        }}
        aria-label="Título da peça"
      />
      <select
        className="montar-destino"
        aria-label="Destino do vídeo"
        title={medidas}
        value={DESTINOS_ESCOLHIVEIS.some((x) => x.id === d.codigo) ? d.codigo : ""}
        onChange={(e) => {
          const { destino } = destinoDoProjecto(e.target.value);
          props.alterar((x) => mudarDestino(x, destino));
          props.mudouDestino();
        }}
      >
        {!DESTINOS_ESCOLHIVEIS.some((x) => x.id === d.codigo) && <option value="">{d.nome}</option>}
        {DESTINOS_ESCOLHIVEIS.map((x) => (
          <option key={x.id} value={x.id}>{x.nome}</option>
        ))}
      </select>
      {nav.peca && <Botao variante="fantasma" className="montar-destinos" onClick={() => nav.ir("destino")}>Para onde vai</Botao>}
      <div className="corte-estado" title={estado.tipo === "erro" ? estado.mensagem : props.caminho}>
        <span className={"ponto" + (estado.tipo === "gravado" ? " ok" : estado.tipo === "erro" ? " erro" : "")} />
        {textoGravacao(estado, agora)}
      </div>
      <EstadoDoProjectoNoHub caminho={props.caminho} />
      <AFazer />
      <div className="montar-accoes">
        <Botao onClick={() => andar("desfazer")} disabled={!feito} title={feito ? `Desfazer: ${feito.nome} (Ctrl+Z)` : "Nada para desfazer"}>Desfazer</Botao>
        <Botao onClick={() => andar("refazer")} disabled={!desfeito} title={desfeito ? `Refazer: ${desfeito.nome} (Ctrl+Shift+Z)` : "Nada para refazer"}>Refazer</Botao>
        {/* Com o vídeo pronto, «Editar» está ao lado de «Exportar». */}
        {(props.aEditar || !pronto) && <Botao onClick={() => props.mudarAEditar(!props.aEditar)} title={props.aEditar ? "Volta ao vídeo e ao passo seguinte. O que fizeste fica." : "Abre a linha do tempo e as ferramentas todas"}>{props.aEditar ? "Fechar a edição" : "Editar"}</Botao>}
      </div>
      {props.avisoDestino && <p className="corte-aviso corte-largo">{props.avisoDestino}</p>}
      {nota && <p className="corte-aviso corte-largo" role="status">{nota}</p>}
      {estado.tipo === "erro" && (
        <p className="corte-erro corte-largo" role="alert">
          {estado.mensagem}
          {estado.mensagem.includes("mais recente") && (
            <> <Botao onClick={props.reabrir}>Reabrir o do disco</Botao></>
          )}
        </p>
      )}
    </header>
  );
}
