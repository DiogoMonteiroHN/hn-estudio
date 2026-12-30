// Os modelos: os deste computador, os que a equipa partilhou no Hub e os que vêm com o programa.
import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useState } from "react";
import type { Chave } from "../../lingua/textos";
import { paraErro, type ErroDoMotor } from "../../motores/erro";
import { MEDIDAS } from "../foto/medidas";
import { DE_FABRICA } from "./deFabrica";
import type { Ferramenta, Ficha, FicheiroDeModelo, Modelo, ModeloDaEquipa } from "./tipos";

const chamar = <T>(comando: string, args?: Record<string, unknown>) => invoke<T>(comando, args).catch((e) => { throw paraErro(e); });

export const api = {
  lista: () => chamar<FicheiroDeModelo[]>("modelos_lista"),
  guardar: (ferramenta: Ferramenta, trabalho: string, ficha: Ficha) => chamar<FicheiroDeModelo>("modelos_guardar", { ferramenta, trabalho, nome: ficha.nome, dados: ficha }),
  novaVersao: (ferramenta: Ferramenta, trabalho: string, modelo: string, ficha: Ficha) => chamar<FicheiroDeModelo>("modelos_nova_versao", { ferramenta, trabalho, modelo, dados: ficha }),
  duplicar: (modelo: string, ficha: Ficha) => chamar<FicheiroDeModelo>("modelos_duplicar", { modelo, nome: ficha.nome, dados: ficha }),
  mudarNome: (modelo: string, nome: string) => chamar<FicheiroDeModelo>("modelos_mudar_nome", { modelo, nome }),
  apagar: (modelo: string) => chamar<void>("modelos_apagar", { modelo }),
  daEquipa: () => chamar<ModeloDaEquipa[]>("hub_modelos_lista"),
  trazer: (ficheiro: string) => chamar<FicheiroDeModelo>("hub_modelos_trazer", { ficheiro }),
  pode: () => chamar<{ partilhar: boolean; retirar: boolean }>("hub_modelos_pode"),
  partilhar: (subidaId: string, modelo: string, uso: string | null) => chamar<FicheiroDeModelo>("hub_modelos_partilhar", { subidaId, modelo, uso }),
  mudarNomeDaEquipa: (id: string, ficheiro: string, nome: string) => chamar<void>("hub_modelos_mudar_nome", { id, ficheiro, nome }),
  retirar: (id: string, ficheiro: string) => chamar<void>("hub_modelos_retirar", { id, ficheiro }),
};

/** Só o que esta versão do programa conhece: uma medida de uma versão mais nova não pode deixar a lista por abrir. */
const conhecida = (f: Ficha | null | undefined): Ficha | null => (f && Array.isArray(f.partes) && Array.isArray(f.medidas) ? { ...f, medidas: f.medidas.filter((x) => MEDIDAS.some((m) => m.id === x)) } : null);
const nomeDoFicheiro = (c: string) => (c.split(/[\\/]/).pop() ?? "").replace(/\.[^.]+$/, "");
export const doComputador = (f: FicheiroDeModelo): Modelo => ({
  chave: `c:${f.caminho}`, de: "computador", nome: f.dados?.nome ?? nomeDoFicheiro(f.caminho), marca: f.dados?.marca ?? null, ficha: conhecida(f.dados), caminho: f.caminho, equipa: null,
});
export const daEquipa = (m: ModeloDaEquipa): Modelo => ({
  chave: `e:${m.id}`, de: "equipa", nome: m.nome, marca: m.marca, ficha: conhecida(m.modelo?.dados), caminho: m.modelo?.caminho ?? null,
  equipa: { id: m.id, ficheiro: m.ficheiro, por: m.por, em: m.criado_em, uso: m.uso },
});

type Lido<T> = { lista: T; erro: null } | { lista: null; erro: ErroDoMotor } | null;
/** `equipa`: `null` sem sessão ou a ler. Um erro nunca passa por lista vazia. */
export function useModelos(quem: unknown, t: (c: Chave) => string) {
  const [meus, setMeus] = useState<Lido<Modelo[]>>(null);
  const [equipa, setEquipa] = useState<Lido<Modelo[]>>(null);
  const [porTrazer, setPorTrazer] = useState(0);
  const [semTrazer, setSemTrazer] = useState<ErroDoMotor | null>(null);
  const [vez, setVez] = useState(0);
  const entrou = !!quem;
  useEffect(() => {
    let vivo = true;
    api.lista().then((v) => vivo && setMeus({ lista: v.map(doComputador), erro: null }), (e) => vivo && setMeus({ lista: null, erro: paraErro(e) }));
    return () => { vivo = false; };
  }, [vez]);
  useEffect(() => {
    if (!entrou) return setEquipa(null);
    let vivo = true;
    void (async () => {
      try {
        const lidos = await api.daEquipa();
        if (!vivo) return;
        setEquipa({ lista: lidos.map(daEquipa), erro: null });
        setSemTrazer(null);
        // Um a um, para se verem as miniaturas e saber as medidas; ficam no computador.
        const faltam = lidos.filter((m) => !m.modelo);
        setPorTrazer(faltam.length);
        for (const m of faltam) {
          const modelo = await api.trazer(m.ficheiro).catch((e) => (vivo && setSemTrazer(paraErro(e)), null));
          if (!vivo) return;
          setPorTrazer((n) => n - 1);
          if (modelo) setEquipa((e) => e?.lista ? { lista: e.lista.map((x) => (x.equipa?.ficheiro === m.ficheiro ? daEquipa({ ...m, modelo }) : x)), erro: null } : e);
        }
      } catch (e) {
        if (vivo) setEquipa({ lista: null, erro: paraErro(e) });
      }
    })();
    return () => { vivo = false; };
  }, [entrou, vez]);
  const reler = useCallback(() => setVez((n) => n + 1), []);
  const doPrograma = DE_FABRICA.map((m) => m.cartao(t));
  return { meus, equipa, porTrazer: Math.max(0, porTrazer), semTrazer, reler, todos: [...(equipa?.lista ?? []), ...(meus?.lista ?? []), ...doPrograma] };
}
