// As notas presas à imagem: um alfinete em cada sítio, e a que está aberta escreve-se ali mesmo. Não saem ao exportar.
import { useEffect, useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import { BotaoIc } from "./campos";
import type { Documento } from "./tipos";
import { fazer } from "./trabalho";

export function Notas({ doc, zoom, aberta, abrir }: { doc: Documento; zoom: number; aberta: number | null; abrir: (i: number | null) => void }) {
  return (
    <>
      {doc.notas.map((n, i) => (
        <div key={i} className="foto-nota" style={{ left: n.position[0] * zoom, top: n.position[1] * zoom }} onPointerDown={(e) => e.stopPropagation()}>
          <BotaoIc n="nota" nome={n.text || `${i + 1}`} aria-expanded={aberta === i} onClick={() => abrir(aberta === i ? null : i)} />
          {aberta === i && <Escrever key={i} texto={n.text} i={i} fechar={() => abrir(null)} />}
        </div>
      ))}
    </>
  );
}
function Escrever({ texto, i, fechar }: { texto: string; i: number; fechar: () => void }) {
  const { t } = useLingua();
  const [v, setV] = useState(texto);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => area.current?.focus(), []);
  const gravada = useRef(texto);
  const gravar = () => {
    if (v === gravada.current) return;
    gravada.current = v;
    void fazer({ id: "notes.set", params: { index: i, text: v } });
  };
  return (
    <div className="foto-nota-folha">
      <textarea ref={area} className="campo" rows={3} value={v} aria-label={t("f.fer.nota")} onChange={(e) => setV(e.target.value)} onBlur={gravar} onKeyDown={(e) => { if (e.key === "Escape") { gravar(); fechar(); } }} />
      <div className="foto-linha">
        <BotaoIc n="lixo" nome={t("f.apagar")} onMouseDown={(e) => e.preventDefault()} onClick={() => { fechar(); void fazer({ id: "notes.delete", params: { index: i } }); }} />
        <BotaoIc n="fechar" nome={t("f.fechar")} onClick={fechar} />
      </div>
    </div>
  );
}
