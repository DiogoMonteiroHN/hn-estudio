// Filmar · «Conferir antes de desmontar»: o que falta filmar e o que ficou todo desfocado, enquanto a luz ainda está montada.
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Botao, Cartao } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import type { Dados, ListaDePlanos } from "../claquete/tipos";
import { iaConferir, iaPreparar, type EstadoDoBruto } from "./api";
import { conferirLista, podeDesmontar, type PlanoConferido } from "./conferirPlanos";
import { FICHAS, fichaDe } from "./fichas";
import { proporPeloTitulo } from "./objectivos";
import "./ia.css";

/** As medidas valem para sempre (o Rust guarda-as): aqui só se evita voltar a perguntar nesta sessão. */
const medidas = new Map<string, EstadoDoBruto | string>();
const ESTADOS: Record<PlanoConferido["estado"], string> = {
  falta: "Falta filmar",
  por_importar: "No cartão",
  por_ver: "Por conferir",
  mau: "Não se aproveita",
  bom: "Nítido",
};

export function ConferirAntesDeDesmontar() {
  const peca = useNavegacao().peca;
  const [listas, setListas] = useState<ListaDePlanos[]>([]);
  const [escolhida, setEscolhida] = useState<string | null>(null);
  const [aVer, setAVer] = useState<string | null>(null);
  const [vez, setVez] = useState(0);

  useEffect(() => {
    let vivo = true;
    const ler = () =>
      void invoke<Dados>("claquete_dados")
        .then((d) => vivo && setListas(d.listas.filter((l) => !l.fora_da_fila && l.cenas.length > 0)))
        .catch(() => undefined);
    ler();
    const parar = listen("claquete-mudou", ler);
    return () => {
      vivo = false;
      void parar.then((f) => f());
    };
  }, []);

  const lista = listas.find((l) => l.peca_id === (escolhida ?? peca?.id)) ?? listas[0];
  // Os vídeos ainda por medir desta peça medem-se logo que chegam: não custa nada.
  const porMedir = useMemo(
    () => (lista?.cenas ?? []).flatMap((c) => c.planos.flatMap((p) => p.takes.flatMap((t) => (t.bruto && !medidas.has(t.bruto) ? [t.bruto] : [])))),
    [lista, vez],
  );
  const primeiro = porMedir[0];
  useEffect(() => {
    if (!primeiro || aVer) return;
    setAVer(primeiro);
    void (async () => {
      try {
        const [projecto, erros] = await iaConferir([primeiro]);
        const b = projecto.brutos[0];
        medidas.set(primeiro, b ? await iaPreparar(projecto, b.id) : (erros[0]?.[1] ?? "não se leu"));
      } catch (e) {
        medidas.set(primeiro, String(e));
      } finally {
        setAVer(null);
        setVez((v) => v + 1);
      }
    })();
  }, [primeiro, aVer]);

  if (!lista) return null;
  const proposta = proporPeloTitulo(FICHAS, lista.peca_titulo);
  const ficha = proposta ? fichaDe(proposta) : null;
  const v = conferirLista(lista, Object.fromEntries(medidas));
  const r = podeDesmontar(v);
  const rever = v.filter((x) => x.estado !== "bom");
  const falhas = v.flatMap((x) => x.brutos).flatMap((b) => (typeof medidas.get(b) === "string" ? [[b, medidas.get(b) as string]] : []));
  return (
    <Cartao rotulo="Conferir antes de desmontar" className={r.sim ? "" : "ia-por-conferir"}>
      <div className="cartao-topo">
        <h2>{r.titulo}</h2>
        {listas.length > 1 ? (
          <select className="campo" value={lista.peca_id} onChange={(e) => setEscolhida(e.target.value)} aria-label="Peça a conferir">
            {listas.map((l) => <option key={l.peca_id} value={l.peca_id}>{l.peca_titulo}</option>)}
          </select>
        ) : (
          <span className="mut">{lista.peca_titulo}</span>
        )}
      </div>
      <p className="mut sem-margem">{r.texto}</p>
      {aVer && <p className="mut pequeno" role="status">A medir o foco de {aVer.split(/[\\/]/).pop()} ({porMedir.length} por medir)</p>}
      {rever.length > 0 && (
        <ul className="ia-planos">
          {rever.map((x) => (
            <li key={`${x.cena}-${x.plano}`} className="ia-plano ia-linha">
              <span>
                <b>{x.descricao}</b> <span className="mut pequeno">{x.cena}</span>
              </span>
              <span className="chip">{ESTADOS[x.estado]}</span>
            </li>
          ))}
        </ul>
      )}
      {ficha && ficha.antes_de_desmontar.length > 0 && (
        <div className="corte-pilha-curta">
          <span className="mut pequeno">Pelo título, parece «{ficha.nome}». Antes de arrumar, confirma:</span>
          <ul className="ia-confirmar">{ficha.antes_de_desmontar.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
      )}
      {falhas.length > 0 && (
        <div>
          {falhas.map(([b, e]) => <p key={b} className="corte-erro">{b.split(/[\\/]/).pop()}: {e}</p>)}
          <Botao
            onClick={() => {
              falhas.forEach(([b]) => medidas.delete(b));
              setVez((n) => n + 1);
            }}
          >
            Tentar outra vez
          </Botao>
        </div>
      )}
    </Cartao>
  );
}
