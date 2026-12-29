// Os erros dos motores à parte (a Foto e o Vetor): um código, que cada ecrã diz na língua de quem está a usar, e o que o
// sistema respondeu.
export class ErroDoMotor extends Error {
  codigo: string;
  detalhe: string;
  constructor(codigo: string, detalhe: string) {
    super(detalhe || codigo);
    this.codigo = codigo;
    this.detalhe = detalhe;
  }
}
export function paraErro(e: unknown): ErroDoMotor {
  if (e instanceof ErroDoMotor) return e;
  const o = e as { codigo?: unknown; detalhe?: unknown } | null;
  if (o && typeof o === "object" && typeof o.codigo === "string") return new ErroDoMotor(o.codigo, String(o.detalhe ?? ""));
  return new ErroDoMotor("outro", e instanceof Error ? e.message : String(e));
}
