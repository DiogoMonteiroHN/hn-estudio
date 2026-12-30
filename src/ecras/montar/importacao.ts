// O que está a ser importado, por projecto: continua quando se sai do painel ou se troca de peça (o painel desmonta-se).
import { useSyncExternalStore } from "react";
import { listen } from "@tauri-apps/api/event";
import { brutosImportar } from "../corte/api";
import { cadenciaAoImportar } from "../corte/cadencia";
import { alterarProjecto, type Projecto } from "../corte/projecto";
import { jaNoProjecto } from "../ia/juntar";
import { quantoFalta } from "../inicio/hub";
import { procurarNumaPasta } from "./ligados";

export interface Importacao {
  aLer: { total: number; prontos: number; fraccao: number; nome: string; falta: string | null } | null;
  erros: { caminho: string; erro: string }[];
  avisos: { caminho: string; aviso: string }[];
  /** Pelo menos um dos últimos está numa pasta da rede (NAS). */
  naRede: boolean;
}
interface Progresso {
  pedido: string;
  prontos: number;
  total: number;
  fraccao: number;
  nome: string;
  segundos_restantes: number | null;
}

const PARADA: Importacao = { aLer: null, erros: [], avisos: [], naRede: false };
const importacoes = new Map<string, Importacao>();
const ouvintes = new Set<() => void>();
const ver = (id: string) => importacoes.get(id) ?? PARADA;
function mudar(id: string, m: Partial<Importacao>) {
  importacoes.set(id, { ...ver(id), ...m });
  ouvintes.forEach((f) => f());
}
const ouvir = (f: () => void) => {
  ouvintes.add(f);
  return () => void ouvintes.delete(f);
};
/** Enquanto lê uns, não aceita outros. */
export const aImportar = (id: string) => !!ver(id).aLer;
export const useImportacao = (id: string) => useSyncExternalStore(ouvir, () => ver(id));

export async function importarBrutos(projecto: Projecto, caminho: string, lista: string[]) {
  const { id } = projecto;
  if (ver(id).aLer || lista.length === 0) return;
  mudar(id, { ...PARADA, aLer: { total: lista.length, prontos: 0, fraccao: 0, nome: "", falta: null } });
  const pedido = crypto.randomUUID();
  let parar: (() => void) | undefined;
  try {
    parar = await listen<Progresso>("importar-progresso", ({ payload: x }) => {
      const antes = ver(id).aLer;
      if (x.pedido !== pedido || !antes) return;
      // São três ao mesmo tempo: um aviso pode chegar depois do seguinte, e a barra não anda para trás.
      mudar(id, {
        aLer: { total: x.total, prontos: Math.max(antes.prontos, x.prontos), fraccao: Math.max(antes.fraccao, x.fraccao), nome: x.nome, falta: quantoFalta(x.segundos_restantes) },
      });
    });
    // Com o id da peça, a F2 avisa quando o QR da claquete é de outra peça (e não preenche a cena).
    const r = await brutosImportar(lista, projecto.peca.id_hub, pedido);
    const novos = r.flatMap((i) => (i.bruto ? [i.bruto] : []));
    // Pelo ficheiro: se entretanto se saiu ou se trocou de peça, os brutos entram à mesma no projecto certo.
    let repetidos: typeof novos = [];
    let deOutraData: typeof novos = [];
    if (novos.length) {
      const depois = await alterarProjecto(caminho, id, (p) => {
        repetidos = novos.filter((n) => !p.brutos.some((b) => b.id === n.id) && jaNoProjecto(p, n));
        return cadenciaAoImportar({ ...p, brutos: [...p.brutos, ...novos.filter((n) => !p.brutos.some((b) => b.id === n.id) && !repetidos.includes(n))] });
      });
      // Importar outra vez um que mudou de sítio é dizer onde ele está.
      const r = depois && repetidos.length > 0 ? await procurarNumaPasta(depois, caminho, repetidos[0].original.caminho.replace(/[\\/][^\\/]*$/, "")) : null;
      // Não se teve a certeza de que é o mesmo (o gravador volta a ZOOM0001.WAV em cada cartão): fica ao lado do que falta, e quem edita escolhe.
      const falta = (b: typeof novos[number]) => r?.fontes.some((f) => f.bruto_id === (depois && jaNoProjecto(depois, b))?.id && f.de !== "original");
      deOutraData = repetidos.filter(falta);
      if (deOutraData.length > 0) await alterarProjecto(caminho, id, (p) => ({ ...p, brutos: [...p.brutos, ...deOutraData.filter((n) => !p.brutos.some((b) => b.id === n.id))] }));
    }
    mudar(id, {
      erros: r.flatMap((i) => (i.erro ? [{ caminho: i.caminho, erro: i.erro }] : [])),
      avisos: r.flatMap((i) => {
        const b = i.bruto;
        const aviso = !b || !repetidos.includes(b) ? i.aviso : deOutraData.includes(b) ? "parece o que falta nesta peça, mas tem outra data: entrou como um ficheiro novo." : "já está nesta peça.";
        return aviso ? [{ caminho: i.caminho, aviso }] : [];
      }),
      naRede: r.some((i) => i.bruto && i.na_rede),
    });
  } catch (e) {
    mudar(id, { erros: [{ caminho: "", erro: String(e) }] });
  } finally {
    parar?.();
    mudar(id, { aLer: null });
  }
}
