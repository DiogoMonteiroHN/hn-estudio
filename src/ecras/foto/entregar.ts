// Entregar a imagem na peça, pelo caminho que os vídeos já usam: exportar, subir para a pasta da peça, passar a «Para aprovar».
// Vive fora dos componentes: uma subida continua quando se sai do ecrã. Se falhar a meio, repete-se só o que faltou.
import { useSyncExternalStore } from "react";
import type { Chave } from "../../lingua/textos";
import { entregarParaAprovar, nomeDeFicheiro, recusarEmTeste } from "../entregar/entrega";
import { hub, ouvirSubidas, type EstadoNoEditor, type ResultadoDaSubida } from "../inicio/hub";
import { eStory, medidaDaPeca, mesmaForma, semForma } from "./medidas";
import { motor, paraErro } from "./motor";
import { textosAMais } from "./textoAMais";
import { anotar, emDia, fotoAgora, versaoDe } from "./trabalho";

export interface EstadoDaEntrega {
  /** De que peça é: pode já se ter aberto outra. */
  peca: { id: string; titulo: string } | null;
  passo: "parado" | "exportar" | "subir" | "aprovar" | "feito";
  /** 0 a 1, enquanto sobe. */
  fraccao: number;
  erro: { chave: Chave; detalhe: string } | null;
}
const PARADO: EstadoDaEntrega = { peca: null, passo: "parado", fraccao: 0, erro: null };
let e = PARADO;
const ouvintes = new Set<() => void>();
const mudar = (m: Partial<EstadoDaEntrega>) => {
  e = { ...e, ...m };
  ouvintes.forEach((f) => f());
};
export const useEntregaDaFoto = () => useSyncExternalStore((f) => (ouvintes.add(f), () => void ouvintes.delete(f)), () => e);
export const aEntregar = (x: EstadoDaEntrega) => x.passo !== "parado" && x.passo !== "feito";
/** Uma entrega acabada já se leu; um erro fica até se ver e fechar, ou até se tentar outra vez. */
export const recomecarEntrega = () => void (e.passo === "feito" && mudar(PARADO));
export const calarEntrega = () => void (!aEntregar(e) && mudar(PARADO));

/** Porque é que a peça já não aceita outra imagem; `null` se aceita. */
export function porqueFechada(estado: EstadoNoEditor): Chave | null {
  if (estado === "aprovado") return "f.ent.aprovada";
  if (estado === "publicado") return "f.ent.publicada";
  if (estado === "cancelado" || estado === "rejeitado") return "f.ent.cancelada";
  return null;
}

/** A medida em que esta imagem se entrega; `null` se a forma dela não é a do destino. */
export function medidaDaEntrega(largura: number, altura: number, destinos: string[]): { largura: number; altura: number } | null {
  if (semForma(destinos)) return { largura, altura };
  const m = medidaDaPeca(destinos);
  if (mesmaForma(largura, altura, m.largura, m.altura)) return { largura: m.largura, altura: m.altura };
  // Um post tanto pode ser 4:5 como quadrado; um story só pode ser um story.
  if (m.id === "post" && !eStory(largura, altura) && mesmaForma(largura, altura, 1, 1)) return { largura: 1080, altura: 1080 };
  return null;
}

class Recusa extends Error {
  chave: Chave;
  constructor(chave: Chave, detalhe = "") {
    super(detalhe);
    this.chave = chave;
  }
}

/** Espera que a entrega em curso acabe: só com o trabalho ainda aberto é que fica escrito nele que se entregou. */
export const entregaAcabada = async () => { while (aEntregar(e)) await new Promise((r) => setTimeout(r, 200)); };

/** O que já subiu e ficou por gravar na peça, para não subir outra vez. Só enquanto o editor está aberto. */
let porGravar: { pecaId: string; versao: string; extensao: string; ficheiro: ResultadoDaSubida["ficheiro"] } | null = null;

/** `comTextoAMais`: quem entrega já viu que há texto que não cabe, e quer assim. */
export async function entregarFoto(extensao: "jpg" | "png", comTextoAMais = false): Promise<void> {
  if (aEntregar(e)) return;
  const aberta = fotoAgora().dados?.peca;
  mudar({ ...PARADO, peca: aberta ? { id: aberta.id, titulo: aberta.titulo } : null, passo: "exportar" });
  try {
    await recusarEmTeste();
    await emDia();
    const { doc, dados, caminho: trabalho } = fotoAgora();
    if (!doc || !dados?.peca || dados.peca.id !== aberta?.id) throw new Recusa("f.erro.sem_documento");
    const { peca, titulo } = dados;
    const medida = medidaDaEntrega(doc.largura, doc.altura, peca.destinos);
    if (!medida) throw new Recusa("f.ent.forma");
    if (!comTextoAMais && textosAMais(doc.camadas).length) throw new Recusa("tam.recusa");
    // O estado de agora: o do ecrã pode ter minutos.
    const { estado } = await hub.estadoDaPeca(peca.id);
    const fechada = porqueFechada(estado);
    if (fechada) throw new Recusa(fechada);
    const { abertura, revisao } = doc;
    const versao = versaoDe(doc);

    let ficheiro: string | null = null;
    if (porGravar?.pecaId === peca.id && porGravar.versao === versao && porGravar.extensao === extensao) {
      mudar({ passo: "subir", fraccao: 1 });
      if (!(await hub.gravarVideo(peca.id, porGravar.ficheiro))) throw new Recusa("f.ent.nao_e_a_arte");
      ficheiro = porGravar.ficheiro.fileName;
      porGravar = null;
    } else if (dados.entrega?.versao === versao && dados.entrega.extensao === extensao && !dados.entrega.paraAprovar) {
      ficheiro = dados.entrega.ficheiro; // já lá está esta mesma imagem: só faltou pedir a aprovação
    } else {
      const caminho = await motor.paraEntregar(titulo, extensao);
      const x = await motor.exportar({ caminho, qualidade: 92, ...medida, sobrepor: true, abertura, revisao });
      mudar({ passo: "subir" });
      const subidaId = `${peca.id}-${Math.random().toString(36).slice(2)}`;
      const parar = await ouvirSubidas((s) => s.subida_id === subidaId && s.total > 0 && mudar({ fraccao: s.enviados / s.total }));
      try {
        const r = await hub.subirParaAPeca({ subidaId, pecaId: peca.id, caminho: x.caminho, tipo: "final", nome: `${nomeDeFicheiro(titulo)}.${extensao}` });
        if (r.erro_ao_gravar) {
          porGravar = { pecaId: peca.id, versao, extensao, ficheiro: r.ficheiro };
          throw new Recusa("f.ent.por_gravar", r.erro_ao_gravar);
        }
        // A peça já tinha um vídeo: a imagem ficou na pasta, mas o que se aprovava continuava a ser o vídeo.
        if (!r.passou_a_arte_da_peca) throw new Recusa("f.ent.nao_e_a_arte");
        ficheiro = r.ficheiro.fileName;
      } finally {
        parar();
      }
    }
    // Se entretanto se abriu outro trabalho, a nota não é para ele.
    const lembrar = async (paraAprovar: boolean) => {
      if (fotoAgora().caminho === trabalho) await anotar({ entrega: { versao, extensao, ficheiro: ficheiro ?? "", em: new Date().toISOString(), paraAprovar } }).catch(() => undefined);
    };
    await lembrar(false);
    mudar({ passo: "aprovar" });
    if (estado !== "para_aprovar") await entregarParaAprovar(peca.id);
    await lembrar(true);
    mudar({ passo: "feito" });
  } catch (x) {
    const { codigo, detalhe } = paraErro(x);
    const erro = x instanceof Recusa ? { chave: x.chave, detalhe: x.message } : codigo === "mudou_entretanto" ? { chave: "f.ent.mudou" as Chave, detalhe: "" } : { chave: "f.ent.falhou" as Chave, detalhe };
    mudar({ passo: "parado", fraccao: 0, erro });
  }
}
