// Conferir antes de desmontar (Filmar) e verificação final (Entregar). Só funções puras, sem IA nem custo.
import type { Clip, Projecto } from "../corte/projecto";
import { oQueSeVe } from "../camaras/camaras.ts";
import type { ListaDePlanos } from "../claquete/tipos";
import type { EstadoDoBruto } from "./api";
import { faltaDizer, type Ficha } from "./objectivos.ts";
import { jaSePergunta, juizo } from "./visto.ts";

/** Um take com menos do que isto seguido e nítido não dá para montar. */
export const BOM_MINIMO_MS = 1500;

export interface PlanoConferido {
  cena: string;
  plano: number;
  descricao: string;
  /** `por_ver`: há vídeo mas ainda não se mediu. `por_importar`: gravado, falta passar o cartão. */
  estado: "falta" | "por_importar" | "por_ver" | "mau" | "bom";
  /** Vídeos deste plano, do take mais recente para o mais antigo. */
  brutos: string[];
}

const mau = (e: EstadoDoBruto) => e.maior_bom_ms !== null && e.maior_bom_ms < BOM_MINIMO_MS;

/** Como está cada plano da lista. `medidos`: caminho do vídeo → medidas (ou o motivo por que não se leu). */
export function conferirLista(lista: ListaDePlanos, medidos: Record<string, EstadoDoBruto | string>): PlanoConferido[] {
  return lista.cenas.flatMap((c) =>
    c.planos.map((p) => {
      const brutos = [...p.takes].sort((a, b) => b.numero - a.numero).flatMap((t) => (t.bruto ? [t.bruto] : []));
      const feitos = brutos.map((b) => medidos[b]);
      const estado: PlanoConferido["estado"] =
        brutos.length === 0
          ? p.takes.some((t) => t.gravado_em !== null) ? "por_importar" : "falta"
          : feitos.some((e) => e && typeof e !== "string" && e.maior_bom_ms !== null && !mau(e))
            ? "bom" // basta um take que se aproveite
            : feitos.some((e) => !e || (typeof e !== "string" && e.maior_bom_ms === null))
              ? "por_ver"
              : "mau";
      return { cena: c.titulo, plano: p.numero, descricao: p.descricao, estado, brutos };
    }),
  );
}

const planos = (n: number) => (n === 1 ? "1 plano" : `${n} planos`);

/** A frase de cima: pode-se desmontar? */
export function podeDesmontar(v: PlanoConferido[]): { sim: boolean; titulo: string; texto: string } {
  const n = (e: PlanoConferido["estado"]) => v.filter((x) => x.estado === e).length;
  const [falta, maus, importar, ver] = [n("falta"), n("mau"), n("por_importar"), n("por_ver")];
  if (falta > 0) return { sim: false, titulo: `Ainda não desmontes: ${falta === 1 ? "falta" : "faltam"} ${planos(falta)}`, texto: "Filma o que falta com a luz ainda montada." };
  if (maus > 0) return { sim: false, titulo: `Ainda não desmontes: ${planos(maus)} não se ${maus === 1 ? "aproveita" : "aproveitam"}`, texto: "Está tudo desfocado, tremido ou preto. Repete antes de arrumar." };
  if (importar > 0) return { sim: false, titulo: `${importar === 1 ? "Falta" : "Faltam"} ${planos(importar)} do cartão`, texto: "Já gravaste, mas ainda não passaste os vídeos para aqui." };
  if (ver > 0) return { sim: false, titulo: `Por conferir: ${planos(ver)}`, texto: "O editor mede o foco neste computador, sem custo." };
  return { sim: true, titulo: "Já podes desmontar", texto: "Todos os planos têm um take nítido. A cor e o gesto, confirma-os tu." };
}

/** O que se diz do tremor depois de medir os planos. Um que não se mediu não conta como firme. */
export function avisosDoTremor({ aTremer, porMedir, erro }: { aTremer: number; porMedir: number; erro?: string }): string[] {
  const v: string[] = [];
  if (aTremer > 0) v.push(aTremer === 1 ? "1 plano ainda treme: não percebi como a câmara mexeu. Vê se vale a pena trocá-lo" : `${aTremer} planos ainda tremem: não percebi como a câmara mexeu. Vê se vale a pena trocá-los`);
  if (erro) v.push(`Não consegui medir se os planos tremem: vê-os tu. ${erro.replace(/\.$/, "")}`);
  else if (porMedir > 0) v.push(porMedir === 1 ? "Não consegui medir se 1 plano treme: vê-o tu" : `Não consegui medir se ${porMedir} planos tremem: vê-os tu`);
  return v;
}

// ── Verificação final ──

export interface Ponto {
  ok: boolean;
  texto: string;
  /** Onde está no vídeo montado, em ms. */
  aos_ms?: number;
}

const seg = (ms: number) => `${(ms / 1000).toFixed(1).replace(".", ",")} s`;

/** O que há a confirmar no vídeo montado. O que já se confirma no «Verificar» (duração, zonas tapadas) não se repete aqui. */
export function verificacaoFinal(p: Projecto, ficha: Pick<Ficha, "conferir" | "precisa" | "ver_no_fim">): Ponto[] {
  const clips: Clip[] = p.linha_do_tempo.faixas.filter((f) => f.tipo === "video").flatMap((f) => f.clips);
  const seVe = clips.map((c) => oQueSeVe(p, c));
  if (clips.length === 0) return [];
  const v: Ponto[] = [];
  /** Os problemas ou, se não houver nenhum, a frase que diz que está bem. */
  const conferir = (maus: Ponto[], bom: string) => v.push(...(maus.length > 0 ? maus : [{ ok: true, texto: bom }]));
  const noVideo = (c: Clip, ms: number) => c.posicao_ms + Math.max(0, ms - c.entrada_ms) / c.velocidade;

  const j = juizo(p, ficha);
  if (j?.estado === "nao_visto") v.push({ ok: false, texto: j.porque ? `${j.titulo}: ${j.porque[0].toLocaleLowerCase("pt-PT")}${j.porque.slice(1)}` : j.titulo });
  if (j && (j.estado !== "nao_visto" || j.porDecidir.length > 0)) conferir(j.porDecidir.map((x) => ({ ok: false, texto: `Falta decidir: ${x.d.o_que}`, aos_ms: x.aos_ms })), "A IA viu o vídeo acabado e não há nada por decidir");

  const perguntas = p.ia.decisoes.filter((d) => d.estado === "pergunta").length;
  conferir(
    perguntas > 0 ? [{ ok: false, texto: perguntas === 1 ? "Falta responder a 1 pergunta da IA" : `Falta responder a ${perguntas} perguntas da IA` }] : [],
    "Não há perguntas da IA por responder",
  );

  const vistos = new Set(p.ia.planos.map((x) => x.bruto_id));
  const porVer = new Set(seVe.map((c) => c.bruto_id).filter((id) => !vistos.has(id))).size;
  if (porVer > 0) {
    v.push({ ok: false, texto: `A IA não viu ${porVer === 1 ? "1 dos vídeos usados" : `${porVer} dos vídeos usados`}: confirma tu o foco e as marcas` });
  }

  // Cada plano visto que aparece no vídeo, só com a parte que se vê.
  const usados = seVe.flatMap((c) =>
    p.ia.planos
      .filter((x) => x.bruto_id === c.bruto_id)
      .map((x) => ({ x, c, i: Math.max(x.inicio_ms, c.entrada_ms), f: Math.min(x.fim_ms, c.saida_ms) }))
      .filter((u) => u.f - u.i > 200),
  );
  if (usados.length > 0) {
    // Com um defeito já dito em cima (ou aceite), não se diz por baixo que está tudo bem.
    let jaDito = (j?.porDecidir.length ?? 0) > 0;
    const daImagem = usados.flatMap(({ x, c, i, f }) => {
      const maus = x.desfocado.map((d) => ({ i: Math.max(d.inicio_ms, i), f: Math.min(d.fim_ms, f) })).filter((d) => d.f > d.i);
      const ms = maus.reduce((s, d) => s + d.f - d.i, 0);
      if (x.assunto_desfocado) return [{ ok: false, texto: `«${x.descricao}»: o que interessa está desfocado`, aos_ms: noVideo(c, i) }];
      const prepara = (x.preparacao ?? []).map((d) => ({ i: Math.max(d.inicio_ms, i), f: Math.min(d.fim_ms, f) })).filter((d) => d.f - d.i >= 400);
      if (prepara.length > 0) return [{ ok: false, texto: `«${x.descricao}»: ainda se vê a preparar a filmagem`, aos_ms: noVideo(c, prepara[0].i) }];
      if (ms >= 400) return [{ ok: false, texto: `«${x.descricao}»: ${seg(ms)} desfocados ou tremidos`, aos_ms: noVideo(c, maus[0].i) }];
      // O que a IA só deixava usar à falta de melhor, e ficou a ocupar a maior parte do plano.
      const fraco = (x.fraco ?? []).reduce((s, d) => s + Math.max(0, Math.min(d.fim_ms, f) - Math.max(d.inicio_ms, i)), 0);
      if (2 * fraco < f - i) return [];
      if (jaSePergunta(p, c.id)) {
        jaDito = true;
        return [];
      }
      return [{ ok: false, texto: `«${x.descricao}»: a IA não o achou bem filmado`, aos_ms: noVideo(c, i) }];
    });
    if (daImagem.length > 0 || !jaDito) conferir(daImagem, "Nada desfocado nem a preparar a filmagem no que a IA viu");
    const marcas = new Map<string, Ponto>();
    for (const { x, c, i } of usados) {
      for (const m of x.marcas_de_outros) if (!marcas.has(m)) marcas.set(m, { ok: false, texto: `Lê-se «${m}»`, aos_ms: noVideo(c, i) });
    }
    conferir([...marcas.values()], "Não se lê nenhuma marca de outros no que a IA viu");
    const preto = usados.find((u) => u.x.etiquetas.includes("preto"));
    if (preto) v.push({ ok: false, texto: "Há imagem preta no vídeo", aos_ms: noVideo(preto.c, preto.i) });
  }

  // Só com os tempos do Scribe: os do whisper não chegam para isto. 60 ms é a folga de uma consoante. Num silêncio não há palavra nenhuma,
  // diga o Scribe o que disser: a primeira a seguir a uma pausa comprida traz às vezes 0,3 s dela.
  const fiaveis = new Map(p.corte.transcricoes.filter((t) => t.motor.startsWith("ElevenLabs Scribe") && t.palavras.length > 0).map((t) => [t.bruto_id, t]));
  if (clips.some((c) => fiaveis.has(c.bruto_id))) {
    conferir(
      clips.flatMap((c, k) =>
        [c.entrada_ms, c.saida_ms].flatMap((ms) => {
          // Onde o ficheiro segue de um clip para o outro não há corte nenhum no que se ouve, tenha um plano por cima ou não.
          const [antes, depois] = ms === c.saida_ms ? [c, clips[k + 1]] : [clips[k - 1], c];
          if (antes && depois && antes.bruto_id === depois.bruto_id && antes.saida_ms === depois.entrada_ms) return [];
          const t = fiaveis.get(c.bruto_id);
          if (t?.silencios_ms?.some(([i, f]) => ms >= i && ms <= f)) return [];
          const w = t?.palavras.find((x) => ms > x.inicio_ms + 60 && ms < x.fim_ms - 60);
          return w ? [{ ok: false, texto: `Um corte apanha a palavra «${w.texto}» a meio`, aos_ms: noVideo(c, ms) }] : [];
        }),
      ),
      "Nenhuma palavra cortada a meio",
    );
  }
  if (ficha.precisa.length > 0) {
    conferir(faltaDizer(p, ficha).map((x) => ({ ok: false, texto: `Não encontrei ${x}, dito ou escrito no vídeo` })), "O que é preciso dizer está dito ou escrito");
  }
  // O que o editor não sabe confirmar sozinho, conforme o objectivo do vídeo.
  v.push(...ficha.conferir.map((texto) => ({ ok: false, texto })));
  return v;
}
