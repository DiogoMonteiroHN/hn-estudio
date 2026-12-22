// As câmaras da mesma aula, lado a lado por baixo do visor: troca-se com um clique ou com as teclas 1, 2, 3, também a tocar.
// Aqui só há imagens paradas que se vão renovando: três vídeos a tocar ao mesmo tempo roubavam o computador ao visor.
import { useEffect, useMemo, useRef, useState } from "react";
import { clipEm, clipsDeVideo } from "../corte/edicao";
import type { Edicao } from "../corte/edicaoDoProjecto";
import type { Projecto } from "../corte/projecto";
import { cursorDoVisor, useCopiasProntas, useCursorDoVisor } from "../corte/visorEventos";
import { camarasTrocar } from "./api";
import { vista, vistas } from "./camaras";
import { noSom, temCamaras, trechoDoToque, trocasDoToque } from "./toque";
import "./camaras.css";

/** A tocar, uma imagem nova de tantos em tantos segundos do vídeo. */
const RENOVA_S = 0.7;

export function EscolherCamara({ projecto, edicao }: { projecto: Projecto; edicao: Edicao }) {
  // Antes do primeiro corte ainda não há planos a que dar câmara.
  return temCamaras(projecto) && clipsDeVideo(projecto).length > 0 ? <Camaras projecto={projecto} edicao={edicao} /> : null;
}

function Camaras({ projecto, edicao }: { projecto: Projecto; edicao: Edicao }) {
  const cursor = useCursorDoVisor();
  const copias = useCopiasProntas();
  const [pedida, setPedida] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const clips = useMemo(() => clipsDeVideo(projecto), [projecto]);

  const c = cursor?.projecto_id === projecto.id ? cursor : null;
  const t = c?.t_ms ?? 0;
  const clip = clipEm(clips, t) ?? clips[clips.length - 1];
  const aTocar = c?.a_tocar ?? false;
  const aqui = clip ? Math.min(clip.saida_ms - 1, noSom(clip, t)) : 0;
  const agora = clip ? vistas(projecto, { ...clip, entrada_ms: aqui, saida_ms: aqui + 1 }) : [];
  const daTroca = clip ? vistas(projecto, trechoDoToque(clip, t, aTocar)) : [];
  const escolhida = pedida ?? (clip ? vista(projecto, clip)?.camara : undefined);
  const pode = (camara: string) => Boolean(c?.na_linha && daTroca.find((v) => v.camara === camara)?.imagem);

  const trocar = (camara: string) => {
    // O cursor lê-se no instante do toque: a troca faz-se depois, com o vídeo já mais à frente.
    const x = cursorDoVisor();
    if (!x || !pode(camara) || camara === escolhida) return;
    setErro(null);
    setPedida(camara);
    edicao
      .transformar("Trocar de câmara", async (p) => {
        const trocas = trocasDoToque(p, x.t_ms, x.a_tocar, camara);
        return trocas.length > 0 ? camarasTrocar(p, trocas) : p;
      })
      .catch((e) => setErro(`Não trocou de câmara: ${String(e)}`))
      .finally(() => setPedida((v) => (v === camara ? null : v)));
  };

  const actual = useRef<(n: number) => boolean>(() => false);
  actual.current = (n) => {
    if (!agora[n]) return false;
    trocar(agora[n].camara);
    return true;
  };
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target instanceof HTMLElement ? e.target : null;
      if (e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey || alvo?.closest("input, select, textarea, [contenteditable]")) return;
      if (/^[1-9]$/.test(e.key) && actual.current(Number(e.key) - 1)) e.preventDefault();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, []);

  const { largura, altura } = projecto.destino;
  return (
    <section className="camaras" aria-label="Câmaras">
      {agora.length < 2 ? (
        <p className="mut">Este plano só tem uma câmara.</p>
      ) : (
        <>
          <div className="camaras-fila" style={{ "--formato": largura / Math.max(1, altura) } as React.CSSProperties}>
            {agora.map((v, n) => {
              const url = v.imagem ? copias[v.imagem.bruto_id] : undefined;
              const serve = pode(v.camara);
              return (
                <button
                  key={v.camara}
                  type="button"
                  className="camara"
                  aria-pressed={v.camara === escolhida}
                  aria-label={`Câmara ${n + 1}: ${v.nome}`}
                  disabled={!serve}
                  title={serve ? `Tecla ${n + 1}` : c?.na_linha ? "Não estava a gravar neste plano todo" : "Volta à linha do tempo para trocar"}
                  onClick={(e) => {
                    // Com o rato, o botão não fica com o teclado: o espaço continua a tocar e a parar o vídeo.
                    if (e.detail > 0) e.currentTarget.blur();
                    trocar(v.camara);
                  }}
                >
                  <span className="camara-imagem">
                    {url && v.imagem ? <Parada key={url} url={url} ms={v.imagem.entrada_ms} aTocar={aTocar} /> : <span>{v.imagem ? "A preparar…" : "Não gravava aqui"}</span>}
                  </span>
                  <span className="camara-nome"><span className="camara-numero" data-camara={n + 1}>{n + 1}</span>{v.nome}</span>
                </button>
              );
            })}
          </div>
          <p className="mut">{aTocar ? "A tocar, a troca vale daqui para a frente." : "Parado, a troca vale para o plano todo."} Também com as teclas {agora.map((_, n) => n + 1).join(", ")}.</p>
        </>
      )}
      {erro && <p className="corte-erro" role="alert">{erro}</p>}
    </section>
  );
}

/** Uma imagem deste instante. Nunca há mais do que um pedido por câmara: o seguinte só parte quando este chega. */
function Parada({ url, ms, aTocar }: { url: string; ms: number; aTocar: boolean }) {
  const v = useRef<HTMLVideoElement>(null);
  const quer = useRef({ ms, aTocar });
  quer.current = { ms, aTocar };
  const assentar = () => {
    const x = v.current;
    if (!x || x.readyState < 1 || x.seeking) return;
    const alvo = Math.min(quer.current.ms / 1000, Math.max(0, x.duration - 0.05));
    if (Math.abs(x.currentTime - alvo) > (quer.current.aTocar ? RENOVA_S : 0.02)) x.currentTime = alvo;
  };
  useEffect(assentar, [ms, aTocar]);
  useEffect(() => {
    const x = v.current;
    // Larga o ficheiro: «Limpar as cópias» tem de o poder apagar.
    return () => {
      x?.removeAttribute("src");
      x?.load();
    };
  }, []);
  return <video ref={v} src={url} muted playsInline preload="auto" onLoadedMetadata={assentar} onSeeked={assentar} aria-hidden="true" />;
}
