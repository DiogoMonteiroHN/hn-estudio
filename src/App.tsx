import { useCallback, useEffect, useMemo, useState, type ComponentType } from "react";
import { aplicarTema, temaInicial, type NomeTema } from "./tema/tokens";
import { Moldura, type ItemBarra } from "./ecras/base/Moldura";
import { ContextoNavegacao, type Navegacao } from "./ecras/base/navegacao";
import type { LigacaoHub, PecaNaFila } from "./ecras/base/tipos";
import type { NomeIcone } from "./ecras/base/Icone";
import { EmBreve } from "./ecras/base/EmBreve";
import { Destino } from "./ecras/base/Destino";
import { Botao } from "./ecras/base/componentes";
import { useNavegacao } from "./ecras/base/navegacao";
import { Capa } from "./ecras/capa/Capa";
import Claquete from "./ecras/claquete/Claquete"; // F2
import Corte from "./ecras/corte/Corte"; // F1
import InicioComHub from "./ecras/inicio/InicioComHub"; // F3
import { useEstadoDaLigacao } from "./ecras/inicio/hub"; // F3
import { exporNavegacao, recolherErros } from "./ecras/base/teste";

recolherErros(); // testes e2e: erros da consola desde o arranque

// ─────────────────────────────────────────────────────────────────────────────
// REGISTO DOS ECRÃS — cada frente regista aqui o seu, numa linha.
//  • Espaço da barra lateral: preencher `ecra` no item dele em ESPACOS
//    (sem `ecra` = «em breve»).
//  • Ecrã fora da barra (ex.: Destino, Capa): acrescentar em OUTROS_ECRAS.
//    `espaco` diz que item da barra fica aceso.
// Para mudar de ecrã: useNavegacao().ir("<id>", peca) (src/ecras/base/navegacao.tsx).
// ─────────────────────────────────────────────────────────────────────────────

interface Espaco {
  id: string;
  nome: string;
  icone: NomeIcone;
  ecra?: ComponentType;
}

const ESPACOS: Espaco[] = [
  { id: "inicio", nome: "Início", icone: "inicio", ecra: InicioComHub }, // F3: o Início da F4 com a fila do Hub
  { id: "planos", nome: "Planos", icone: "planos", ecra: Planos }, // F2
  { id: "corte", nome: "Corte", icone: "corte", ecra: Corte }, // F1
  { id: "cor", nome: "Cor", icone: "cor" },
  { id: "motion", nome: "Motion", icone: "motion" },
  { id: "audio", nome: "Áudio", icone: "audio" },
  { id: "entregar", nome: "Entregar", icone: "entregar", ecra: EntregarPorAgora },
];

const OUTROS_ECRAS: Record<string, { ecra: ComponentType; espaco: string }> = {
  destino: { ecra: Destino, espaco: "corte" },
  capa: { ecra: Capa, espaco: "entregar" },
};

/** F2 · lista de planos e claquete QR, com a margem dos outros ecrãs. */
function Planos() {
  return (
    <div className="ecra">
      <Claquete />
    </div>
  );
}

/** Enquanto o Entregar não existe, dá pelo menos acesso à Capa. */
function EntregarPorAgora() {
  const nav = useNavegacao();
  return (
    <EmBreve nome="Entregar">
      <Botao variante="principal" onClick={() => nav.ir("capa", nav.peca)}>
        Fazer a capa
      </Botao>
    </EmBreve>
  );
}

export default function App() {
  const [ecra, setEcra] = useState("inicio");
  const [peca, setPeca] = useState<PecaNaFila | null>(null);
  const [tema, setTema] = useState<NomeTema>(() => {
    const t = temaInicial();
    aplicarTema(t);
    return t;
  });
  const ligacaoHub: LigacaoHub = useEstadoDaLigacao(); // F3

  const ir = useCallback((destino: string, novaPeca?: PecaNaFila | null) => {
    setEcra(destino);
    if (novaPeca !== undefined) setPeca(novaPeca);
  }, []);

  const mudarTema = useCallback((t: NomeTema) => {
    aplicarTema(t);
    setTema(t);
  }, []);

  // Testes e2e: navegar e mudar o tema sem cliques (ver src/ecras/base/teste.ts).
  useEffect(() => exporNavegacao((e) => ir(e), mudarTema, () => ecra), [ir, mudarTema, ecra]);

  const nav = useMemo<Navegacao>(
    () => ({ ecra, peca, ir, tema, mudarTema, ligacaoHub }),
    [ecra, peca, ir, tema, mudarTema, ligacaoHub],
  );

  const espaco = ESPACOS.find((e) => e.id === ecra);
  const outro = OUTROS_ECRAS[ecra];
  const activo = espaco?.id ?? outro?.espaco ?? "inicio";
  const Ecra: ComponentType | undefined = espaco?.ecra ?? outro?.ecra;

  const itens: ItemBarra[] = ESPACOS.map((e) => ({ id: e.id, nome: e.nome, icone: e.icone, emBreve: !e.ecra }));

  return (
    <ContextoNavegacao.Provider value={nav}>
      <Moldura itens={itens} activo={activo}>
        {Ecra ? <Ecra /> : <EmBreve nome={espaco?.nome ?? ecra} />}
      </Moldura>
    </ContextoNavegacao.Provider>
  );
}
