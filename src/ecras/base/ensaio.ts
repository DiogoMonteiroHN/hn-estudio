// A versão de ensaio instala-se ao lado do editor de sempre (src-tauri/tauri.ensaio.conf.json). Quem o decide é o
// identificador da app, no Rust (src-tauri/src/ensaio.rs), que deixa aqui a marca antes de o ecrã carregar.
declare global {
  interface Window {
    __hnEnsaio?: boolean;
  }
}

export const ENSAIO = typeof window !== "undefined" && window.__hnEnsaio === true;
