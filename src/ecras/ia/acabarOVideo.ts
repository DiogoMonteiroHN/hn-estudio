// Do vídeo montado ao vídeo acabado, no mesmo clique: o acabamento, os planos por cima de quem fala, a parte que se vê de cada plano, os planos
// firmes, a cor igual, as transições e os movimentos, os cortes a meio da fala, o título e os nomes, as frases, o cartão da marca
// no fim e, num vídeo de publicidade, os sons próprios e a música a entrar com a gama. Cada coisa é um passo do «Desfazer», e nada passa por
// cima do que o Davi escolheu. Só se pagam as transições, que com a luz de publicidade não há (o vídeo abre na textura, os cortes são secos e a
// câmara anda devagar, `publicidade.ts`), e a IA a ver o vídeo no fim, nos objectivos que o pedem (`verECorrigir.ts`). O que falhar fica por
// fazer e diz-se: a montagem já está feita.
import { invoke } from "@tauri-apps/api/core";
import { coresDeDestaque, lerMarca } from "../capa/marca";
import { clipsDeVideo } from "../corte/edicao";
import { edicaoDe } from "../corte/edicaoDoProjecto";
import { alterarProjecto, type Projecto } from "../corte/projecto";
import { imagemDoPlano } from "../camaras/camaras";
import { acabamentoAoMontar, comAcertosNosLivres, ePublicidade, planoAIgualar, type Acerto } from "../imagem/acabamento";
import { fechoPorTocar } from "../motion/fecho";
import { desenharEGuardar, guardarElemento, logoDoFecho, porDesenhar, type DaMarca } from "../motion/Motion";
import { comFrasesDaIa } from "../motion/pecas";
import { desenharPecas } from "../motion/PecasEntrePartes";
import { ritmoMomentos } from "../ritmo/api";
import { entrarComAMusica, guardarContagem } from "../ritmo/contar";
import { comMomentosNovos, QUAIS } from "../ritmo/momentos";
import { propostaPara } from "../ritmo/objectivos";
import { contadas, musicaDe } from "../ritmo/ritmo";
import { acabarOsPlanos } from "./acabarOsPlanos";
import { iaPassagens, iaPorCima, iaRecortar, iaSaltos } from "./api";
import { comNomes, comPartes, comTitulo, oQueDizOFecho, quantasSeVeem } from "./doObjectivo";
import { comRecortes, comSaltos } from "./enquadrarPlanos";
import { fichaDe } from "./fichas";
import { faltaDizer, type Ficha } from "./objectivos";
import { comEscolhas, comPostos } from "./passagens";
import { alguemExplica, clipQueAbre, comAbertura, comCamaraLenta, comProdutos, podeAbrirNaTextura, semAsDaIa, semCamaraLenta, temAbertura, type Abertura } from "./publicidade";
import { verOAcabado } from "./verOAcabado";

export interface Acabar {
  id: string;
  caminho: string;
  /** Sem ela não se escolhem transições nem movimentos. */
  comIa: boolean;
  /** A primeira montagem desta peça: só então se põe um acabamento onde não há nenhum, porque «Nenhum» não fica escrito em lado nenhum. */
  primeira: boolean;
  parou?: () => boolean;
  /** O que se está a fazer agora, para o ecrã. */
  dizer?: (texto: string) => void;
  /** Só os planos que entraram depois de a IA ver o vídeo: não se paga nada, nem se volta a ver. */
  outraVez?: boolean;
}

/** `feito` e `avisos`: frases sem ponto final. `custou`: em dólares. `notam`: em quantos planos o branco ainda se vê de outra cor. */
export async function acabarOVideo(a: Acabar): Promise<{ feito: string[]; avisos: string[]; custou: number; notam: number }> {
  const { id, caminho } = a;
  const feito: string[] = [];
  const avisos: string[] = [];
  let notam = 0;
  let custou = 0;
  const { editar, mudarCorte, encaixar, transformar } = edicaoDe(caminho, id);
  const deAgora = async () => {
    const p = await alterarProjecto(caminho, id, (x) => x);
    if (!p) throw new Error("o ficheiro já é de outra peça");
    return p;
  };
  /** Um passo de cada vez; um que falhe não leva os outros. */
  const passo = async (dizer: string, falhou: string, f: () => Promise<void>) => {
    if (a.parou?.()) return;
    a.dizer?.(dizer);
    await f().catch((e) => avisos.push(`${falhou}: ${(e instanceof Error ? e.message : String(e)).replace(/\.$/, "")}`));
  };

  const inicio = await deAgora();
  const ficha = fichaDe(inicio.objectivo.codigo);
  if (clipsDeVideo(inicio).length === 0) return { feito, avisos, custou, notam };
  // Primeiro, porque decide como se faz o resto.
  const acabamento = ficha.acabamento === "publicidade" && alguemExplica(inicio) ? "discreto" : ficha.acabamento;
  if (acabamentoAoMontar(inicio, acabamento, a.primeira) !== inicio) {
    await passo("A dar o acabamento", "O acabamento ficou por pôr", () => editar("Acabamento do vídeo", (q) => acabamentoAoMontar(q, acabamento, a.primeira)).then(() => undefined));
  }
  const agora = await deAgora();
  const publicidade = ePublicidade(agora);
  if (!publicidade && semCamaraLenta(agora) !== agora) await editar("Tirar a câmara da montagem de antes", semCamaraLenta);
  // A montagem guardou o recorte que abria a de antes; num vídeo que já não é de publicidade, não abre com ele.
  if (!publicidade && !a.outraVez && clipQueAbre(agora) && podeAbrirNaTextura(agora)) {
    await passo("A abrir com o primeiro plano", "O vídeo ainda abre no pormenor da textura", () => mudarCorte("Abrir com o primeiro plano", (q) => comAbertura(q, null)).then(() => undefined));
  }
  // Antes da textura, do tremor e da câmara: tudo isso se mede na parte que se vê.
  const enquadrados = new Set<string>();
  const enquadrar = () =>
    passo("A enquadrar cada plano", "Não enquadrei os planos pelo que interessa", async () => {
      const escolhidos = await iaRecortar(await deAgora());
      if (escolhidos.length === 0) return;
      await editar("Enquadrar cada plano", (q) => comRecortes(q, escolhidos));
      escolhidos.forEach((x) => (x.recorte ? enquadrados.add(x.clip_id) : enquadrados.delete(x.clip_id)));
    });
  await enquadrar();
  // Antes do resto: é um plano a mais, e a estabilização, a cor, a luz e as batidas da música também são para ele.
  // Na segunda passagem fica a que lá está: a que a IA mandou tirar não volta.
  if (publicidade && !a.outraVez) {
    const falhou = clipQueAbre(agora) ? "O vídeo abre no pormenor que já tinha: não procurei outro" : "O vídeo abre com o primeiro plano, sem o pormenor da textura";
    await passo("A procurar a textura para abrir o vídeo", falhou, async () => {
      const p = await deAgora();
      if (!podeAbrirNaTextura(p)) return;
      const { decisao, falta } = await invoke<Abertura>("imagem_abertura", { projecto: p });
      if (falta) avisos.push(falta);
      if (!decisao && !temAbertura(p)) return;
      const corte = (q: Projecto) => JSON.stringify([q.linha_do_tempo, q.corte.sugestoes, q.ia.decisoes]);
      let serviu = true;
      await mudarCorte("Abrir na textura", (q) => {
        serviu = corte(q) === corte(p);
        return serviu ? comAbertura(q, decisao) : q;
      });
      if (!serviu) avisos.push("Mudaste o vídeo enquanto se procurava a textura para abrir, e ficou o que fizeste");
      else if (decisao) feito.push("Abri o vídeo na textura do produto");
    });
  }
  // Se a música ainda não se tinha contado, os cortes vão às batidas já: o resto põe-se em cima deles.
  const musica = musicaDe(agora);
  if (musica && !contadas(agora)) {
    await passo("A contar as batidas da música", "Não contei as batidas da música", async () => {
      if (await guardarContagem(caminho, id, musica.caminho, false)) await encaixar("Cortes com a música", false, (q) => ({ ...q, ritmo: { ...q.ritmo, encaixar: true } }));
    });
  }

  // Com os cortes já nas batidas, que é quando se sabe onde a fala acaba; e antes de se medirem os planos que se vêem.
  if ((await deAgora()).ia.decisoes.some((d) => d.area === "por_cima" && d.estado === "proposta")) {
    let postos = 0;
    await passo("A pôr planos por cima de quem fala", "Os planos por cima de quem fala ficaram por pôr", async () => {
      let faltas: string[] = [];
      await transformar("Pôr planos por cima de quem fala", async (q) => {
        const x = await iaPorCima(q);
        [postos, faltas] = [x.postos, x.avisos];
        return comPostos(q, x);
      });
      if (postos > 0) feito.push(`Pus ${plural(postos, "plano", "planos")} por cima de quem fala`);
      avisos.push(...faltas);
    });
    if (postos > 0) await enquadrar();
  }
  if (enquadrados.size > 0) feito.push(`Enquadrei ${plural(enquadrados.size, "plano", "planos")} pelo que interessa`);

  if (a.parou?.()) return { feito, avisos, custou, notam };
  a.dizer?.("A tirar o tremor dos planos");
  const planos = await acabarOsPlanos(id, caminho, a.parou);
  feito.push(...planos.feito);
  avisos.push(...planos.avisos);
  // Onde a IA vê o vídeo no fim, o tremor diz-se lá, plano a plano e com o momento.
  if (!ficha.ver_no_fim) avisos.push(...planos.tremor);

  if (ficha.cor_igual) {
    await passo("A pôr a cor igual em todos os planos", "A cor ficou como foi filmada", async () => {
      const x = await igualarCores(await deAgora(), editar);
      const { n } = x;
      notam = x.notam;
      if (n > 0) feito.push(n === 1 ? "Acertei a cor de 1 plano pela dos outros" : `Acertei a cor de ${n} planos, para ficarem iguais`);
    });
  }
  if (publicidade) {
    await passo("A pôr a luz e a câmara em cada plano", "A luz ficou ao meio da imagem, sem procurar o produto", async () => {
      const p = await deAgora();
      // O recorte que abre o vídeo já traz o sítio da luz e a câmara dele; e um plano por cima fica com a luz ao meio, igual nos lados todos.
      const clips = clipsDeVideo(p).filter((c) => c.id !== clipQueAbre(p) && !c.por_cima);
      const planos = clips.flatMap((c) => {
        const x = imagemDoPlano(p, c);
        const bruto = p.brutos.find((b) => b.id === x.bruto_id);
        return bruto ? [{ c, plano: [bruto, x.entrada_ms, x.saida_ms] }] : [];
      });
      // Sem saber onde está o produto, a luz fica ao meio, e a câmara anda na mesma.
      let erro: unknown = null;
      const caixas = await invoke<([number, number, number, number] | null)[]>("imagem_produto", { planos: planos.map((x) => x.plano) }).catch((e) => { erro = e; return []; });
      await editar("Luz e câmara de publicidade", (q) => comCamaraLenta(comProdutos(semAsDaIa(q), planos.map((x) => x.c), caixas)));
      if (erro) throw erro;
      feito.push("Pus a luz no produto e a câmara a andar devagar");
    });
  } else if (a.comIa && !a.outraVez) {
    await passo("A escolher as transições e os movimentos", "As transições ficaram por escolher", async () => {
      const p = await deAgora();
      const r = await iaPassagens(p);
      custou += r.custou;
      const novo = r.projecto;
      if (!novo) return;
      let serviu = true;
      await editar("Escolher transições e movimentos", (q) => {
        const x = comEscolhas(q, p, novo);
        serviu = x !== null;
        return x ?? q;
      });
      if (!serviu) avisos.push("Mudaste o vídeo enquanto a IA escolhia as transições, e ficou o que fizeste");
      else if (r.transicoes + r.movimentos > 0) feito.push([r.transicoes && plural(r.transicoes, "transição", "transições"), r.movimentos && plural(r.movimentos, "movimento", "movimentos")].filter(Boolean).join(" e "));
    });
  }
  // Depois dos movimentos: só nos planos que ficaram livres.
  if (!publicidade && ficha.saltos) {
    await passo("A disfarçar os cortes a meio da fala", "Os cortes a meio da fala ficaram como estavam", async () => {
      const r = await iaSaltos(await deAgora());
      if (r.planos.length === 0) return;
      await editar("Disfarçar os cortes a meio da fala", (q) => comSaltos(q, r));
      feito.push(`Disfarcei ${plural(r.cortes, "corte", "cortes")} a meio da fala`);
    });
  }
  if (a.comIa && !publicidade) {
    await passo("A escrever o título e os nomes", "O título e os nomes ficaram por pôr", async () => {
      let postas: "capitulo" | "passo" | null = null;
      let titulo = false;
      await editar("Título, nomes e partes", (q) => {
        const x = a.outraVez ? q : comTitulo(q);
        titulo = x !== q;
        const partes = comPartes(comNomes(x, () => crypto.randomUUID()), () => crypto.randomUUID());
        postas = partes.postas as typeof postas;
        return partes.projecto;
      });
      const p = await deAgora();
      const m = await daMarca(p);
      // Já: ligado por desenhar, não deixava exportar.
      const chave = porDesenhar("abertura", p.motion.abertura, p, m);
      if (chave) await guardarElemento("abertura", p.motion.abertura, chave, p, m, caminho);
      await desenharPecas(p, m, caminho);
      if (titulo) feito.push(`O título «${p.motion.abertura.texto.replaceAll("*", "")}»`);
      const nomes = quantasSeVeem(p, "nome");
      if (nomes > 0) feito.push(nomes === 1 ? "O nome de quem fala" : "Os nomes de quem fala");
      if (postas) feito.push(postas === "capitulo" ? plural(quantasSeVeem(p, "capitulo"), "capítulo", "capítulos") : plural(quantasSeVeem(p, "passo"), "passo com nome", "passos com nome"));
    });
  }
  if (ficha.frases) {
    await passo("A escrever as frases", "As frases ficaram por pôr", async () => {
      let n = 0;
      await editar("Pôr as frases", (q) => {
        const x = comFrasesDaIa(q, () => crypto.randomUUID());
        n = (x.motion.pecas ?? []).filter((y) => y.tipo === "frase" && y.por === "ia").length;
        return x;
      });
      if (n > 0) feito.push(plural(n, "frase", "frases"));
      const p = await deAgora();
      await desenharPecas(p, await daMarca(p), caminho);
    });
  }
  // Um aviso acaba com o cartão só se houver o que lá escrever: quando é e a quem se liga.
  if (ficha.acaba_com_marca || oQueDizOFecho(await deAgora(), ficha)) {
    await passo("A pôr a marca no fim", "O cartão da marca ficou por pôr", async () => {
      const p = await deAgora();
      const falta = await porFecho(p, ficha, caminho, editar);
      if (falta === null) feito.push("O cartão da marca no fim");
      else if (falta) avisos.push(falta);
    });
  }
  // Depois do cartão: é aí que se sabe quando entra o logótipo, e quando o vídeo acaba.
  if (publicidade) {
    if (musica) {
      await passo("A pôr a gama a entrar com a música", "A música ficou a começar onde estava", async () => {
        const { comeco } = await entrarComAMusica(caminho, id, { transformar }, false);
        if (comeco && comeco.cai_em !== "principio") feito.push(comeco.cai_em === "gama" ? "A gama entra quando a música entra com força" : "O logótipo entra quando a música entra com força");
      });
    }
    await passo("A pôr os sons próprios", "Os sons próprios ficaram por pôr", async () => {
      await editar("Sons próprios e fecho da música", comMomentosNovos);
      const p = await deAgora();
      const onde = await ritmoMomentos(p);
      const soam = QUAIS.filter((x) => p.som.momentos?.[x.id].ligado && onde[x.id].ms !== null).map((x) => x.lista);
      if (soam.length > 0) feito.push(`Som próprio ${soam.join(", ").replace(/, ([^,]*)$/, " e $1")}`);
      if (p.som.momentos?.fecho_da_musica && onde.fecho_da_musica.ms !== null) feito.push("A música acaba no logótipo");
    });
  }
  else if (musica) {
    await passo("A acabar a música com o vídeo", "A música ficou a começar onde estava", async () => {
      const { comeco } = await entrarComAMusica(caminho, id, { transformar }, false);
      if (comeco?.cai_em === "fim") feito.push("A música dá o último golpe no fim do vídeo");
    });
  }
  if (!a.outraVez) {
    const p = await deAgora();
    if (!musicaDe(p) && !alguemExplica(p)) avisos.push("O vídeo não tem música: escolhe uma em «Estilo e música»");
    const falta = faltaDizer(p, ficha);
    if (falta.length > 0) avisos.push(`Não se ouve nem se lê ${falta.join(", ").replace(/, ([^,]*)$/, " nem $1")}: escreve-o no título ou no cartão do fim`);
  }
  // O último passo de todos: o que se acrescentar ao clique entra antes, para a IA o ver.
  if (ficha.ver_no_fim && !a.outraVez) {
    const fim = await verOAcabado(a, async () => {
      const outra = await acabarOVideo({ ...a, primeira: false, outraVez: true });
      notam = outra.notam;
      return outra;
    }).catch((e) => ({ feito: [], avisos: [`A IA não viu o vídeo acabado: ${String(e)}`], custou: 0 }));
    feito.push(...fim.feito);
    avisos.push(...fim.avisos.filter((x) => !avisos.includes(x)));
    custou += fim.custou;
  }
  // Só agora: os planos ainda mudam depois de a IA ver o vídeo, e com eles a cor e os passos.
  if (notam > 0 && !a.outraVez) {
    avisos.push(`O branco ${publicidade ? "da embalagem " : ""}ainda se vê de outra cor em ${notam === 1 ? "1 plano" : `${notam} planos`}: vê-o no separador Cor`);
  }
  if (a.comIa && !publicidade && !a.outraVez) {
    const { porConfirmar } = comPartes(await deAgora(), () => crypto.randomUUID());
    if (porConfirmar > 0) avisos.push(`Há ${porConfirmar} ${porConfirmar === 1 ? "nome de passo à espera que o confirmes" : "nomes de passos à espera que os confirmes"}, em «Texto»: só os vi, ninguém os disse`);
  }
  return { feito, avisos, custou, notam };
}

/** Escurece, lê-se e apaga-se: o logótipo vê-se inteiro 1,3 s. Mais do que isto e quem vê já passou ao vídeo seguinte. */
const FECHO_ESCURO_MS = 2400;

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Compara os planos entre si e acerta os que ainda não têm cor escolhida. Devolve quantos mudou, e em quantos ainda se nota. */
async function igualarCores(p: Projecto, editar: ReturnType<typeof edicaoDe>["editar"]): Promise<{ n: number; notam: number }> {
  const planos = clipsDeVideo(p).map((c) => planoAIgualar(p, c));
  if (planos.length < 2) return { n: 0, notam: 0 };
  const brutos = p.brutos.filter((b) => planos.some((x) => x.bruto_id === b.id));
  const acertos = await invoke<Acerto[]>("imagem_igualar_sozinho", { brutos, planos, entram: [], limpo: ePublicidade(p) });
  const n = acertos.filter((x) => x.cor).length;
  if (n > 0) await editar("Pôr a cor igual em todos os planos", (q) => comAcertosNosLivres(q, acertos));
  return { n, notam: acertos.filter((x) => x.nota_se).length };
}

async function daMarca(p: Projecto): Promise<DaMarca> {
  const estado = await lerMarca(p.peca.marca);
  return { estado, cor: coresDeDestaque(estado.tipo === "lida" ? estado.marca : null)[0].hex };
}

/**
 * O cartão com a marca no fim. Só com a marca lida do Hub (sem ela podia sair o nome de outra) e já desenhado: ligado por desenhar, não
 * deixava exportar. Um que já lá está volta a desenhar-se se o estilo do vídeo mudou. Devolve `null` se o pôs, "" se não era preciso, ou o que faltou.
 */
async function porFecho(p: Projecto, ficha: Ficha, caminho: string, editar: ReturnType<typeof edicaoDe>["editar"]): Promise<string | null> {
  const novo = fechoPorTocar(p);
  if (!novo && !p.motion.fecho.ligado) return "";
  const m = await daMarca(p);
  if (!novo && m.estado.tipo !== "lida") return "";
  if (m.estado.tipo === "sem_marca") return "Sem cartão no fim: a peça não tem marca no Hub";
  if (m.estado.tipo !== "lida") return "Sem cartão no fim: a marca não se leu do Hub";
  const anuncio = ePublicidade(p);
  // No cartão escuro o logótipo sai todo em branco: serve qualquer um que não tenha fundo.
  const logo_id = novo ? (anuncio ? null : await logoDoFecho(m.estado.marca)) : p.motion.fecho.logo_id;
  if (novo && !anuncio && !logo_id) return "Sem cartão no fim: nenhum logótipo da marca se vê bem em branco";
  const e = novo ? { ...p.motion.fecho, ligado: true, logo_id, texto_2: propostaPara(p)?.fecho ?? "", ...oQueDizOFecho(p, ficha), ...(anuncio && { duracao_ms: FECHO_ESCURO_MS }) } : p.motion.fecho;
  const desenho = porDesenhar("fecho", e, p, m);
  if (!desenho) return "";
  const { imagem } = await desenharEGuardar("fecho", e, p, m, caminho);
  const igual = (q: Projecto) => (novo ? fechoPorTocar(q) : JSON.stringify(q.motion.fecho) === JSON.stringify(e));
  await editar("Pôr a marca no fim", (q) => (igual(q) ? { ...q, motion: { ...q.motion, fecho: { ...e, imagem, desenho } } } : q));
  return novo ? null : "";
}
