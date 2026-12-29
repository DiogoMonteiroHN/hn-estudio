// Os códigos do motor em frases nossas. O que ele diz vem em inglês: só vai como detalhe.
import { PT, type Chave } from "../../lingua/textos";
import type { ErroDoMotor } from "../../motores/erro";
import type { Aviso } from "./tipos";

type T = (chave: Chave, valores?: Record<string, string | number>) => string;
const PROPRIAS: Record<string, Chave> = { motor_parou: "vt.g.motor_caiu", tem_senha: "vt.g.tem_senha", sem_seleccao: "vt.g.sem_seleccao" };

export function fraseDoErro(t: T, e: Pick<ErroDoMotor, "codigo" | "detalhe">): string {
  const k = PROPRIAS[e.codigo] ?? (`f.erro.${e.codigo}` in PT && e.codigo !== "outro" ? (`f.erro.${e.codigo}` as Chave) : "vt.g.nao_deu");
  return t(k, { detalhe: e.detalhe || e.codigo });
}
export const frasesDosAvisos = (t: T, avisos: Aviso[]) =>
  [...new Set(avisos.map((a) => t((`vt.aviso.${a.codigo}` in PT ? `vt.aviso.${a.codigo}` : "vt.aviso.outro") as Chave, { detalhe: a.detalhe })))];
