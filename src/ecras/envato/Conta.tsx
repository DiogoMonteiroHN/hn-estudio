// Envato · Em Hoje: ligar e desligar a conta. E o mesmo convite, mais curto, nos sítios que precisam dela.
import { useEffect } from "react";
import { Botao, Cartao } from "../base/componentes";
import { useSessaoDoHub } from "../inicio/hub";
import { useEnvatoAVista } from "./api";
import { desligarConta, ligarConta, useConta, verConta } from "./ligacao";

export function ContaDaEnvato() {
  const aVista = useEnvatoAVista();
  return aVista ? <Conta /> : null;
}

function Conta() {
  const { estado, aFazer, aviso } = useConta();
  const pronta = estado?.pode && estado.disponivel && estado.ligada;
  return (
    <Cartao titulo="A tua conta Envato" contagem={pronta ? "ligada" : undefined}>
      <div className="corte-pilha">
        {pronta ? (
          <div className="corte-linha corte-entre">
            <span className="mut cresce">Procura músicas, efeitos e imagens dentro do Montar, em Som e em Plano. Só tu usas esta conta.</span>
            <Botao variante="fantasma" disabled={aFazer !== null} onClick={() => void desligarConta()}>{aFazer === "desligar" ? "A desligar…" : "Desligar"}</Botao>
          </div>
        ) : (
          <FaltaAConta />
        )}
        {aviso && <p className="mut" role="status">{aviso}</p>}
      </div>
    </Cartao>
  );
}

/** Porque ainda não se pode usar a Envato, e o que fazer. Não mostra nada quando está tudo pronto. */
export function FaltaAConta({ caducou = false }: { caducou?: boolean }) {
  const { estado, falha, aFazer } = useConta();
  const { quem } = useSessaoDoHub();
  // Entrou, saiu ou trocou de pessoa no Hub: a conta Envato é a de quem lá está.
  const pessoa = quem?.utilizador_id;
  useEffect(() => {
    void verConta();
  }, [pessoa]);
  if (falha?.codigo === "sem_sessao") return <p className="mut">Entra primeiro com a tua conta do Hub, em Hoje.</p>;
  if (!estado) {
    if (!falha) return <p className="mut" role="status">A ver a tua conta Envato…</p>;
    return (
      <div className="corte-pilha-curta" role="alert">
        <p className="corte-erro">{falha.mensagem}</p>
        <div className="corte-linha"><Botao onClick={() => void verConta()}>Tentar outra vez</Botao></div>
      </div>
    );
  }
  if (!estado.pode) return <p className="mut">A tua conta do Hub ainda não pode usar a Envato. Fala com o Diogo.</p>;
  if (!estado.disponivel) return <p className="mut">A Envato ainda não está ligada no Hub.</p>;
  if (estado.ligada) return null;
  return (
    <div className="corte-pilha">
      <p className={caducou ? "corte-aviso" : "mut"} role={caducou ? "alert" : undefined}>
        {caducou
          ? "A autorização da Envato acabou (dura até 30 dias). Liga outra vez a tua conta: o que estavas a fazer fica aqui."
          : "Entras na tua conta Envato no navegador. Só tu a usas: ninguém da equipa lhe chega."}
      </p>
      <div className="corte-linha">
        {/* Sem `disabled`: se fechou a página do navegador, pode começar outra vez. */}
        <Botao variante="principal" onClick={() => void ligarConta()}>{aFazer === "ligar" ? "Abrir outra vez" : "Ligar a minha conta"}</Botao>
        {aFazer === "ligar" && <span className="mut" role="status">À espera de que autorizes no navegador…</span>}
      </div>
      {falha && <p className="corte-erro" role="alert">{falha.mensagem}</p>}
    </div>
  );
}
