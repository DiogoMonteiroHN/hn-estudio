// Separador Plano: o plano debaixo do cursor, o que se ouve nele, e encurtar, esticar ou tirar sem ir à linha do tempo.
// O «Vê» e o «Por isso» da maquete são da IA (frente olhos), que os regista a seguir a este.
import { useState } from "react";
import { Botao, Cartao } from "../base/componentes";
import { aparar, apagar, clipsDeVideo, comClips, duracaoDoClip } from "../corte/edicao";
import { iaPorCimaTirar } from "../ia/api";
import { comPostos } from "../ia/passagens";
import { falaDoPlano } from "../corte/nomeDoPlano";
import { medirOsQueCresceram } from "../imagem/estabilizarPlanos";
import type { Clip } from "../corte/projecto";
import type { NoMontar } from "./contexto";

const segundos = (ms: number) => `${(ms / 1000).toFixed(1).replace(".", ",")} s`;

export function EstePlano({ projecto, edicao, clip }: NoMontar) {
  const [erro, setErro] = useState<string | null>(null);
  const [aFazer, setAFazer] = useState(false);
  if (!clip) return null; // ainda sem cortes: basta o cartão dos brutos
  const clips = clipsDeVideo(projecto);
  const bruto = projecto.brutos.find((b) => b.id === clip.bruto_id);
  const fala = falaDoPlano(projecto, clip);
  const deCima = clip.por_cima ? projecto.brutos.find((b) => b.id === clip.por_cima?.bruto_id) : undefined;
  const mudar = (nome: string, f: (v: Clip[]) => Clip[]) => {
    setErro(null);
    edicao.editar(nome, (p) => comClips(p, f(clipsDeVideo(p)), true)).catch((e) => setErro(`Não ficou feito: ${String(e)}`));
  };
  /** Mexe no fim do plano; `aparar` não deixa passar do fim do bruto nem ficar curto demais. */
  const fim = (ms: number) =>
    mudar(ms > 0 ? "Esticar o plano" : "Encurtar o plano", (v) => {
      const c = v.find((x) => x.id === clip.id);
      return c && bruto ? aparar(v, c.id, { saida_ms: c.saida_ms + ms * c.velocidade }, bruto.media.duracao_ms) : v;
    });
  const destapar = () => {
    setErro(null);
    setAFazer(true);
    edicao
      .transformar("Tirar o plano por cima", async (p) => medirOsQueCresceram(p, comPostos(p, await iaPorCimaTirar(p, clip.id))))
      .catch((e) => setErro(`Não ficou feito: ${String(e)}`))
      .finally(() => setAFazer(false));
  };
  return (
    <Cartao titulo={`Plano ${clips.findIndex((c) => c.id === clip.id) + 1} de ${clips.length}`} contagem={segundos(duracaoDoClip(clip))}>
      <dl className="montar-ficha">
        {clip.por_cima && <><dt>Vê-se</dt><dd>{deCima?.nome ?? "?"}</dd></>}
        <dt>{clip.por_cima ? "Som" : "De"}</dt>
        <dd>{bruto?.nome ?? "?"}</dd>
        <dt>Ouve</dt>
        <dd>{fala ? `«${fala}»` : "Sem fala"}</dd>
      </dl>
      {/* Encurtar ou tirar mexia na fala que está por baixo: aqui só se destapa. */}
      {clip.por_cima ? (
        <div className="corte-linha"><Botao onClick={destapar} disabled={aFazer} title="Volta a ver-se quem fala; o som não muda">{aFazer ? "A tirar…" : "Tirar o plano por cima"}</Botao></div>
      ) : <div className="corte-linha">
        <Botao onClick={() => fim(-1000)} title="Tira um segundo ao fim deste plano">−1 s</Botao>
        <Botao onClick={() => fim(1000)} disabled={!bruto || clip.saida_ms >= bruto.media.duracao_ms} title="Junta um segundo ao fim deste plano">+1 s</Botao>
        <Botao onClick={() => mudar("Tirar o plano", (v) => apagar(v, clip.id))} disabled={clips.length < 2} title="Sai da linha do tempo; o bruto não se apaga">Tirar plano</Botao>
      </div>}
      {erro && <p className="corte-erro" role="alert">{erro}</p>}
    </Cartao>
  );
}
