// Montar sem projecto: começar uma peça ou abrir um projecto; e a pergunta quando não se sabe se já há um no Hub.
import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Botao } from "../base/componentes";
import { ENSAIO } from "../base/ensaio";
import { lerUltimo, type useProjectoDaPeca } from "./abrirProjecto";

type SemSaber = NonNullable<ReturnType<typeof useProjectoDaPeca>["semSaber"]>;

export function PerguntarAntes({ peca, titulo, motivo, tentar, comecarNovo }: SemSaber) {
  return (
    <section className="cartao corte-pilha" role="alert">
      <h1>{peca.titulo}</h1>
      <p>{titulo} {motivo}</p>
      <div className="corte-linha">
        <Botao variante="principal" onClick={tentar}>Tentar outra vez</Botao>
        <Botao onClick={comecarNovo}>Começar um novo</Botao>
      </div>
      <p className="mut">Se começares um novo e já houver outro no Hub, o editor pergunta-te depois com qual ficas.</p>
    </section>
  );
}

export function SemProjecto(props: { erro: string | null; criar: (t: string) => void; abrir: (c: string) => void }) {
  const [titulo, setTitulo] = useState("");
  const ultimo = lerUltimo();
  const escolher = async () => {
    const c = await open({ multiple: false, filters: [{ name: "Projecto do HN Estúdio", extensions: ["hnestudio"] }] });
    if (typeof c === "string") props.abrir(c);
  };
  return (
      <section className="cartao corte-pilha">
        <h1>Começar uma peça</h1>
        <label className="corte-campo">
          <span>Título da peça</span>
          <input
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            placeholder="Ex.: Reel · o erro que estraga a unha"
            onKeyDown={(e) => e.key === "Enter" && props.criar(titulo)}
          />
        </label>
        <div className="corte-linha">
          <Botao variante="principal" onClick={() => props.criar(titulo)}>Novo projecto</Botao>
          <Botao onClick={escolher}>Abrir projecto…</Botao>
          {ultimo && (
            <Botao onClick={() => props.abrir(ultimo)} title={ultimo}>Abrir o último</Botao>
          )}
        </div>
        <p className="mut">
          O projecto grava sozinho em Documentos › {ENSAIO ? "HN Estúdio (ensaio)" : "HN Estúdio"} › Projectos. Para trabalhar numa peça do Hub, escolhe-a na
          lista de «O meu trabalho»: abre-se o projecto dela, ou começa um ligado à peça.
        </p>
        {props.erro && <p className="corte-erro">{props.erro}</p>}
      </section>
  );
}

