// Pontos de montagem do Corte para outras frentes, entre «Brutos» e o «Primeiro corte».
// Cada frente acrescenta UMA linha a EXTRAS_DO_CORTE com o seu componente; não se mexe no Corte.tsx.
//   F4 · Visor (pré-visualização):  { id: "visor",  Componente: Visor }
//   F4/F1 · Música:                 { id: "musica", Componente: Musica }
//   F2 · aviso de QR de outra peça: recebe `pecaId` (id da peça no Hub, ou null) nas mesmas props.
import type { ComponentType } from "react";
import type { Projecto } from "./projecto";
import { Musica } from "./Musica"; // F2

export interface PropsDoExtra {
  projecto: Projecto;
  alterar: (f: (p: Projecto) => Projecto) => void;
  /** Id da peça no Hub (`projecto.peca.id_hub`), ou null para um projecto solto. */
  pecaId: string | null;
}

export const EXTRAS_DO_CORTE: { id: string; Componente: ComponentType<PropsDoExtra> }[] = [
  { id: "musica", Componente: Musica }, // F2
];

export function ExtrasDoCorte(props: Omit<PropsDoExtra, "pecaId">) {
  const pecaId = props.projecto.peca.id_hub;
  return (
    <>
      {EXTRAS_DO_CORTE.map(({ id, Componente }) => (
        <Componente key={id} projecto={props.projecto} alterar={props.alterar} pecaId={pecaId} />
      ))}
    </>
  );
}
