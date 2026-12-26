// F3 · Um botão só: faz as cópias comprimidas dos brutos da linha do tempo (F2) e sobe-as para a pasta da peça; e, num
// computador sem os originais, descarrega-as. Continua quando se sai do Corte ou se troca de peça.
import { comoSeVe } from "../camaras/camaras"; // várias câmaras
import { useEffect, useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Botao } from "../base/componentes";
import { arquivoCancelar, arquivoFazer, arquivoPasta, megabytes, type ProgressoDoArquivo } from "../corte/api";
import { alterarProjecto, type Bruto, type Projecto } from "../corte/projecto";
import { useLigados } from "../montar/ligados";
import { ABRIR_DO_HUB, AINDA_NAO_ABRE, ePecaDoHub, guardarJa, GUARDAR_NO_HUB } from "./guardado";
import { ouvirSubidas, quantoFalta } from "./hub";

interface Trabalho {
  aFazer: "guardar" | "descarregar" | null;
  texto: string;
  fraccao: number | null;
  falta: string | null;
  /** A subida que está a correr, para se poder cancelar. */
  subidaId: string | null;
  cancelado: boolean;
  erros: string[];
  feito: string | null;
}
const PARADO: Trabalho = { aFazer: null, texto: "", fraccao: null, falta: null, subidaId: null, cancelado: false, erros: [], feito: null };
const trabalhos = new Map<string, Trabalho>();
const ouvintes = new Set<() => void>();
const ver = (id: string) => trabalhos.get(id) ?? PARADO;
function mudar(id: string, m: Partial<Trabalho>) {
  trabalhos.set(id, { ...ver(id), ...m });
  ouvintes.forEach((f) => f());
}

const usados = (p: Projecto): Bruto[] => {
  // Com várias câmaras, sobe o ficheiro do som e também o da imagem que se vê.
  const ids = new Set([p, comoSeVe(p)].flatMap((x) => x.linha_do_tempo.faixas.filter((f) => f.tipo === "video").flatMap((f) => f.clips.map((c) => c.bruto_id))));
  return p.brutos.filter((b) => ids.has(b.id));
};

/** O mínimo que uma cópia ocupa (bytes por minuto): medidos 70 a 160 MB, e aqui conta-se por baixo para não recusar à toa. */
const MINIMO_POR_MINUTO = 20e6;
/** A cópia não vai caber numa subida: não se comprime horas para nada. */
const grandeDemais = (b: Bruto, limite: number) =>
  !b.comprimido?.drive_id && (b.comprimido?.tamanho_bytes ?? (b.media.duracao_ms / 60_000) * MINIMO_POR_MINUTO) > limite;

/** Grava no bruto só se a cópia for ainda a mesma (pode ter-se refeito ou tirado entretanto). */
const gravarNaCopia = (caminho: string, id: string, brutoId: string, nome: string, m: Partial<NonNullable<Bruto["comprimido"]>>) =>
  alterarProjecto(caminho, id, (p) => ({
    ...p,
    brutos: p.brutos.map((b) => (b.id === brutoId && b.comprimido?.nome === nome ? { ...b, comprimido: { ...b.comprimido, ...m } } : b)),
  }));

async function comProgresso<T>(id: string, texto: string, f: (subidaId: string) => Promise<T>): Promise<T> {
  const subidaId = `bruto-${Math.random().toString(36).slice(2)}`;
  mudar(id, { texto, fraccao: 0, falta: null, subidaId });
  const parar = await ouvirSubidas((s) => {
    if (s.subida_id === subidaId && s.total > 0) mudar(id, { fraccao: Math.min(1, s.enviados / s.total), falta: quantoFalta(s.segundos_restantes) });
  });
  try {
    return await f(subidaId);
  } finally {
    parar();
    mudar(id, { falta: null, subidaId: null });
  }
}

async function guardar(p: Projecto, caminho: string, pecaId: string, deFora: Set<string>) {
  const id = p.id;
  if (ver(id).aFazer) return;
  mudar(id, { ...PARADO, aFazer: "guardar", texto: "A preparar as cópias" });
  const erros: string[] = [];
  let subiram = 0;
  try {
    // Primeiro o projecto, que é pequeno: se o Hub não o deixar fechado à equipa, não se chega a subir um bruto.
    mudar(id, { texto: "A guardar o projecto no Hub" });
    await guardarJa(caminho, pecaId);
    const parar = await listen<ProgressoDoArquivo>("arquivo-progresso", ({ payload: x }) =>
      mudar(id, { texto: `A comprimir ${x.nome} (${x.numero} de ${x.total})`, fraccao: x.fraccao }),
    );
    const faixas = p.linha_do_tempo.faixas.map((f) => ({ ...f, clips: f.clips.filter((c) => !deFora.has(c.bruto_id)) }));
    const r = await arquivoFazer({ ...p, linha_do_tempo: { ...p.linha_do_tempo, faixas } }).finally(parar);
    erros.push(...r.erros.map((e) => `${e.nome}: ${e.mensagem}`));
    const feitas = new Map(r.copias.map((c) => [c.bruto_id, c.comprimido]));
    await alterarProjecto(caminho, id, (x) => ({
      ...x,
      brutos: x.brutos.map((b) => {
        const c = feitas.get(b.id);
        if (!c) return b;
        // O que já subiu entretanto não se perde.
        return { ...b, comprimido: { ...c, drive_id: c.drive_id ?? (b.comprimido?.nome === c.nome ? (b.comprimido?.drive_id ?? null) : null) } };
      }),
    }));
    const porSubir = r.copias.filter((c) => !c.comprimido.drive_id && c.comprimido.caminho && c.comprimido.nome);
    for (const [i, c] of porSubir.entries()) {
      if (ver(id).cancelado) break;
      const nome = c.comprimido.nome!;
      try {
        const driveId = await comProgresso(id, `A subir ${nome} (${i + 1} de ${porSubir.length})`, (subidaId) =>
          invoke<string>("hub_bruto_subir", { subidaId, pecaId, caminho: c.comprimido.caminho, nome }),
        );
        await gravarNaCopia(caminho, id, c.bruto_id, nome, { drive_id: driveId });
        subiram++;
      } catch (e) {
        if (!ver(id).cancelado) erros.push(`${nome}: ${String(e)}`);
      }
    }
  } catch (e) {
    if (!ver(id).cancelado) erros.push(e instanceof Error ? e.message : String(e));
  }
  const parou = ver(id).cancelado;
  mudar(id, {
    ...PARADO,
    erros,
    feito: parou ? "Parado. O que já estava feito fica." : subiram ? `${subiram} bruto${subiram === 1 ? "" : "s"} guardado${subiram === 1 ? "" : "s"} no Hub.` : null,
  });
}

async function descarregar(p: Projecto, caminho: string, brutos: Bruto[]) {
  const id = p.id;
  if (ver(id).aFazer) return;
  mudar(id, { ...PARADO, aFazer: "descarregar", texto: "A preparar" });
  const erros: string[] = [];
  let n = 0;
  try {
    const pasta = await arquivoPasta();
    for (const [i, b] of brutos.entries()) {
      if (ver(id).cancelado) break;
      const c = b.comprimido!;
      try {
        const onde = await comProgresso(id, `A descarregar ${b.nome} (${i + 1} de ${brutos.length})`, (subidaId) =>
          invoke<string>("hub_bruto_descarregar", { subidaId, pecaId: p.peca.id_hub, driveId: c.drive_id, pasta, nome: c.nome, tamanhoBytes: c.tamanho_bytes ?? null }),
        );
        await gravarNaCopia(caminho, id, b.id, c.nome!, { caminho: onde });
        n++;
      } catch (e) {
        erros.push(String(e));
      }
    }
  } catch (e) {
    erros.push(String(e));
  }
  mudar(id, { ...PARADO, erros, feito: n ? `${n} bruto${n === 1 ? "" : "s"} descarregado${n === 1 ? "" : "s"}.` : null });
}

const ouvir = (f: () => void) => {
  ouvintes.add(f);
  return () => void ouvintes.delete(f);
};
const useTrabalho = (id: string) => useSyncExternalStore(ouvir, () => ver(id));

/** Os que este computador não tem de maneira nenhuma e que têm cópia no Hub. */
function useADescarregar(projecto: Projecto): Bruto[] {
  const { procura } = useLigados(projecto.id);
  if (!GUARDAR_NO_HUB || !ePecaDoHub(projecto.peca.id_hub)) return [];
  const semNada = new Set(procura?.fontes.flatMap((f) => (f.de === "nenhuma" ? [f.bruto_id] : [])));
  return projecto.brutos.filter((b) => semNada.has(b.id) && b.comprimido?.drive_id && b.comprimido.nome);
}
const pesoDe = (v: Bruto[]) => v.reduce((s, b) => s + (b.comprimido?.tamanho_bytes ?? 0), 0);

/** No aviso do que falta (FaltamVideos): o mesmo botão do cartão, que na vista simples não está à vista. */
export function DescarregarEmFalta({ projecto, caminho }: { projecto: Projecto; caminho: string }) {
  const t = useTrabalho(projecto.id);
  const v = useADescarregar(projecto);
  if (t.aFazer === "descarregar") return <span>{[t.texto, t.fraccao !== null && `${Math.round(t.fraccao * 100)}%`, t.falta].filter(Boolean).join(" · ")}</span>;
  return (
    <>
      {ABRIR_DO_HUB && v.length > 0 && !t.aFazer && (
        <Botao onClick={() => void descarregar(projecto, caminho, v)}>
          Descarregar {v.length} do Hub{pesoDe(v) ? ` (${megabytes(pesoDe(v))})` : ""}
        </Botao>
      )}
      {t.erros.map((e) => <span key={e}>{e}</span>)}
    </>
  );
}

export function BrutosNoHub({ projecto, caminho }: { projecto: Projecto; caminho: string }) {
  const t = useTrabalho(projecto.id);
  const { procura } = useLigados(projecto.id);
  const aDescarregar = useADescarregar(projecto);

  const [limite, setLimite] = useState(Infinity);
  const parado = t.aFazer === null;
  useEffect(() => {
    // Volta a perguntar no fim de cada trabalho: uma subida mede a ligação, e o limite pode crescer.
    if (parado) invoke<number | null>("hub_limite_da_subida").then((n) => setLimite(n ?? Infinity)).catch(() => undefined);
  }, [parado]);

  const pecaId = projecto.peca.id_hub;
  if (!GUARDAR_NO_HUB || !ePecaDoHub(pecaId)) return null;
  const daLinha = usados(projecto);
  const guardados = daLinha.filter((b) => b.comprimido?.drive_id);
  const semOriginal = (b: Bruto) => procura?.fontes.some((f) => f.bruto_id === b.id && f.de !== "original") ?? false;
  const grandes = daLinha.filter((b) => !semOriginal(b) && grandeDemais(b, limite));
  const porGuardar = daLinha.filter((b) => !b.comprimido?.drive_id && !semOriginal(b) && !grandes.includes(b));
  if (!daLinha.length && !aDescarregar.length && !t.aFazer) return null;
  const peso = pesoDe(aDescarregar);

  return (
    <section className="cartao corte-pilha" aria-label="Brutos no Hub">
      <div className="corte-linha corte-entre">
        <div>
          <h2>Brutos no Hub</h2>
          <div className="mut">
            {guardados.length} de {daLinha.length} da linha do tempo na pasta da peça, em cópias mais leves. Os originais ficam no teu disco.
          </div>
        </div>
        <div className="corte-linha">
          {t.aFazer ? (
            <Botao
              disabled={t.cancelado}
              onClick={() => {
                mudar(projecto.id, { cancelado: true });
                if (t.aFazer === "guardar") void arquivoCancelar().catch(() => undefined);
                if (t.aFazer === "guardar" && t.subidaId) void invoke("hub_subida_cancelar", { subidaId: t.subidaId }).catch(() => undefined);
              }}
            >
              {t.cancelado ? "A parar…" : "Parar"}
            </Botao>
          ) : (
            <>
              {ABRIR_DO_HUB && aDescarregar.length > 0 && (
                <Botao onClick={() => void descarregar(projecto, caminho, aDescarregar)}>
                  Descarregar {aDescarregar.length} em falta{peso ? ` (${megabytes(peso)})` : ""}
                </Botao>
              )}
              {porGuardar.length > 0 && (
                <Botao onClick={() => void guardar(projecto, caminho, pecaId, new Set(grandes.map((b) => b.id)))}>
                  Guardar {porGuardar.length} no Hub
                </Botao>
              )}
            </>
          )}
        </div>
      </div>
      {t.aFazer && (
        <div className="corte-pilha-curta">
          <div className="corte-barra" role="progressbar" aria-valuenow={t.fraccao == null ? undefined : Math.round(t.fraccao * 100)}>
            <div className={t.fraccao == null ? "indeterminada" : ""} style={{ width: t.fraccao == null ? "30%" : `${t.fraccao * 100}%` }} />
          </div>
          <span className="mut">{[t.texto, t.falta].filter(Boolean).join(" · ")}</span>
        </div>
      )}
      {!ABRIR_DO_HUB && aDescarregar.length > 0 && (
        <p className="corte-aviso">{AINDA_NAO_ABRE} Para trabalhar com os brutos em falta, liga o disco onde estão.</p>
      )}
      {grandes.length > 0 && (
        <p className="corte-aviso">
          {grandes.length === 1 ? `«${grandes[0].nome}» é grande demais` : `${grandes.length} brutos são grandes demais`} para subir: agora só cabem {megabytes(limite)}. {grandes.length === 1 ? "Fica" : "Ficam"} só no teu disco; não {grandes.length === 1 ? "o" : "os"} apagues.
        </p>
      )}
      {t.erros.map((e) => (
        <p key={e} className="corte-erro">{e}</p>
      ))}
      {t.feito && <p className="corte-ok">{t.feito}</p>}
    </section>
  );
}
