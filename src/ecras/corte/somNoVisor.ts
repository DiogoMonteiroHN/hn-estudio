// F2 · O som limpo e realçado no visor (F4). O Rust (`som_no_visor`) faz, para cada bruto, uma cópia de ver com o som
// tratado: o mesmo que a exportação usa. Uma de cada vez, e só depois de a cópia normal estar pronta; até lá ouve-se o
// som de origem, e o visor di-lo.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type { Bruto, Projecto, Som } from "./projecto";
import { neutra } from "../ritmo/som"; // ritmo

/** Há alguma coisa a fazer ao som dos brutos? */
export const trataOSom = (s: Som) => s.limpar !== "nao" || s.realcar || !neutra(s.voz);

type Feito = { url: string | null } | { erro: string };

export function useSomNoVisor(o: { projecto: Projecto; usados: string[]; urlDaCopia: (brutoId: string) => string | null }) {
  const { projecto, usados, urlDaCopia } = o;
  const { limpar, realcar } = projecto.som;
  const pista = JSON.stringify(projecto.som.voz);
  const ligado = trataOSom(projecto.som);
  const [feitos, setFeitos] = useState<Record<string, Feito>>({});
  const [ocupado, setOcupado] = useState(false);
  /** Entre «Limpar» a cache e as cópias voltarem a fazer-se não se pede nada. */
  const [suspenso, setSuspenso] = useState(false);
  const vivo = useRef(true);
  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
    };
  }, []);

  // O endereço da cópia muda quando o original muda: serve de chave.
  const chaveDe = useCallback(
    (id: string) => {
      const u = urlDaCopia(id);
      return u && `${u}|${limpar}|${realcar}|${pista}`;
    },
    [urlDaCopia, limpar, realcar, pista],
  );
  const comSom = useMemo(
    () => projecto.brutos.filter((b) => usados.includes(b.id) && b.media.audio),
    [projecto.brutos, usados],
  );

  useEffect(() => {
    if (suspenso && comSom.every((b) => !urlDaCopia(b.id))) setSuspenso(false);
  }, [suspenso, comSom, urlDaCopia]);

  useEffect(() => {
    if (!ligado || ocupado || suspenso) return;
    const porFazer = (b: Bruto) => {
      const k = chaveDe(b.id);
      return k !== null && !feitos[k];
    };
    const b = comSom.find(porFazer);
    const k = b && chaveDe(b.id);
    if (!b || !k) return;
    setOcupado(true);
    invoke<string | null>("som_no_visor", { bruto: b, som: projecto.som })
      .then((c): Feito => ({ url: c && convertFileSrc(c) }))
      .catch((e): Feito => ({ erro: String(e) }))
      .then((f) => {
        if (!vivo.current) return;
        setFeitos((m) => ({ ...m, [k]: f }));
        setOcupado(false);
      });
  }, [ligado, ocupado, suspenso, comSom, chaveDe, feitos, projecto.som]);

  const feitoDe = (id: string) => {
    const k = ligado ? chaveDe(id) : null;
    return k ? feitos[k] : undefined;
  };

  /** Endereço da cópia com o som tratado, ou `null` enquanto não houver. */
  const urlDe = useCallback(
    (id: string) => {
      const k = ligado ? chaveDe(id) : null;
      const f = k ? feitos[k] : undefined;
      return f && "url" in f ? f.url : null;
    },
    [ligado, chaveDe, feitos],
  );

  const largar = useCallback(() => {
    setFeitos({});
    setSuspenso(true);
  }, []);

  const erro = comSom.map((b) => feitoDe(b.id)).find((f) => f && "erro" in f) as { erro: string } | undefined;
  const pronto = comSom.every((b) => feitoDe(b.id));
  const nota = !ligado || comSom.length === 0
    ? null
    : erro
      ? `O som tratado não se ouve no visor: ${erro.erro}.`
      : pronto
        ? "Som tratado aproximado: o volume final é o da exportação."
        : "A tratar o som… até lá ouves o de origem.";
  return { ligado: ligado && comSom.length > 0, urlDe, nota, largar };
}
