// Envato · A ligação da conta de quem entrou no Hub, a mesma em «O meu trabalho», Som e Plano.
import { useEffect, useSyncExternalStore } from "react";
import { useSessaoDoHub } from "../inicio/hub";
import { envatoDesligar, envatoEstado, envatoLigar, falhaDe, useInterruptor, type EstadoDaEnvato, type Falha } from "./api";

interface Conta {
  estado: EstadoDaEnvato | null;
  falha: Falha | null;
  aFazer: "ligar" | "desligar" | null;
  aviso: string | null;
}
let conta: Conta = { estado: null, falha: null, aFazer: null, aviso: null };
const ouvintes = new Set<() => void>();
const ouvir = (f: () => void) => {
  ouvintes.add(f);
  return () => void ouvintes.delete(f);
};
const mudar = (m: Partial<Conta>) => {
  conta = { ...conta, ...m };
  ouvintes.forEach((f) => f());
};

// Quem está na lista decide-o o Hub. Lembra-se a última resposta para, sem rede, se dizer isso em vez de desaparecer.
const CHAVE = "hn-estudio.envato.pode";
const lembrar = (pode: boolean) => {
  try {
    if (pode) localStorage.setItem(CHAVE, "sim");
    else localStorage.removeItem(CHAVE);
  } catch {
    /* sem armazenamento: só aparece com rede */
  }
};
const podia = () => {
  try {
    return localStorage.getItem(CHAVE) === "sim";
  } catch {
    return false;
  }
};
/** Só para quem o Hub deixa usar a Envato; os outros nem a vêem. Com o interruptor desligado, nem se pergunta. */
export function useEnvatoAVista(): boolean {
  const ha = useInterruptor();
  const { estado } = useSyncExternalStore(ouvir, () => conta);
  const pessoa = useSessaoDoHub().quem?.utilizador_id;
  // Entrou, saiu ou trocou de pessoa no Hub: a conta é a de quem lá está.
  useEffect(() => {
    if (ha) void verConta();
  }, [ha, pessoa]);
  return ha && (estado ? estado.pode : podia());
}

export async function verConta() {
  try {
    const estado = await envatoEstado();
    lembrar(estado.pode);
    mudar({ estado, falha: null });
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

export const useConta = (): Conta => useSyncExternalStore(ouvir, () => conta);
