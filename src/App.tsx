import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { aplicarTema, escolherTema, temaInicial, type NomeTema } from "./tema/tokens";
import { Moldura } from "./ecras/base/Moldura";
import { Protegido } from "./ecras/base/Lugar";
import { ContextoNavegacao, paraOnde, type Navegacao } from "./ecras/base/navegacao";
import type { Separador } from "./ecras/base/separadores";
import type { LigacaoHub, PecaNaFila } from "./ecras/base/tipos";
import { Destino } from "./ecras/base/Destino";
import { Definicoes } from "./ecras/base/Definicoes";
import { Inicio } from "./ecras/base/Inicio";
import { Filmar, Hoje, Pecas } from "./ecras/base/Sitios";
import { Editor as FotoEditor } from "./ecras/foto/Editor";
import { Pagina as FotoPagina } from "./ecras/foto/Pagina";
import { Editor as VetorEditor } from "./ecras/vetor/Editor";
import { Pagina as VetorPagina } from "./ecras/vetor/Pagina";
import { Editor as PaginaEditor } from "./ecras/pagina/Editor";
import { Pagina as PaginaPagina } from "./ecras/pagina/Pagina";
import Entregar from "./ecras/entregar/Entregar";
import Montar from "./ecras/montar/Montar";
import { Biblioteca } from "./ecras/biblioteca/Biblioteca";
import { Marcas } from "./ecras/marcas/Marcas";
import { Guardar as ModelosGuardar } from "./ecras/modelos/Guardar";
import { Medidas as ModelosMedidas } from "./ecras/modelos/Medidas";
import { Modelos } from "./ecras/modelos/Modelos";
import { useEstadoDaLigacao } from "./ecras/inicio/hub"; // F3
import { retomarEnvios } from "./ecras/inicio/guardado"; // F3
import { exporNavegacao, recolherErros } from "./ecras/base/teste";

recolherErros(); // testes e2e: erros da consola desde o arranque

// Os ecrãs. O módulo de cada um está em ecras/base/modulos.ts; para pôr um componente num deles, ver ecras/base/registo.tsx.
const ECRAS: Record<string, ComponentType> = {
  inicio: Inicio,
  hoje: Hoje, // «O meu trabalho»
  pecas: Pecas,
  destino: Destino,
  filmar: Filmar,
  montar: Montar,
  entregar: Entregar,
  foto: FotoPagina,
  fotoEditar: FotoEditor,
  vetor: VetorPagina,
  vetorEditar: VetorEditor,
  pagina: PaginaPagina,
  paginaEditar: PaginaEditor,
  definicoes: Definicoes,
  biblioteca: Biblioteca,
  marcas: Marcas,
  modelos: Modelos,
  modelosGuardar: ModelosGuardar,
  modelosMedidas: ModelosMedidas,
};

export default function App() {
  const [ecra, setEcra] = useState("inicio");
  const [separador, setSeparador] = useState<Separador>("plano");
  const [aEditar, mudarAEditar] = useState(false);
  const [prontoParaEntregar, mudarProntoParaEntregar] = useState(false);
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
    setEcra(onde.ecra in ECRAS ? onde.ecra : "inicio");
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
    () => ({ ecra, separador, mudarSeparador: setSeparador, aEditar, mudarAEditar, peca, ir, tema, mudarTema, ligacaoHub, prontoParaEntregar, mudarProntoParaEntregar }),
    [ecra, separador, aEditar, peca, ir, tema, mudarTema, ligacaoHub, prontoParaEntregar],
  );
  const Ecra = ECRAS[ecra];

  return (
    <ContextoNavegacao.Provider value={nav}>
      <Moldura>
        <Protegido key={ecra}>
          <Ecra />
        </Protegido>
      </Moldura>
    </ContextoNavegacao.Provider>
  );
}
