// O que os três ecrãs do módulo partilham: frases, erros, a escolha das medidas e o caminho para a Foto e para o Vetor.
import { useCallback } from "react";
import { useLingua } from "../../lingua/lingua";
import { PT, type Chave } from "../../lingua/textos";
import { paraErro, type ErroDoMotor } from "../../motores/erro";
import { useNavegacao } from "../base/navegacao";
import { useMarcaDaPeca, coresDeDestaque } from "../capa/marca";
import { Ic } from "../foto/icones";
import { MEDIDAS } from "../foto/medidas";
import type { Trabalho as TrabalhoDaFoto } from "../foto/tipos";
import { abrirTrabalho as abrirNaFoto, emDia as fotoEmDia, fotoAgora } from "../foto/trabalho";
import type { Trabalho as TrabalhoDoVetor } from "../vetor/tipos";
import { abrirTrabalho as abrirNoVetor, emDia as vetorEmDia, vetorAgora } from "../vetor/trabalho";
import "../foto/foto.css";
import type { AvisoDaMedida } from "./medir";
import type { Aberto, Ferramenta, IdDaMedida, TrabalhoDoConjunto } from "./tipos";

export const DA_FERRAMENTA: Record<Ferramenta, Chave> = { foto: "m.foto", vetor: "m.vetor" };

export function useTextos() {
  const l = useLingua();
  const { t } = l;
  const n = (chave: Chave, quantos: number) => t((quantos === 1 && `${chave}.um` in PT ? `${chave}.um` : chave) as Chave, { n: quantos });
  /** Um código em frase: primeiro as do módulo, depois as da Foto. Sem frase, mostra-se o que o sistema disse. */
  const erro = (e: ErroDoMotor) => {
    if (e.codigo === "texto_a_mais") return t("tam.recusa");
    const k = [`md.e.${e.codigo}`, `f.erro.${e.codigo}`].find((x) => x in PT);
    return k ? t(k as Chave, { detalhe: e.detalhe ?? "" }) : t("md.e.outro", { detalhe: e.detalhe || e.codigo });
  };
  const medida = (id: IdDaMedida) => {
    const m = MEDIDAS.find((x) => x.id === id) as (typeof MEDIDAS)[number];
    return { nome: t(m.nome), numeros: `${m.largura} × ${m.altura}` };
  };
  const dia = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString(l.lingua === "pt" ? "pt-PT" : l.lingua, { day: "numeric", month: "short", year: "numeric" }) : "");
  return { ...l, n, erro, medida, dia };
}

export function fraseDoAviso(t: ReturnType<typeof useTextos>["t"], a: AvisoDaMedida, aberto: Aberto): string {
  const nome = (id: number) => aberto.partes.find((p) => p.id === id)?.nome ?? "?";
  if (a.tipo === "imagem_cortada") return t("md.a.imagem_cortada", { nome: nome(a.id), n: Math.max(1, Math.round(a.parte * 100)) });
  if (a.tipo === "sobrepostos") return t("md.a.sobrepostos", { nome: nome(a.id), outro: nome(a.com) });
  if (a.tipo === "letra_em_falta") return t("md.a.letra_em_falta", { nome: a.letra });
  return t(`md.a.${a.tipo}`, { nome: nome(a.id) });
}

export function EscolherMedidas({ escolhidas, fixa, onMudar }: { escolhidas: IdDaMedida[]; fixa?: IdDaMedida | null; onMudar: (v: IdDaMedida[]) => void }) {
  const { t, medida } = useTextos();
  return (
    <fieldset className="modelos-medidas">
      <legend>{t("md.medidas")}</legend>
      {MEDIDAS.map(({ id }) => (
        <label key={id} className="foto-visto">
          <input type="checkbox" checked={escolhidas.includes(id)} disabled={id === fixa} onChange={(e) => onMudar(e.target.checked ? [...escolhidas, id] : escolhidas.filter((x) => x !== id))} />
          {medida(id).nome} <span className="mut">{medida(id).numeros}</span>
        </label>
      ))}
    </fieldset>
  );
}

export const Miniatura = ({ src, tamanho = 28 }: { src: string | null | undefined; tamanho?: number }) =>
  <span className="modelos-miniatura">{src ? <img src={src} alt="" /> : <Ic n="pixeis" tamanho={tamanho} />}</span>;

/** Abre um trabalho no editor dele, e só muda de ecrã se abrir. Devolve o erro, se não abriu. */
export function useAbrirNoEditor() {
  const nav = useNavegacao();
  return useCallback(async (f: Ferramenta, tr: TrabalhoDoConjunto): Promise<ErroDoMotor | null> => {
    const abriu = f === "foto" ? await abrirNaFoto(tr as unknown as TrabalhoDaFoto) : await abrirNoVetor(tr as unknown as TrabalhoDoVetor);
    if (abriu) nav.ir(f === "foto" ? "fotoEditar" : "vetorEditar");
    // Sem erro, o editor está a abrir ou a gravar outra coisa: tem de se dizer, ou parecia que não se tinha feito nada.
    return abriu ? null : (f === "foto" ? fotoAgora() : vetorAgora()).erro ?? paraErro({ codigo: "editor_ocupado", detalhe: "" });
  }, [nav]);
}

/** O que está no disco é o que se vê: se o trabalho está aberto no editor, grava-se antes de o ler. */
export async function gravarSeAberto(f: Ferramenta, caminho: string) {
  const agora = f === "foto" ? fotoAgora : vetorAgora;
  if (agora().caminho !== caminho) return;
  await (f === "foto" ? fotoEmDia : vetorEmDia)();
  // Sem isto ficava no modelo o que lá estava antes da última mudança, e ninguém dava por isso.
  if (agora().guardado !== "guardado") throw paraErro({ codigo: "por_guardar", detalhe: agora().erro?.detalhe ?? "" });
}

export function useCoresDaMarca(codigo: string | null) {
  const m = useMarcaDaPeca(codigo);
  return m.tipo === "lida" ? coresDeDestaque(m.marca) : [];
}
