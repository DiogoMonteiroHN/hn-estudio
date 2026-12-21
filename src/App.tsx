import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

// Ecrã de arranque. A fila do Davi, a ligação ao Hub e o primeiro corte
// chegam nas peças seguintes da fase 1 (ver CLAUDE.md).
export default function App() {
  const [versao, setVersao] = useState<string>("");

  useEffect(() => {
    invoke<string>("versao_do_editor")
      .then(setVersao)
      .catch(() => setVersao("(fora da aplicação)"));
  }, []);

  return (
    <div className="app">
      <nav className="rail" aria-label="Espaços de trabalho">
        <div className="logo">HN</div>
      </nav>
      <main className="main">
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
      </main>
    </div>
  );
}
