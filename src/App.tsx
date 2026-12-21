import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import Claquete from "./ecras/claquete/Claquete"; // F2

// Ecrã de arranque. A fila do Davi, a ligação ao Hub e o primeiro corte
// chegam nas peças seguintes da fase 1 (ver CLAUDE.md).
export default function App() {
  const [versao, setVersao] = useState<string>("");
  const [ecra, setEcra] = useState<"inicio" | "claquete">("inicio"); // F2: até a F4 pôr a barra lateral

  useEffect(() => {
    invoke<string>("versao_do_editor")
      .then(setVersao)
      .catch(() => setVersao("(fora da aplicação)"));
  }, []);

  return (
    <div className="app">
      <nav className="rail" aria-label="Espaços de trabalho">
        <div className="logo">HN</div>
        <button className={"espaco" + (ecra === "inicio" ? " ativo" : "")} onClick={() => setEcra("inicio")}>Início</button>
        <button className={"espaco" + (ecra === "claquete" ? " ativo" : "")} onClick={() => setEcra("claquete")}>Planos</button>
      </nav>
      <main className="main">
        {ecra === "claquete" ? <Claquete /> : <>
        <div>
          <div className="mut">HN Estúdio · versão {versao}</div>
          <h1>A tua fila de hoje</h1>
        </div>
        <section className="card">
          <span className="estado">
            <span className="ponto" />
            Hub por ligar
          </span>
          <p className="mut">
            A ligação ao Hub, a fila das peças e o primeiro corte automático
            ainda não estão construídos.
          </p>
        </section>
        </>}
      </main>
    </div>
  );
}
