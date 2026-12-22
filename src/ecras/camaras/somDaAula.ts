// Várias câmaras no visor: a imagem troca de ficheiro e o som é sempre o do microfone. Toca-se à parte da imagem, em dois
// <audio>: um toca e o outro já está parado no sítio onde o som salta a seguir, para o corte não se ouvir como uma falha.
import { useEffect, useMemo, useRef } from "react";
import { seguirOVisor } from "../corte/musicaNoVisor";
import type { Pedaco } from "../corte/visorTempo";
import { corridas, corridaEm } from "./corridas";

export function useSomDaAula(o: {
  /** Os pedaços do SOM, já partidos pelas partes da cópia que há. `null` = o som vem com a imagem, como sempre. */
  pedacos: Pedaco[] | null;
  urlDe: (brutoId: string) => string | null;
  t: number;
  aTocar: boolean;
  volume: (t: number) => number;
}) {
  const { pedacos, urlDe, t, aTocar, volume } = o;
  const a = useRef<HTMLAudioElement>(null);
  const b = useRef<HTMLAudioElement>(null);
  const lista = useMemo(() => (pedacos ? corridas(pedacos) : []), [pedacos]);

  useEffect(() => {
    const dois = [a.current, b.current];
    const por = (el: HTMLAudioElement, brutoId: string) => {
      const url = urlDe(brutoId);
      if (el.dataset.url === (url ?? "")) return Boolean(url);
      el.dataset.url = url ?? "";
      if (url) el.src = url;
      else el.removeAttribute("src");
      return Boolean(url);
    };
    const i = corridaEm(lista, t);
    const [este, outro] = [dois[i % 2], dois[(i + 1) % 2]];
    outro?.pause();
    if (i < 0 || !este || !por(este, lista[i].bruto_id)) {
      este?.pause();
      return;
    }
    const seguinte = lista[i + 1];
    if (seguinte && outro && por(outro, seguinte.bruto_id) && outro.readyState >= 1 && !outro.seeking && Math.abs(outro.currentTime - seguinte.entrada_ms / 1000) > 0.01) {
      outro.currentTime = seguinte.entrada_ms / 1000;
    }
    if (!aTocar) {
      este.pause();
      return;
    }
    const c = lista[i];
    este.volume = Math.min(1, Math.max(0, volume(t)));
    const parar = seguirOVisor(este, (c.entrada_ms + (t - c.inicio_ms) * c.velocidade) / 1000);
    este.playbackRate *= c.velocidade;
    return parar;
  }, [lista, urlDe, t, aTocar, volume]);

  return [a, b].map((ref) => ({ ref, preload: "auto" as const, className: "visor-som-da-aula" }));
}
