// Imagem · Separador Plano: que parte se vê de um bruto que não tem a forma do vídeo. Escolhe-se sozinha ao fazer o vídeo (`ia/recortar.rs`);
// aqui muda-se à mão.
import { Botao } from "../base/componentes";
import type { Clip } from "../corte/projecto";
import type { NoMontar } from "../montar/contexto";
import { comParteEscolhida, parteVista, recorteDe, sobraDe } from "./medidas";
import { Cursor, planoVisto, useImagemDoClip } from "./pecas";
import "./imagem.css";

/** Cortar menos do que isto não se nota (`CORTA`, em `ia/recortar.rs`). */
const CORTA = 0.02;

export function QueParteSeVe(m: NoMontar) {
  return m.clip ? <DoPlano key={m.clip.id} m={m} clip={planoVisto(m)!} /> : null;
}

function DoPlano({ m, clip }: { m: NoMontar; clip: Clip }) {
  const { projecto: p } = m;
  const d = useImagemDoClip(m);
  const vista = parteVista(p, clip, d.imagem);
  const eixo = vista.parte[0] <= vista.parte[1] ? 0 : 1;
  if (1 - vista.parte[eixo] <= CORTA) return null;
  const valor = Math.round(sobraDe(vista)[eixo] * 100);
  const por = recorteDe(d.imagem, clip)?.por;
  const com = (v: number) => comParteEscolhida(p, clip, eixo, v / 100);
  return (
    <section className="cartao im-cartao" aria-label="Que parte se vê">
      <h2>Que parte se vê</h2>
      <p className="pequeno">
        {eixo === 0 ? "O que filmaste é mais largo do que o vídeo." : "O que filmaste é mais alto do que o vídeo."}{" "}
        {por === "ia" ? "Pus à vista o que interessa neste plano." : por === "davi" ? "Esta parte foi escolhida por ti." : "Está à vista a parte do meio."}
      </p>
      <Cursor id="im-parte" nome={eixo === 0 ? "Da esquerda para a direita" : "De cima para baixo"} valor={valor} min={0} max={100} unidade="%" neutro={50} aoVer={(v) => d.ver(com(v))} aoLargar={(v) => d.guardar("Que parte se vê", com(v))} />
      <div className="corte-linha">
        <Botao disabled={valor === 50 && por === "davi"} onClick={() => d.guardar("Que parte se vê: ao meio", com(50))}>Ao meio</Botao>
      </div>
      {d.nota && <p className="corte-aviso" role="status">{d.nota}</p>}
    </section>
  );
}
