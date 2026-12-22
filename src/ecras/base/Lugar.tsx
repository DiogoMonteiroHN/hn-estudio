// Desenha o que as frentes registaram para um sítio (registo.tsx), cada componente protegido dos erros dos outros.
import { Component, type ErrorInfo, type ReactNode } from "react";
import { NOS_SITIOS, type NoSitio } from "./registo";

export class Protegido extends Component<{ children: ReactNode }, { erro: string | null }> {
  state = { erro: null as string | null };
  static getDerivedStateFromError(e: unknown) {
    return { erro: e instanceof Error ? e.message : String(e) };
  }
  componentDidCatch(e: Error, info: ErrorInfo) {
    console.error("Uma parte do ecrã falhou:", e, info.componentStack);
  }
  render() {
    if (this.state.erro === null) return this.props.children;
    return (
      <div className="aviso-erro" role="alert">
        <p>Esta parte falhou, o resto continua a funcionar. {this.state.erro}</p>
        <button type="button" className="botao botao-secundario" onClick={() => this.setState({ erro: null })}>Tentar outra vez</button>
      </div>
    );
  }
}

/** O que está registado para Hoje, Filmar ou Entregar. Sem ninguém registado não ocupa espaço. */
export function Lugar({ onde, fim = false, ...props }: { onde: "hoje" | "filmar" | "entregar"; fim?: boolean } & NoSitio) {
  return (
    <>
      {NOS_SITIOS.filter((x) => x.onde === onde && Boolean(x.fim) === fim).map(({ Componente }, i) => (
        <Protegido key={i}><Componente {...props} /></Protegido>
      ))}
    </>
  );
}
