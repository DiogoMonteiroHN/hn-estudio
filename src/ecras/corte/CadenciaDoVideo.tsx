// Montar · Plano · Profissional: as imagens por segundo do vídeo final. Em Simples escolhe-se sozinho (cadencia.ts).
import { useState } from "react";
import { predefinicao } from "../base/destinos";
import { Escolher, Seccao } from "../imagem/pecas";
import type { NoMontar } from "../montar/contexto";
import { CADENCIAS, escolherCadencia, fraseDaCadencia } from "./cadencia";

export function CadenciaDoVideo({ projecto, edicao }: NoMontar) {
  const [nota, setNota] = useState<string | null>(null);
  const da25 = predefinicao(projecto.destino.codigo)?.aceita25;
  const itens = CADENCIAS.filter((c) => c !== 25 || da25).map((c) => ({ id: String(c), nome: `${c} por segundo` }));
  return (
    <Seccao nome="Imagens por segundo do vídeo">
      <Escolher rotulo="Imagens por segundo do vídeo" itens={itens} valor={String(projecto.destino.fps)}
        escolher={(id) => {
          setNota(null);
          edicao.editar(`Vídeo a ${id} imagens por segundo`, (p) => escolherCadencia(p, id === "25" ? 25 : 30)).catch((e) => setNota(`Não ficou feito: ${String(e)}`));
        }} />
      <p className="mut pequeno">{fraseDaCadencia(projecto)}</p>
      {nota && <p className="corte-aviso" role="status">{nota}</p>}
    </Seccao>
  );
}
