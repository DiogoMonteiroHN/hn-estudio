// Uma fila de trabalhos, um de cada vez: o que falha diz porquê e a fila continua. Sem ecrã nem Tauri, para se testar.

export const PARADO = "parado";
const mensagem = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** `parou` vê-se antes de cada um; um trabalho interrompido a meio lança `Error(PARADO)`. */
export async function correrFila<T>(
  itens: T[],
  fazer: (x: T) => Promise<void>,
  parou: () => boolean,
  aconteceu: (x: T, r: { estado: "falhou"; nota: string } | { estado: "parada" }) => void,
): Promise<void> {
  for (const x of itens) {
    if (parou()) {
      aconteceu(x, { estado: "parada" });
      continue;
    }
    try {
      await fazer(x);
    } catch (e) {
      const nota = mensagem(e);
      aconteceu(x, nota === PARADO ? { estado: "parada" } : { estado: "falhou", nota });
    }
  }
}
