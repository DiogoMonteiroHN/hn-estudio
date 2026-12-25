// Ritmo · Propostas para o objectivo do vídeo: o som (separador Som) e ideias de texto (separador Texto).
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Botao, Cartao } from "../base/componentes";
import type { ElementoMotion, Projecto } from "../corte/projecto";
import { fichaDe } from "../ia/fichas";
import type { NoMontar } from "../montar/contexto";
import { propostaPara, somPorTocar } from "./objectivos";
import "./ritmo.css";

/** Só enquanto ninguém mexeu no som. Com a sala perto da voz (microfone longe), propõe limpar mais. */
export function SomParaOObjectivo({ projecto, alterar }: NoMontar) {
  const som = propostaPara(projecto)?.som ?? null;
  const mostrar = som !== null && projecto.brutos.length > 0 && somPorTocar(projecto);
  const { brutos } = projecto;
  const [ruidosa, setRuidosa] = useState<boolean | null>(null);
  useEffect(() => {
    if (!mostrar) return;
    let vivo = true;
    setRuidosa(null);
    invoke<boolean>("som_sala_ruidosa", { brutos })
      .then((r) => vivo && setRuidosa(r))
      .catch(() => vivo && setRuidosa(false));
    return () => {
      vivo = false;
    };
  }, [mostrar, brutos]);
  if (!mostrar || !som) return null;
  const limpar = ruidosa ? "muito" : som.limpar;
  return (
    <Cartao titulo="Som para este vídeo">
      <p className="mut">
        {ruidosa === null
          ? "A medir o ruído da sala…"
          : `«${fichaDe(projecto.objectivo.codigo).nome}»: ${ruidosa ? "há ruído perto da voz. " : ""}Limpar «${limpar === "muito" ? "Muito" : "Pouco"}»${som.realcar ? " e realçar a voz" : ""}.`}
      </p>
      {ruidosa && <p className="mut pequeno">O eco da sala não se tira aqui: só com o microfone perto de quem fala.</p>}
      <div className="corte-linha">
        <Botao disabled={ruidosa === null} onClick={() => alterar((p) => ({ ...p, som: { ...p.som, limpar, realcar: som.realcar } }))}>Usar</Botao>
      </div>
    </Cartao>
  );
}

/** Carregar numa ideia escreve-a; muda-se logo por baixo, no cartão do título ou do fecho. */
export function IdeiasDeTexto({ projecto, alterar, edicao }: NoMontar) {
  const proposta = propostaPara(projecto);
  if (!proposta || (proposta.titulos.length === 0 && !proposta.fecho)) return null;
  const { abertura, fecho } = projecto.motion;
  const por = (qual: "abertura" | "fecho", m: Partial<ElementoMotion>) => {
    const f = (p: Projecto) => ({ ...p, motion: { ...p.motion, [qual]: { ...p.motion[qual], ...m, ligado: true, desenho: null } } });
    // O vídeo passa a acabar mais tarde: por aqui, a música acerta-se (como em Motion.tsx).
    if (qual === "fecho") void edicao.editar("Cartão do fim", f).catch(() => undefined);
    else alterar(f);
  };
  const titulos = abertura.texto.trim() ? [] : proposta.titulos;
  const chamada = fecho.texto_2.trim() ? "" : proposta.fecho;
  if (titulos.length === 0 && !chamada) return null;
  return (
    <Cartao titulo="Ideias de texto">
      <p className="mut pequeno">Para «{fichaDe(projecto.objectivo.codigo).nome}». Carrega para usar e muda à tua maneira.</p>
      {titulos.length > 0 && (
        <div className="corte-linha" role="group" aria-label="Ideias para o título">
          {titulos.map((t) => <Botao key={t} onClick={() => por("abertura", { texto: t })}>{t.replaceAll("*", "")}</Botao>)}
        </div>
      )}
      {chamada && (
        <div className="corte-linha">
          <span className="mut">No fecho:</span>
          <Botao onClick={() => por("fecho", { texto_2: chamada })}>{chamada}</Botao>
        </div>
      )}
    </Cartao>
  );
}
