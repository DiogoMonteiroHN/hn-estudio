// Os códigos do motor em frases nossas. O que ele diz vem em inglês: só vai como detalhe.
import { PT, type Chave } from "../../lingua/textos";
import type { ErroDoMotor } from "../../motores/erro";
import type { Aviso } from "./tipos";

type T = (chave: Chave, valores?: Record<string, string | number>) => string;
const PROPRIAS: Record<string, Chave> = { motor_parou: "vt.g.motor_caiu", tem_senha: "vt.g.tem_senha", sem_seleccao: "vt.g.sem_seleccao", formato_desconhecido: "vt.g.formato_desconhecido", motor_nao_abre: "vt.g.motor_nao_abre", grande_de_mais: "vt.g.grande_de_mais", pedido_invalido: "vt.g.pedido_invalido", sem_documento: "vt.g.nada_aberto" };

export function fraseDoErro(t: T, e: Pick<ErroDoMotor, "codigo" | "detalhe">): string {
  const k = PROPRIAS[e.codigo] ?? (`f.erro.${e.codigo}` in PT && e.codigo !== "outro" ? (`f.erro.${e.codigo}` as Chave) : "vt.g.nao_deu");
  return t(k, { detalhe: e.detalhe || e.codigo });
}
export const frasesDosAvisos = (t: T, avisos: Aviso[]) =>
  [...new Set(avisos.map((a) => t((`vt.aviso.${a.codigo}` in PT ? `vt.aviso.${a.codigo}` : "vt.aviso.outro") as Chave, { detalhe: a.detalhe })))];
