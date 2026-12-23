import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { aplicarTema, escolherTema, temaInicial, type NomeTema } from "./tema/tokens";
import { Moldura } from "./ecras/base/Moldura";
import { Protegido } from "./ecras/base/Lugar";
import { ContextoNavegacao, paraOnde, type Navegacao, type Sitio } from "./ecras/base/navegacao";
import type { Separador } from "./ecras/base/separadores";
import type { LigacaoHub, PecaNaFila } from "./ecras/base/tipos";
import { Destino } from "./ecras/base/Destino";
import { Filmar, Hoje } from "./ecras/base/Sitios";
import Entregar from "./ecras/entregar/Entregar";
import Montar from "./ecras/montar/Montar";
import { useEstadoDaLigacao } from "./ecras/inicio/hub"; // F3
import { retomarEnvios } from "./ecras/inicio/guardado"; // F3
import { exporNavegacao, recolherErros } from "./ecras/base/teste";

recolherErros(); // testes e2e: erros da consola desde o arranque

// Os quatro sítios. Para pôr um componente num deles não se mexe aqui: ver ecras/base/registo.tsx.
const ECRAS: Record<string, { ecra: ComponentType; sitio: Sitio }> = {
  hoje: { ecra: Hoje, sitio: "hoje" },
  destino: { ecra: Destino, sitio: "hoje" },
  filmar: { ecra: Filmar, sitio: "filmar" },
  montar: { ecra: Montar, sitio: "montar" },
  entregar: { ecra: Entregar, sitio: "entregar" },
};

export default function App() {
  const [ecra, setEcra] = useState("hoje");
  const [separador, setSeparador] = useState<Separador>("plano");
  const [aEditar, mudarAEditar] = useState(false);
  const [peca, setPeca] = useState<PecaNaFila | null>(null);
  const aberta = useRef(peca);
  aberta.current = peca;
  const [tema, setTema] = useState<NomeTema>(() => {
    const t = temaInicial();
    aplicarTema(t);
    return t;
  });
  const ligacaoHub: LigacaoHub = useEstadoDaLigacao(); // F3
  useEffect(retomarEnvios, []); // F3: projectos que ficaram por guardar no Hub

  const ir = useCallback((destino: string, novaPeca?: PecaNaFila | null) => {
    const onde = paraOnde(destino);
    setEcra(onde.ecra in ECRAS ? onde.ecra : "hoje");
    if (onde.separador) {
      setSeparador(onde.separador);
      mudarAEditar(true);
    } else if (novaPeca !== undefined && novaPeca?.id !== aberta.current?.id) {
      mudarAEditar(false);
    }
    if (novaPeca !== undefined) setPeca(novaPeca);
  }, []);

  const mudarTema = useCallback((t: NomeTema) => {
    escolherTema(t);
    setTema(t);
  }, []);

  // Testes e2e: navegar e mudar o tema sem cliques (ver src/ecras/base/teste.ts).
  const onde = ecra === "montar" ? `montar/${separador}` : ecra;
  useEffect(() => exporNavegacao(ir, mudarTema, () => onde), [ir, mudarTema, onde]);

  const nav = useMemo<Navegacao>(
    () => ({ ecra, separador, mudarSeparador: setSeparador, aEditar, mudarAEditar, peca, ir, tema, mudarTema, ligacaoHub }),
    [ecra, separador, aEditar, peca, ir, tema, mudarTema, ligacaoHub],
  );
  const { ecra: Ecra, sitio } = ECRAS[ecra];

  return (
    <ContextoNavegacao.Provider value={nav}>
      <Moldura sitio={sitio}>
        <Protegido key={ecra}>
          <Ecra />
        </Protegido>
      </Moldura>
    </ContextoNavegacao.Provider>
  );
}
