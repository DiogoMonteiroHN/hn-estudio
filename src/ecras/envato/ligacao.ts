// Envato · A ligação da conta de quem entrou no Hub, a mesma em Hoje, Som e Plano.
import { useEffect, useSyncExternalStore } from "react";
import { envatoDesligar, envatoEstado, envatoLigar, falhaDe, type EstadoDaEnvato, type Falha } from "./api";

interface Conta {
  estado: EstadoDaEnvato | null;
  falha: Falha | null;
  aFazer: "ligar" | "desligar" | null;
  aviso: string | null;
}
let conta: Conta = { estado: null, falha: null, aFazer: null, aviso: null };
const ouvintes = new Set<() => void>();
const mudar = (m: Partial<Conta>) => {
  conta = { ...conta, ...m };
  ouvintes.forEach((f) => f());
};

export async function verConta() {
  try {
    mudar({ estado: await envatoEstado(), falha: null });
  } catch (e) {
    mudar({ estado: null, falha: falhaDe(e) });
  }
}
let vez = 0;
/** Pode chamar-se outra vez a meio: quem fechou a página do navegador começa de novo. */
export async function ligarConta() {
  const minha = ++vez;
  mudar({ aFazer: "ligar", falha: null, aviso: null });
  try {
    await envatoLigar();
    if (minha === vez) await verConta();
  } catch (e) {
    if (minha === vez) mudar({ falha: falhaDe(e) });
  }
  if (minha === vez) mudar({ aFazer: null });
}
export async function desligarConta() {
  mudar({ aFazer: "desligar", falha: null, aviso: null });
  try {
    const anulada = await envatoDesligar();
    await verConta();
    mudar({ aviso: anulada ? "A tua conta Envato ficou desligada." : "A ligação saiu do Hub, mas a Envato não confirmou. Tira o HN Estúdio nas definições da tua conta Envato." });
  } catch (e) {
    mudar({ falha: falhaDe(e) });
  }
  mudar({ aFazer: null });
}

export function useConta(): Conta {
  const c = useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => void ouvintes.delete(f);
    },
    () => conta,
  );
  useEffect(() => {
    void verConta();
  }, []);
  return c;
}
