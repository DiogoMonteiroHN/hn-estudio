// As fichas dos objectivos: um só ficheiro, o mesmo que o motor lê (src-tauri/src/ia/objectivos.json).
import dados from "../../../src-tauri/src/ia/objectivos.json";
import type { Ficha } from "./objectivos";

export const FICHAS: Ficha[] = dados;
/** Por definir, ou um código que esta versão não conhece, é a neutra (a última). */
export const fichaDe = (codigo: string): Ficha => FICHAS.find((f) => f.codigo === codigo) ?? FICHAS[FICHAS.length - 1];
