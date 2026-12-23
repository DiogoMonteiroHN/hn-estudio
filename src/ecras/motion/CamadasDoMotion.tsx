// F4 · Os PNG do Motion por cima do vídeo do visor: os mesmos ficheiros que a exportação sobrepõe.
import { useEffect, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { apagado, aparencia, type Camada } from "./tempos";

export function CamadasDoMotion({ camadas, t }: { camadas: Camada[]; t: number }) {
  return camadas.map((c) => <Imagem key={`${c.imagem} ${c.inicio_ms}`} camada={c} t={t} />);
}

function Imagem({ camada, t }: { camada: Camada; t: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    invoke("entregar_ver", { caminho: camada.imagem })
      .then(() => vivo && setUrl(convertFileSrc(camada.imagem)))
      .catch(() => undefined); // apagada: o Entregar diz que falta
    return () => {
      vivo = false;
    };
  }, [camada.imagem]);
  if (!url) return null;
  const a = aparencia(camada, t);
  // Fica montada (invisível) fora do seu tempo, para a imagem já estar carregada quando for precisa.
  return (
    <>
      <img
        className="visor-motion"
        src={url}
        alt=""
        data-visivel={Boolean(a)}
        style={{ opacity: a?.opacidade ?? 0, transform: `translateY(${a?.subida ?? 0}%)` }}
      />
      {camada.escuro && <div className="visor-motion" style={{ background: "#000", opacity: apagado(camada, t) }} />}
    </>
  );
}
