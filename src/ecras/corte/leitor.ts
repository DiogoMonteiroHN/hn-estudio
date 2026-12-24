// F4 · Leitor do visor: toca os pedaços por ordem, saltando os cortes e passando de bruto para bruto.
// Há dois <video>: um toca e o outro já está parado na entrada do pedaço seguinte, para a passagem não se notar.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Mestre } from "../camaras/somDaAula"; // várias câmaras
import { andamentoAoTocar, duracaoDoPedaco, duracaoTotal, fimNoBruto, imagemEm, inicios, instanteAgora, noPedacoEm, ondeEsta, type Pedaco } from "./visorTempo";

interface Estado {
  url: string | null;
  /** Instante pedido ainda por aplicar (s); só o último conta, para arrastar não fazer fila. */
  alvo: number | null;
}

/** Avança-se um nada antes da saída: o relógio do vídeo salta de imagem em imagem e podia passar do corte. */
const MARGEM_MS = 8;

/** Ao fim deste tempo a tocar sem o vídeo andar, o visor diz que está à espera. */
const ESPERA_MS = 1000;

/** Com o som a mandar: acima disto a imagem salta para o sítio; abaixo, acerta-se andando um nada mais depressa ou devagar. */
const LONGE_MS = 150;
/** O que um salto costuma demorar: aponta-se um pouco à frente, para chegar a horas. */
const AVANCO_MS = 60;

export function useLeitor(pedacos: Pedaco[], urlDe: (brutoId: string) => string | null, fechoMs = 0, volume?: (t: number) => number, mestre: Mestre | null = null, fps = 30) {
  const mestreRef = useRef(mestre);
  mestreRef.current = mestre;
  /** Trocou-se de câmara a tocar: a nova prepara-se no vídeo que não se vê, e só depois aparece. */
  const troca = useRef<{ k: 0 | 1; desde: number } | null>(null);
  const acertouEm = useRef(0);
  const a = useRef<HTMLVideoElement | null>(null);
  const b = useRef<HTMLVideoElement | null>(null);
  const videos = useMemo(() => [a, b] as const, []);
  const estados = useRef<[Estado, Estado]>([
    { url: null, alvo: null },
    { url: null, alvo: null },
  ]);
  const activoRef = useRef<0 | 1>(0);
  const indiceRef = useRef(0);
  const tRef = useRef(0);
  const lidoEm = useRef(0);
  const tocarRef = useRef(false);
  const [activo, setActivo] = useState<0 | 1>(0);
  const [t, setT] = useState(0);
  const [aTocar, setATocar] = useState(false);
  const [aEsperar, setAEsperar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const chave = useMemo(
    () => pedacos.map((p) => `${p.bruto_id}:${p.entrada_ms}:${p.saida_ms}:${p.velocidade}:${p.tempo ? JSON.stringify(p.tempo) : ""}`).join("|"),
    [pedacos],
  );
  const ini = useMemo(() => inicios(pedacos), [pedacos]);
  /** Onde acabam os pedaços; o fecho do Motion vem a seguir, com a última imagem parada. */
  const fimDosPedacos = useMemo(() => duracaoTotal(pedacos), [pedacos]);
  const total = fimDosPedacos > 0 ? fimDosPedacos + fechoMs : 0;
  const dados = useRef({ pedacos, ini, fimDosPedacos, total, urlDe, fps });
  dados.current = { pedacos, ini, fimDosPedacos, total, urlDe, fps };
  /** No fecho não há vídeo a andar: conta-se pelo relógio, a partir daqui. */
  const noFecho = useRef<{ desde: number; t: number } | null>(null);

  // Sem brutos o visor desaparece e os <video> com ele; quando volta são outros, sem ficheiro nenhum lá dentro.
  // O que se sabia dos antigos esquece-se aqui, senão o leitor julgava que o ficheiro já lá estava.
  const ligar = useMemo(
    () =>
      ([0, 1] as const).map((k) => (v: HTMLVideoElement | null) => {
        videos[k].current = v;
        if (!v) estados.current[k] = { url: null, alvo: null };
      }),
    [videos],
  );

  const porTempo = (ms: number) => {
    tRef.current = ms;
    lidoEm.current = performance.now();
    setT(ms);
  };
  /** O instante a tocar neste momento, e não o do último desenho: é por ele que a música e os outros sons se acertam. */
  const agora = useCallback(() => (tocarRef.current ? instanteAgora(tRef.current, lidoEm.current, performance.now()) : tRef.current), []);
  const porATocar = (v: boolean) => {
    tocarRef.current = v;
    setATocar(v);
  };

  /** Aplica o instante pedido quando o vídeo estiver em condições (chamado também por metadata e seeked). */
  const assentar = useCallback(
    (k: 0 | 1) => {
      const v = videos[k].current;
      const e = estados.current[k];
      if (!v || e.alvo === null || v.readyState < 1 || v.seeking) return;
      const alvo = e.alvo;
      e.alvo = null;
      if (Math.abs(v.currentTime - alvo) > 0.0005) v.currentTime = alvo;
    },
    [videos],
  );

  const por = useCallback(
    (k: 0 | 1, url: string, ms: number) => {
      const v = videos[k].current;
      if (!v) return;
      const e = estados.current[k];
      e.alvo = ms / 1000;
      if (e.url !== url) {
        e.url = url;
        v.src = url;
        v.load();
        return;
      }
      assentar(k);
    },
    [assentar, videos],
  );

  const tocarVideo = useCallback(
    (k: 0 | 1) => {
      const v = videos[k].current;
      const p = dados.current.pedacos[indiceRef.current];
      if (!v || !p) return;
      v.playbackRate = andamentoAoTocar(p, tRef.current - dados.current.ini[indiceRef.current]);
      v.play().catch((x: unknown) => {
        // Interromper um play com outro pedido não é um erro.
        if (x instanceof DOMException && x.name === "AbortError") return;
        porATocar(false);
        setErro(`o vídeo não toca: ${x instanceof Error ? x.message : String(x)}`);
      });
    },
    [videos],
  );

  const activar = useCallback(
    (k: 0 | 1) => {
      videos[k === 0 ? 1 : 0].current?.pause();
      activoRef.current = k;
      setActivo(k);
    },
    [videos],
  );

  const prepararSeguinte = useCallback(() => {
    const { pedacos: ps, urlDe: url } = dados.current;
    const p = ps[indiceRef.current + 1];
    const u = p ? url(p.bruto_id) : null;
    if (p && u) por(activoRef.current === 0 ? 1 : 0, u, p.entrada_ms);
  }, [por]);

  const irPara = useCallback(
    (ms: number) => {
      troca.current = null;
      const { pedacos: ps, fimDosPedacos: fimPs, total: fim, urlDe: url } = dados.current;
      const alvo = Math.min(fim, Math.max(0, ms));
      noFecho.current = fim > fimPs && alvo >= fimPs ? { desde: performance.now(), t: alvo } : null;
      porTempo(alvo);
      // Parado, vê-se a imagem que vai para o vídeo; a tocar, manda o relógio.
      const onde = tocarRef.current ? ondeEsta(ps, alvo) : imagemEm(ps, alvo, dados.current.fps);
      if (!onde) return;
      indiceRef.current = onde.indice;
      if (tocarRef.current) mestreRef.current?.saltar(alvo);
      const u = url(ps[onde.indice].bruto_id);
      if (!u) {
        // A cópia ainda não está feita: fica à espera e recomeça sozinho quando chegar.
        videos.forEach((v) => v.current?.pause());
        return;
      }
      const outro = activoRef.current === 0 ? 1 : 0;
      const k =
        estados.current[activoRef.current].url !== u && estados.current[outro].url === u ? outro : activoRef.current;
      activar(k);
      por(k, u, onde.no_bruto_ms);
      prepararSeguinte();
      if (noFecho.current) videos[k].current?.pause();
      else if (tocarRef.current) tocarVideo(k);
    },
    [activar, por, prepararSeguinte, tocarVideo, videos],
  );

  const parar = useCallback(() => {
    porATocar(false);
    videos.forEach((v) => v.current?.pause());
  }, [videos]);

  const tocar = useCallback(() => {
    if (dados.current.pedacos.length === 0) return;
    setErro(null);
    porATocar(true);
    irPara(tRef.current >= dados.current.total - 50 ? 0 : tRef.current);
  }, [irPara]);

  /** Muda de conteúdo (linha do tempo ↔ trecho): a posição e o tocar valem para os pedaços que vêm a seguir. */
  const preparar = useCallback((ms: number, comecar: boolean) => {
    setErro(null);
    porTempo(ms);
    porATocar(comecar);
  }, []);

  /** Larga os ficheiros (antes de limpar a cache). */
  const largar = useCallback(() => {
    parar();
    videos.forEach((r, k) => {
      estados.current[k] = { url: null, alvo: null };
      r.current?.removeAttribute("src");
      r.current?.load();
    });
  }, [parar, videos]);

  // Debaixo de uma voz solta, o som da câmara baixa como na exportação.
  const volumeAgora = volume ? volume(t) : 1;
  useEffect(() => videos.forEach((v) => v.current && (v.current.volume = volumeAgora)), [volumeAgora, videos]);

  // Sem nada para tocar, pára: senão recomeçava sozinho quando entrasse outro bruto.
  useEffect(() => {
    if (pedacos.length === 0) parar();
  }, [pedacos.length, parar]);

  // Outros pedaços, ou a cópia que faltava ficou pronta: volta a pôr a imagem certa.
  const indiceAgora = (aTocar ? ondeEsta(pedacos, t) : imagemEm(pedacos, t, fps))?.indice ?? 0;
  const urlAgora = pedacos.length > 0 ? urlDe(pedacos[indiceAgora].bruto_id) : null;
  const chaveVista = useRef<string | null>(null);
  useEffect(() => {
    // Ao tocar, a passagem de bruto para bruto já deixou o vídeo certo no sítio: não se mexe.
    if (chaveVista.current === chave && estados.current[activoRef.current].url === urlAgora) return;
    chaveVista.current = chave;
    // Partiram-se os pedaços noutro sítio (chegou mais um bocado da cópia) e o que se vê é o mesmo: não se salta.
    const { pedacos: ps } = dados.current;
    const onde = ondeEsta(ps, tRef.current);
    const v = videos[activoRef.current].current;
    const e = estados.current[activoRef.current];
    if (onde && v && !noFecho.current && e.alvo === null && !v.seeking && e.url === urlAgora && Math.abs(v.currentTime * 1000 - onde.no_bruto_ms) < 60) {
      indiceRef.current = onde.indice;
      v.playbackRate = andamentoAoTocar(ps[onde.indice], tRef.current - dados.current.ini[onde.indice]);
      prepararSeguinte();
      return;
    }
    if (onde && urlAgora && tocarRef.current && e.url && e.url !== urlAgora && mestreRef.current && mestreRef.current.relogio() !== null) {
      indiceRef.current = onde.indice;
      const outro = activoRef.current === 0 ? 1 : 0;
      troca.current = { k: outro, desde: performance.now() };
      por(outro, urlAgora, onde.no_bruto_ms + AVANCO_MS);
      return;
    }
    irPara(tRef.current);
  }, [chave, urlAgora, irPara, por, prepararSeguinte, videos]);

  const urls = pedacos.map((p) => urlDe(p.bruto_id) ?? "").join("|");
  useEffect(() => {
    if (!troca.current) prepararSeguinte();
  }, [urls, prepararSeguinte]);

  // Enquanto toca: acompanha o vídeo e passa ao pedaço seguinte na saída.
  useEffect(() => {
    if (!aTocar) return;
    let pedido = 0;
    let ultimoT = tRef.current;
    let andouEm = performance.now();
    /** Várias câmaras: as horas são as do som, e a imagem vai atrás. */
    const seguirOSom = (horas: number) => {
      const { pedacos: ps, fimDosPedacos: fimPs, total: fim, urlDe: url } = dados.current;
      const k = activoRef.current;
      const v = videos[k].current;
      if (horas >= fimPs - MARGEM_MS) {
        v?.pause();
        if (fim > fimPs) noFecho.current = { desde: performance.now(), t: fimPs };
        else parar();
        porTempo(fimPs);
        return;
      }
      const t = Math.max(0, horas);
      porTempo(t);
      const onde = ondeEsta(ps, t);
      if (!onde) return;
      const u = url(ps[onde.indice].bruto_id);
      if (!u) {
        v?.pause(); // à espera da cópia: quando chegar, o efeito de cima recomeça
        return;
      }
      const pronto = (q: 0 | 1) => {
        const x = videos[q].current;
        return x && estados.current[q].alvo === null && !x.seeking && x.readyState >= 2 ? x : null;
      };
      const anterior = indiceRef.current;
      indiceRef.current = onde.indice;
      if (onde.indice !== anterior) {
        const [de, para] = [ps[anterior], ps[onde.indice]];
        const seguido = de && de.bruto_id === para.bruto_id && de.velocidade === para.velocidade && Math.abs(de.saida_ms - para.entrada_ms) <= 40;
        if (!seguido || troca.current) {
          const outro = k === 0 ? 1 : 0;
          const x = videos[outro].current;
          const jaLa = x && estados.current[outro].url === u && Math.abs(x.currentTime * 1000 - onde.no_bruto_ms) < LONGE_MS;
          if (!jaLa) por(outro, u, onde.no_bruto_ms + AVANCO_MS);
          troca.current = { k: outro, desde: performance.now() };
        } else prepararSeguinte();
      }
      if (troca.current) {
        const { k: q } = troca.current;
        // Enquanto a outra não está pronta fica a que se via; o som não espera.
        if (!pronto(q)) return;
        troca.current = null;
        activar(q);
        tocarVideo(q);
        prepararSeguinte();
        acertouEm.current = performance.now() - 700;
        return;
      }
      const x = pronto(k);
      if (!x) return;
      if (x.paused) tocarVideo(k);
      const falta = onde.no_bruto_ms - x.currentTime * 1000;
      const ritmo = andamentoAoTocar(ps[onde.indice], t - dados.current.ini[onde.indice]);
      if (Math.abs(falta) > LONGE_MS) {
        // Um salto de cada vez: num computador lento, saltar sem parar nunca mostrava nada.
        if (performance.now() - acertouEm.current < 1000) return;
        acertouEm.current = performance.now();
        por(k, u, onde.no_bruto_ms + AVANCO_MS);
        return;
      }
      const certo = Math.abs(falta) < 15 ? ritmo : ritmo * (1 + Math.max(-0.25, Math.min(0.25, falta / 300)));
      if (Math.abs(x.playbackRate - certo) > 0.01) x.playbackRate = certo;
    };
    const ciclo = () => {
      pedido = requestAnimationFrame(ciclo);
      if (tRef.current !== ultimoT) {
        ultimoT = tRef.current;
        andouEm = performance.now();
      }
      setAEsperar(performance.now() - andouEm > ESPERA_MS);
      const { pedacos: ps, ini: comecos, fimDosPedacos: fimPs, total: fim, urlDe: url } = dados.current;
      if (noFecho.current) {
        const t = noFecho.current.t + performance.now() - noFecho.current.desde;
        if (t >= fim) parar();
        porTempo(Math.min(fim, t));
        return;
      }
      mestreRef.current?.passar();
      const horas = mestreRef.current?.relogio() ?? null;
      if (horas !== null) return seguirOSom(horas);
      const k = activoRef.current;
      const v = videos[k].current;
      const i = indiceRef.current;
      const p = ps[i];
      const e = estados.current[k];
      if (!v || !p || e.alvo !== null || v.seeking || v.readyState < 2 || e.url !== url(p.bruto_id)) return;
      const agora = v.currentTime * 1000;
      if (agora < fimNoBruto(p) - MARGEM_MS && !v.ended) {
        const passou = Math.min(duracaoDoPedaco(p), Math.max(0, noPedacoEm(p, agora)));
        porTempo(comecos[i] + passou);
        if (p.tempo) {
          const certo = andamentoAoTocar(p, passou);
          if (Math.abs(v.playbackRate - certo) > 0.02) v.playbackRate = certo;
        }
        return;
      }
      const seguinte = ps[i + 1];
      if (!seguinte && fim > fimPs) {
        v.pause();
        noFecho.current = { desde: performance.now(), t: fimPs };
        porTempo(fimPs);
        return;
      }
      if (!seguinte) {
        parar();
        porTempo(fim);
        return;
      }
      indiceRef.current = i + 1;
      porTempo(comecos[i + 1]);
      const u = url(seguinte.bruto_id);
      v.pause();
      if (!u) return; // à espera da cópia: o efeito de cima recomeça
      const outro = k === 0 ? 1 : 0;
      por(outro, u, seguinte.entrada_ms);
      activar(outro);
      tocarVideo(outro);
      prepararSeguinte();
    };
    pedido = requestAnimationFrame(ciclo);
    return () => {
      cancelAnimationFrame(pedido);
      setAEsperar(false);
    };
  }, [aTocar, activar, parar, por, prepararSeguinte, tocarVideo, videos]);

  // Ao parar, o vídeo fica entre duas imagens das do ficheiro final: acerta-se para a que lá sai.
  const tocava = useRef(false);
  useEffect(() => {
    if (tocava.current && !aTocar && dados.current.pedacos.length > 0) irPara(tRef.current);
    tocava.current = aTocar;
  }, [aTocar, irPara]);

  // Com a janela escondida o ciclo pára e o vídeo passava dos cortes: pausa-se.
  useEffect(() => {
    const ver = () => document.hidden && parar();
    document.addEventListener("visibilitychange", ver);
    return () => document.removeEventListener("visibilitychange", ver);
  }, [parar]);

  const propsDoVideo = (k: 0 | 1) => ({
    ref: ligar[k],
    preload: "auto" as const,
    playsInline: true,
    // Sem isto o motor da imagem não podia ler os fotogramas (o vídeo vem de outro endereço).
    crossOrigin: "anonymous" as const,
    onLoadedMetadata: () => assentar(k),
    onSeeked: () => assentar(k),
    onError: () => {
      if (!estados.current[k].url) return;
      setErro("a cópia deste bruto não abre no visor");
      parar();
    },
  });

  return { t, total, activo, aTocar, aEsperar, erro, indice: indiceAgora, inicios: ini, propsDoVideo, irPara, tocar, parar, preparar, largar, agora };
}
