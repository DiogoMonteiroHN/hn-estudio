// Tipos do projecto do HN Estúdio (espelho de `src-tauri/src/projecto/modelo.rs`; documentado em docs/projecto.md).
// Quem mexer no formato muda os dois sítios e o documento no mesmo commit.
import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";

export const FORMATO = "hn-estudio-projecto";
export const VERSAO = 1;

export interface Projecto {
  formato: typeof FORMATO;
  versao: number;
  id: string;
  criado_em: string;
  gravado_em: string;
  revisao: number;
  peca: Peca;
  destino: Destino;
  /** Quem escolheu `destino.fps`: `auto` (segue os brutos, cadencia.ts), `davi`, ou vazio num projecto antigo, onde não se mexe. */
  cadencia_por?: string;
  /** Para que serve o vídeo (`ia/objectivo.rs`). */
  objectivo: Objectivo;
  brutos: Bruto[];
  linha_do_tempo: LinhaDoTempo;
  corte: Corte;
  legendas: Legendas;
  som: Som;
  capa: Capa | null;
  motion: Motion;
  ia: Ia;
  ritmo: Ritmo;
  imagem: Imagem;
  /** Efeitos sonoros e vozes feitas por IA, presos a um plano (`corte/sons.rs`). */
  sons: SomSolto[];
  /** Aulas gravadas por várias câmaras ao mesmo tempo (`projecto/camaras.rs`). Não vem quando não há. */
  gravacoes?: Gravacao[];
  /** Num vídeo curto tirado de uma gravação comprida: de onde saiu (`corte/excerto.rs`). */
  origem?: Origem;
}

export interface Origem {
  /** O projecto da gravação, neste computador. */
  caminho: string;
  titulo: string;
  /** Onde fica no bruto de lá. */
  inicio_ms: number;
  fim_ms: number;
  /** O ficheiro do som cortado, neste projecto, e o que é do trecho nele; o resto está calado e sai como pausa. */
  bruto_id: string;
  ouve_se_ms: [number, number];
}

export interface Gravacao {
  id: string;
  /** Falso = só proposto: cada bruto continua por si. */
  confirmada: boolean;
  /** Alguém disse que não são da mesma aula: não se volta a propor. */
  recusada?: boolean;
  /** Pela ordem das teclas 1, 2, 3. */
  camaras: Camara[];
  /** `id` da câmara (ou do gravador) que dá o som, do princípio ao fim. */
  som: string;
}

export interface Camara {
  id: string;
  /** «Cara», «Mãos», «Quadro», «Gravador»… */
  nome: string;
  /** Acerto de cor da câmara; um plano com cor posta à mão fica com a dele. */
  cor: AjusteDeCor | null;
  ficheiros: FicheiroDaCamara[];
}

/** tempo da aula = inicio_ms + ms do ficheiro × relogio */
export interface FicheiroDaCamara {
  bruto_id: string;
  inicio_ms: number;
  relogio: number;
  /** `som`, `hora`, `mao`; vazio = por acertar (não se usa). */
  acerto: string;
  aviso: string | null;
}

/** Um som por cima do vídeo. Preso a um instante de um plano: se os cortes antes dele mudarem, anda com ele. */
export interface SomSolto {
  id: string;
  /** Debaixo de uma voz, o resto do som baixa. */
  tipo: "efeito" | "voz";
  caminho: string;
  nome: string;
  duracao_ms: number;
  clip_id: string;
  no_bruto_ms: number;
  /** Acerto à mão, dB (0 = o volume certo ao lado do resto). */
  volume_db: number;
  origem: string | null;
  licenca: string | null;
  certificado: string | null;
  feito_com_ia: boolean;
}

export interface Objectivo {
  /** Código de `objectivos.json`; vazio = por definir. */
  codigo: string;
  /** Só no `outro`: por palavras do Davi. */
  texto: string;
  /** `ia` = proposto; `davi` = escolhido; vazio = por definir. */
  por: string;
}

/** Tempos no bruto. */
export interface TrechoDoBruto {
  bruto_id: string;
  inicio_ms: number;
  fim_ms: number;
}

/** O que a IA viu e decidiu (espelho de `projecto/ia.rs`). */
export interface Ia {
  /** Para que é o vídeo e como foi filmado, percebido antes de tudo (`ia/perceber.rs`). Não vem quando ainda não se perguntou. */
  percebido?: Percebido | null;
  planos: PlanoVisto[];
  decisoes: Decisao[];
  /** Onde começa cada assunto, nas aulas. Tempos no bruto. */
  capitulos?: { bruto_id: string; inicio_ms: number; titulo: string }[];
  /** O que se propõe escrever por cima do vídeo, uma ideia por plano (vídeos de produto). Tempos no bruto. `lido`: o nome que a IA leu no produto desse plano. */
  frases?: { bruto_id: string; inicio_ms: number; titulo: string; lido?: string }[];
  /** O que o espectador crítico disse da última vez (`ia/Espectador.tsx`). */
  critica?: Critica | null;
  /** Se alguém viu o vídeo depois de acabado (`ia/visto.ts`). Não vem quando ninguém o viu. */
  visto?: Visto | null;
  /** Montagens diferentes do mesmo material, para comparar (`ia/propostas.ts`). */
  propostas?: Proposta[];
  /** Porque são menos do que se pediu; vazio = são todas. */
  propostas_nota?: string;
  /** Com que material se fizeram: se mudou, já não servem. */
  propostas_base?: string;
  /** A que está na linha do tempo; vazio = nenhuma. */
  em_uso?: string;
  /** Os vídeos curtos que se podem tirar desta gravação, do mais forte para o mais fraco (`ia/curtos.ts`). */
  curtos?: Curto[];
  /** Porque são poucos; vazio = são os que se esperavam. */
  curtos_nota?: string;
}

export interface Curto {
  id: string;
  /** O bruto que dá o som. */
  bruto_id: string;
  inicio_ms: number;
  fim_ms: number;
  titulo: string;
  objectivo: string;
  /** O que o faz forte e o que o enfraquece, para o Davi ler. */
  porque: string;
  contra: string;
  /** O projecto dele, neste computador, depois de se escolher. */
  caminho?: string;
}

export interface Percebido {
  base: string;
  /** O código de uma ficha. */
  objectivo: string;
  certeza: "alta" | "media" | "baixa";
  /** Para o Davi ler. */
  porque: string;
  /** O que se escrevia por cima dos primeiros segundos; vazio se não havia de onde o tirar. */
  titulo: string;
  /** `como`: `para_a_camara`, `conversa`, `sala`, `ecra`, `maos`, `produto`, `ambiente` ou `ja_montado`. */
  brutos: { bruto_id: string; como: string; na_mao: boolean }[];
  /** Só quando o nome se ouviu ou está escrito no Hub. */
  pessoas: { bruto_id: string; nome: string; funcao: string }[];
  /** A data, o local e a forma de inscrição, tal como estão escritos ou se ouviram; para o cartão do fim. */
  cartao?: string[];
  /** O que faltou filmar; vazio = nada. */
  falta: string;
  publicacao: string;
}

/** O vídeo acabado, visto pela IA antes de se dizer «pronto». Se ainda vale, diz `juizo` em `ia/visto.ts`. */
export interface Visto {
  /** `bom`, `mau` ou `nao_visto`. */
  estado: string;
  visto_em: string;
  /** Só em `nao_visto`: porque é que ninguém o viu. */
  porque: string;
  /** O que se via quando foi visto (`edicaoDoVideo`). */
  edicao: string;
  /** O mesmo, plano a plano e sem o sítio de cada um, e o que é do vídeo todo: mudado um plano, a IA só tem de ver esse (`porVer`). */
  planos?: string[];
  resto?: string;
  defeitos: Defeito[];
}

/** Uma coisa mal no vídeo acabado, presa ao trecho do bruto em que se vê. */
export interface Defeito {
  id: string;
  /** `maos`, `desfocado`, `a_tremer`, `repetido`, `frase`, `cortado`, `plano_errado`, `mal_filmado` ou `por_medir`. */
  tipo: string;
  /** No vídeo como estava quando foi visto. */
  aos_ms: number;
  clip_id: string;
  trecho: TrechoDoBruto;
  /** A imagem que se via ali: por cima de quem fala não é a do `trecho`, que é do que se ouve. Falta nas frases e nos projectos de antes. */
  imagem?: TrechoDoBruto;
  /** Num `repetido`, o plano que mostra o mesmo. */
  outro?: TrechoDoBruto;
  o_que: string;
  /** Vazio = por decidir; `corrigido` ou `aceite`. */
  estado: string;
}

export interface Critica {
  vista_em: string;
  resumo: string;
  pontos: {
    id: string;
    /** No vídeo como estava quando foi visto. */
    aos_ms: number;
    /** O mesmo momento no bruto, para a marca andar com o plano; vazio nas críticas antigas. */
    bruto_id?: string;
    no_bruto_ms?: number;
    o_que: string;
    porque: string;
    correccao: string;
    /** Vazio = é o Davi que o faz. */
    accoes: unknown[];
    /** Vazio = por decidir; `feito` ou `recusado`. */
    estado: string;
  }[];
}

export interface Proposta {
  id: string;
  nome: string;
  ideia: string;
  duracao_ms: number;
  clips: { bruto_id: string; inicio_ms: number; fim_ms: number }[];
  /** O que se diz nos brutos e não está nesta versão. */
  fala_fora: string[];
  sugestoes: Sugestao[];
  decisoes: Decisao[];
  capitulos: { bruto_id: string; inicio_ms: number; titulo: string }[];
  frases?: { bruto_id: string; inicio_ms: number; titulo: string; lido?: string }[];
}

export interface PlanoVisto {
  id: string;
  bruto_id: string;
  /** Tempos no bruto. */
  inicio_ms: number;
  fim_ms: number;
  descricao: string;
  etiquetas: string[];
  desfocado: { inicio_ms: number; fim_ms: number }[];
  /** Trechos em que ainda se preparava a filmagem; falta nos projectos de antes de 23/12/2026. */
  preparacao?: { inicio_ms: number; fim_ms: number }[];
  /** Trechos que só se usam à falta de melhor, e os momentos que a IA escolheria primeiro. */
  fraco?: { inicio_ms: number; fim_ms: number }[];
  melhor_ms?: number[];
  /** 0–1 do fotograma: x, y, largura, altura. */
  foco: [number, number, number, number] | null;
  marcas_de_outros: string[];
  /** `fala`, `processo`, `resultado`, `produto`, `ambiente`, `grafismo` ou `descartar`; vazio = por ver. */
  papel: string;
  /** Nítido noutro sítio e desfocado no que interessa. */
  assunto_desfocado: boolean;
  /** O que a IA não conseguiu ver bem; vazio = sem dúvidas. */
  duvida: string;
}

export interface Decisao {
  id: string;
  /** `corte`, `ritmo`, `cor`, `luz`, `som`, `efeito`, `texto`, `capa`, `camara`, `passagem`, `movimento`, `enquadramento`, `velocidade`, `por_cima` ou `falta`. */
  area: string;
  titulo: string;
  viu: string;
  ouviu: string;
  fez: string;
  /** `feita`, `desfeita` ou `pergunta`. */
  estado: string;
  trancada: boolean;
  clip_ids: string[];
  /** Os trechos de `corte.sugestoes` que esta escolha tirou ou guardou; numa pergunta, os que se tiram se for sim. */
  sugestao_ids: string[];
  /** O que esta escolha tirou vai para o lugar de um plano que saia só à falta de melhor (`repete`) ou nunca (`nao_serve`). */
  saiu?: string;
  /** Só na escolha da ordem: os trechos dos brutos, pela ordem em que ficam. */
  ordem: { bruto_id: string; inicio_ms: number; fim_ms: number }[];
  /** Nasceu de um pedido por palavras. */
  pedido: boolean;
  /** Que género de escolha é, para aprender com o que o Davi lhe muda; vazio = não conta. */
  habito: string;
  /** Área `camara`: a câmara que se passou a ver, e a que se via. Tempos no bruto do som. */
  trocas?: { bruto_id: string; inicio_ms: number; fim_ms: number; camara: string }[];
  antes?: { bruto_id: string; inicio_ms: number; fim_ms: number; camara: string }[];
  /** Área `passagem`: a transição escolhida. A que vale é a de `imagem.transicoes`. */
  passagem?: Transicao;
  /** Área `movimento`: o movimento escolhido. O que vale é o de `imagem.clips`. */
  movimento?: { clip_id: string; movimento: Movimento };
  /** Área `enquadramento`: os planos acertados uns pelos outros. Vale nos `clip_ids`; os outros, o Davi tirou-os. */
  enquadramentos?: { clip_id: string; movimento: Movimento }[];
  /** Área `velocidade`: o trecho abrandado ou acelerado. O que vale é o de `imagem.clips`. */
  velocidade?: { clip_id: string; velocidade: Velocidade };
  /** Área `falta`: o que a IA punha entre dois planos; `estado` é `proposta` até o Davi decidir. */
  falta?: { clip_id: string; que: string; trecho: { bruto_id: string; inicio_ms: number; fim_ms: number } | null; texto: string };
  /** Área `corte`: o pormenor que abre o vídeo (`imagem/textura.rs`). Vale enquanto `estado` for `feita`. */
  abre?: PlanoQueAbre;
  /** Área `por_cima`: o que se mostra enquanto se fala. Os tempos de fora são os do bruto do som. */
  por_cima?: PedidoPorCima;
}

/** Espelho de `PedidoPorCima` em `projecto/ia.rs`. */
export interface PedidoPorCima {
  bruto_id: string;
  inicio_ms: number;
  fim_ms: number;
  de: { bruto_id: string; inicio_ms: number; fim_ms: number };
  /** Só numa escolha desfeita: a cor que o plano tinha, para voltar com ela. */
  cor?: AjusteDeCor | null;
  /** Desfez-se com o corte que guardava o plano, e é com ele que volta. */
  saiu_com_o_corte?: boolean;
}

/** Espelho de `PlanoQueAbre` em `projecto/ia.rs`: um recorte apertado de um plano, antes de todos os outros. */
export interface PlanoQueAbre {
  clip_id: string;
  trecho: { bruto_id: string; inicio_ms: number; fim_ms: number };
  movimento: Movimento;
  produto: [number, number, number, number] | null;
  /** Desfê-la a IA, ao ver o vídeo acabado, e não quem edita. */
  tirou_a_ia?: boolean;
}

/** Batidas da música e quem manda nos cortes (espelho de `projecto/ritmo.rs`). Tempos no ficheiro da música. */
export interface Ritmo {
  ficheiro: string | null;
  bpm: number | null;
  batidas_ms: number[];
  fortes_ms: number[];
  /** O volume (dB) de cada compasso, de quando a quando a música se cala, e onde entra com força (`ritmo/partes.rs`). */
  compassos?: { ms: number; db: number }[];
  pausas_ms?: [number, number][];
  entradas?: { ms: number; forca: number }[];
  /** O último golpe da música, e quanto ainda fica a soar. Sem isto, desaparece devagar ou corta a meio. */
  remate?: { ms: number; cauda_ms: number } | null;
  /** Quem escolheu onde a música começa. Sem isto, um início que não seja o do ficheiro é do Davi. */
  inicio_por?: "montagem" | "davi" | null;
  manda: QuemManda;
  /** Os cortes seguem as batidas (`ritmo/encaixe.rs`). */
  encaixar: boolean;
  /** O que a música mudou em cada plano: [entrada, saída] no bruto. */
  acertos: { clip_id: string; antes: [number, number]; depois: [number, number] }[];
  receita_id: string | null;
  /** Cor e efeitos da receita, para os planos que se montarem depois de a escolher. */
  visual: { cor: AjusteDeCor | null; imagem: ImagemDoClip | null };
  origem: string | null;
  licenca: string | null;
  /** O certificado da licença da música, neste computador; e se ela foi feita com IA. */
  certificado?: string | null;
  feito_com_ia?: boolean;
  /** Os brutos que não foram filmados: de um banco de vídeos ou feitos por IA. */
  fontes: { bruto_id: string; origem: string | null; licenca: string | null; certificado?: string | null; feito_com_ia: boolean }[];
  /** Outros vídeos a tirar deste projecto (`ritmo/versoes.rs`). */
  versoes: Versoes;
}

export interface Versoes {
  /** Planos (id do clip) que também servem de início. */
  aberturas: string[];
  /** Línguas das legendas além do português. */
  linguas: string[];
  traducoes: Traducao[];
}
export interface Traducao {
  lingua: string;
  frases: { chave: string; original: string; texto: string }[];
  /** Quem fala a língua e já a leu. */
  lida_por: string | null;
}

export type QuemManda = "voz" | "misto" | "musica";

/** Cor avançada, luz e efeitos por clip (espelho de `projecto/imagem.rs`). */
export interface Imagem {
  clips: ImagemDoClip[];
  transicoes: Transicao[];
  /** O mesmo em todos os planos, por cima do que cada um tem; sem isto, nenhum. */
  acabamento?: Acabamento | null;
}

/** O acabamento do vídeo todo, 0 a 100 cada. */
export interface Acabamento {
  grao: number;
  halo: number;
  profundidade: number;
  /** A luz de publicidade: o produto aceso, a volta a cair para escuro e uma faixa de luz a atravessar (`imagem/cena.rs`). */
  cena?: number;
  /** Escolhido por alguém: montar outra vez não o troca. */
  escolhido?: boolean;
}

/** A passagem para um clip (espelho de `Transicao` em `projecto/imagem.rs`). O que sai de facto diz o Rust (`imagem_janelas`). */
export interface Transicao {
  /** O clip que ENTRA. */
  clip_id: string;
  /** `movimento`, `foco`, `aproximacao` ou `luz`. */
  codigo: string;
  duracao_ms: number;
  /** Que parte fica antes do corte (0,2 a 0,8). */
  corte: number;
  /** Para onde a imagem anda, em graus: 0 direita, 90 baixo, 180 esquerda, 270 cima. */
  direcao: number;
  /** Para onde se aproxima, de 0 a 1 no quadro. */
  centro: [number, number];
  /** Velocidade no corte: 2 (macia) a 6 (brusca). Só em `movimento` e `aproximacao`. */
  aceleracao: number;
  por: string;
  som: { ligado: boolean; volume_db: number };
}

export interface ImagemDoClip {
  clip_id: string;
  rodas: Rodas | null;
  /** Todos os canais, R, G, B. Vazio = recta. */
  curvas: [Ponto[], Ponto[], Ponto[], Ponto[]];
  /** «Mudar só uma cor»; `null` = nenhuma. */
  uma_cor: UmaCor | null;
  /** 0 a 100, como `cantos` e `grao`; 0 não muda. */
  nitidez: number;
  cantos: number;
  grao: number;
  /** Vêm do acabamento do vídeo todo (`comAcabamento`): não se guardam por plano. */
  halo?: number;
  profundidade?: number;
  cena?: number;
  /** Onde está o produto neste plano, medido na imagem (x, y, largura, altura, 0 a 1): é para lá que vai a luz de cena. */
  produto?: [number, number, number, number] | null;
  camadas: Camada[];
  seguir: Seguimento | null;
  /** Uma por zona; hoje só há a da `unha`. */
  luz: Luz[];
  /** A câmara a mexer dentro do plano; `null` = parada. */
  movimento: Movimento | null;
  /** Quis-se a câmara parada neste plano: nenhuma montagem a volta a pôr a andar. */
  parada?: boolean;
  /** Um trecho mais devagar ou mais depressa; `null` = sempre igual. */
  velocidade?: Velocidade | null;
  /** Pessoa e fundo tratados à parte; sem isto, o plano é uma imagem só. */
  separacao?: Separacao | null;
  /** Tirar o tremor da câmara; sem isto, nunca se mediu. */
  estabilizar?: Estabilizacao | null;
  /** Que parte do bruto se vê, se ele não tem a forma do vídeo; sem isto, a do meio. */
  recorte?: Recorte | null;
}

/** Espelho de `Recorte` em `projecto/imagem.rs`. A conta é de `parteVista`, em `imagem/medidas.ts`. */
export interface Recorte {
  /** O ponto do bruto (0 a 1) que fica ao meio do que se vê, até às bordas. */
  centro: [number, number];
  /** De que bruto é: se o plano passar a mostrar outro, não vale. */
  bruto_id: string;
  /** `ia` ou `davi`. */
  por: string;
}

/** Espelho de `Estabilizacao` em `projecto/imagem.rs`. */
export interface Estabilizacao {
  ligada: boolean;
  /** 0 a 100. */
  forca: number;
  bruto_id: string;
  /** O caminho da câmara, um por fotograma do bruto: ms, x, y (larguras do bruto) e graus. */
  pontos: [number, number, number, number][];
  /** Quanto treme, em % da largura. */
  tremor: number;
  /** `boa` ou `fraca`. */
  qualidade: string;
  /** `ia` ou `davi`. */
  por: string;
}

/** Espelho de `Velocidade` em `projecto/imagem.rs`. Tempos no clip, que dura o mesmo. */
export interface Velocidade {
  inicio_ms: number;
  fim_ms: number;
  /** Vezes a velocidade do plano: 0,5 = metade, 2 = o dobro. */
  quanto: number;
  porque: string;
  por: string;
}

/** Espelho de `Movimento` em `projecto/imagem.rs`. Tempos no clip. */
export interface Movimento {
  /** `aproximar`, `golpe`, `recuar`, `acompanhar`, `fixar` (quieta, com o `foco` posto em `alvo`) ou `abrir` (um recorte apertado que recua devagar). */
  tipo: string;
  inicio_ms: number;
  fim_ms: number;
  /** Tamanho com a câmara mais perto (1,05 a 1,6; em `abrir`, até 3,5); o que se usa é limitado ao que o bruto dá. */
  quanto: number;
  /** De 0 a 1 no fotograma do bruto. */
  foco: [number, number];
  /** Só em `fixar` e `abrir`: onde fica o `foco`, de 0 a 1 no quadro do vídeo. */
  alvo?: [number, number];
  curva: [number, number, number, number] | null;
  desfoque: boolean;
  porque: string;
  por: string;
}

/** O plano separado em camadas (espelho de `Separacao` em `projecto/imagem.rs`, onde estão os limites). */
export interface Separacao {
  ligada: boolean;
  /** O trecho do bruto que se analisou: fora dele não há camadas. */
  bruto_id: string;
  de_ms: number;
  ate_ms: number;
  /** `boa`, `fraca` ou `ma` (não se usa: fica a luz oval), e porquê, numa frase. */
  qualidade: string;
  porque: string;
  /** `mesa` se o que se separou foram as mãos da mesa; senão, a pessoa do fundo. */
  tipo?: string;
  /** Há quem esteja à frente da pessoa (o público de uma aula). */
  frente?: boolean;
  /** O ambiente escolhido, ou vazio se foi mudado à mão. */
  ambiente: string;
  /** Força de todas as luzes, 0 a 100. */
  forca: number;
  /** Quanto desfoca o fundo, 0 a 100. */
  desfocar: number;
  luzes: LuzDaCamada[];
  /** O foco por distância; ligado, manda ele e não `desfocar`. */
  foco?: Foco | null;
  /** `ia` ou `davi`. */
  por: string;
}

/** O que está nítido ao longo do plano (espelho de `Foco` em `projecto/imagem.rs`). */
export interface Foco {
  ligado: boolean;
  /** Quanto desfoca o que não está nítido, 0 a 100. */
  abertura: number;
  /** Por ordem de tempo. Sem nenhuma, o foco está na pessoa. */
  chaves: ChaveDoFoco[];
}
export interface ChaveDoFoco {
  /** No clip. */
  tempo_ms: number;
  /** A distância nítida, de 0 (o mais longe) a 1; `null` = na pessoa, esteja ela onde estiver. */
  onde: number | null;
  curva: [number, number, number, number] | null;
}

/** Uma luz numa só camada. */
export interface LuzDaCamada {
  id: string;
  /** `pessoa` (ou as mãos), `fundo` (ou a mesa) ou `frente`. */
  camada: "pessoa" | "fundo" | "frente";
  tipo: "principal" | "contraluz" | "cor";
  ligada: boolean;
  /** −100 (escurece) a 100. */
  forca: number;
  temperatura: number;
  tinta: number;
  /** Só no tipo `cor`: `#RRGGBB`. */
  cor: string;
  /** Largura da mancha de luz, em % da largura do vídeo; 0 = a camada toda. */
  tamanho: number;
  suavidade: number;
  /** Centro da mancha, em % do quadro a contar do meio. */
  x: number;
  y: number;
  /** De onde vem, em graus: 0 direita, 90 baixo, 180 esquerda, 270 cima. */
  angulo: number;
  /** Quanto segue o relevo da pessoa, 0 a 100 (só `principal`). */
  relevo: number;
}

/** Uma luz numa zona do plano (espelho de `Luz` em `projecto/imagem.rs`, onde estão os limites). */
export interface Luz {
  zona: string;
  ligada: boolean;
  forca: number;
  /** Quanto escurece fora da zona. */
  escurecer: number;
  /** −100 (fria) a 100 (quente). */
  temperatura: number;
  /** −100 (verde) a 100 (magenta). */
  tinta: number;
  /** Largura da oval, em % da largura do vídeo; `forma` = altura, em % da largura. */
  tamanho: number;
  forma: number;
  angulo: number;
  suavidade: number;
  /** Desvio a contar da unha, em % do quadro. */
  x: number;
  y: number;
  /** Só `opacidade`: a força ao longo do tempo, em %. */
  chaves: Chave[];
}

/** Onde está a unha: `[ms no bruto, x, y]`, com x e y de 0 a 1 no fotograma do bruto (`imagem/seguir.rs`). */
export interface Seguimento {
  pontos: [number, number, number][];
  /** Instantes do bruto em que deixou de se ver. */
  perdida_ms: number[];
  /** De quando a quando não se viu: aí a luz apaga-se. */
  sem_ver_ms: [number, number][];
  /** `unha`, `cara`, `maos`, `produto`, `quadro` ou `zona`. Vazio = unha. */
  assunto: string;
  /** De que bruto é este caminho: noutro não vale. Vazio = não se sabe. */
  bruto_id: string;
}

export type Ponto = [number, number];

/** `centro` (graus no círculo das cores), `largura` e `minimo` (0 a 1) dizem que cor é; o resto, o que lhe acontece. */
export interface UmaCor {
  centro: number;
  largura: number;
  minimo: number;
  /** Graus, −60 a 60. */
  tom: number;
  /** −100 a 100. */
  forca: number;
  luz: number;
}

/** R, G, B e brilho, de −1 a 1; 0 não muda. */
export interface Rodas {
  sombras: [number, number, number, number];
  meios: [number, number, number, number];
  luzes: [number, number, number, number];
}

export interface Camada {
  id: string;
  /** `brilho`, `nome`, `titulo` ou `zoom`. Um que já não exista não se desenha. */
  tipo: string;
  ligada: boolean;
  texto: string;
  /** Fundo do nome (`#RRGGBB`), `null` = rosa Hit Nails; ou a letra do título, `null` = branca. */
  cor: string | null;
  /** `normal`, `ecra` (clarear), `somar`, `escurecer` ou `sobrepor`. */
  mistura: string;
  /** Vai atrás do caminho em `seguir`. */
  segue: boolean;
  /** Quanto cresce em cada batida, em % (0 a 40). */
  pulsar: number;
  desfoque: boolean;
  chaves: Chave[];
  /** Só se vê numa das camadas do plano, se ele estiver separado; sem isto, por cima de tudo. */
  mascara?: MascaraDoEfeito | null;
}

/** Onde se vê um efeito: `fundo` é por trás da pessoa (espelho em `projecto/imagem.rs`). */
export interface MascaraDoEfeito {
  camada: "pessoa" | "fundo" | "frente";
  /** Em tudo menos nela. */
  inverter: boolean;
  /** 0 a 100. */
  suavizar: number;
}

export type Propriedade = "x" | "y" | "escala" | "rotacao" | "opacidade";

export interface Chave {
  /** `x`, `y` (% do quadro), `escala` (%), `rotacao` (graus) ou `opacidade` (%). */
  propriedade: Propriedade;
  tempo_ms: number;
  valor: number;
  curva: [number, number, number, number] | null;
}

/** Título de abertura, nome em baixo e fecho com logo (F4). Desligados por omissão. */
export interface Motion {
  abertura: ElementoMotion;
  nome: ElementoMotion;
  fecho: ElementoMotion;
  /** Aberturas de capítulo e nomes de passo. Não vem quando não há. */
  pecas?: PecaDoMotion[];
  /** O logótipo pequeno, do princípio ao fim. Não vem enquanto ninguém o pôs nem tirou. */
  marca?: MarcaPequena;
}

/** Espelho de `MarcaPequena` em `projecto/modelo.rs`: só se usam `ligado`, `logo_id`, `imagem` e `desenho`. */
export interface MarcaPequena extends ElementoMotion {
  /** `davi` quando ele a ligou, desligou ou lhe escolheu o logótipo. */
  por: string;
}

/** Espelho de `PecaDoMotion` em `projecto/modelo.rs`: presa ao bruto, não à linha do tempo. `inicio_ms` não se usa. */
export interface PecaDoMotion extends ElementoMotion {
  id: string;
  tipo: "capitulo" | "passo" | "frase" | "nome";
  bruto_id: string;
  no_bruto_ms: number;
  por: string;
}

export interface ElementoMotion {
  ligado: boolean;
  texto: string;
  texto_2: string;
  /** Na linha do tempo; sem uso no fecho, que começa quando o corte acaba. */
  inicio_ms: number;
  duracao_ms: number;
  cor: string | null;
  logo_id: string | null;
  /** PNG do tamanho do destino, desenhado pelo ecrã Motion. */
  imagem: string | null;
  /** Com que textos, cor, logo e medidas se desenhou; `null` = por desenhar. */
  desenho: string | null;
}

export type Limpeza = "nao" | "pouco" | "muito";

/** Tratamento do som (ecrã Áudio; src-tauri/src/corte/som.rs). Por omissão, nenhum. */
export interface Som {
  /** limpar o ruído de fundo */
  limpar: Limpeza;
  /** mais presença, e as frases com volumes mais próximos */
  realcar: boolean;
  /** volume da voz em relação à música, dB (0); sem música não tem efeito */
  voz_db: number;
  /** Som profissional da voz (o som dos brutos) e da música; tudo a 0 = não muda */
  voz: Pista;
  musica: Pista;
  /** O som da sala continua de um plano para o outro (ritmo/desenho.rs) */
  ambiente: boolean;
  /** Os sons próprios de um vídeo de publicidade (ritmo/momentos.rs). Sem isto, ainda ninguém os pôs e não há nenhum. */
  momentos?: Momentos | null;
}

type SomLigado = Transicao["som"];
export interface Momentos {
  /** a luz a acender, no princípio */
  luz: SomLigado;
  /** o último plano a entrar: a gama toda */
  gama: SomLigado;
  /** o logótipo, no cartão do fim */
  logotipo: SomLigado;
  /** a música acaba numa batida, no logótipo, em vez de descer devagar */
  fecho_da_musica: boolean;
}

export interface Pista {
  /** Graves (90 Hz), corpo (350 Hz), presença (2,5 kHz) e brilho (9 kHz), −12 a 12 dB */
  eq: [number, number, number, number];
  /** 0 a 100 */
  comp: number;
  /** 0 a 100: suaviza os «s»; só na voz */
  ess: number;
  /** 0 a 100 */
  eco: number;
}

export interface Peca {
  id_hub: string | null;
  titulo: string;
  marca: string | null;
  drive_pasta_id: string | null;
}

export interface Destino {
  codigo: string;
  nome: string;
  largura: number;
  altura: number;
  fps: number;
  codec_video: string;
  volume_lufs: number;
  pico_real_dbtp: number;
}

export interface Bruto {
  id: string;
  nome: string;
  /** `resumo`: do conteúdo, para o reconhecer noutro disco (falta nos importados antes de haver). */
  original: { caminho: string; disco: string | null; tamanho_bytes: number; modificado_em: string | null; resumo?: string | null };
  comprimido: {
    caminho: string | null;
    drive_id: string | null;
    /** nome do ficheiro, o mesmo em qualquer computador e no Drive */
    nome?: string | null;
    tamanho_bytes?: number | null;
    codec?: string | null;
    bits?: number | null;
    largura: number | null;
    altura: number | null;
  } | null;
  media: Media;
  claquete: { cena: string | null; take: number | null; plano: string | null } | null;
  /** Silêncio da sala no início do bruto (amostra de ruído, F2), em ms do bruto. */
  ruido_da_sala: { inicio_ms: number; fim_ms: number } | null;
}

export interface Media {
  duracao_ms: number;
  largura: number | null;
  altura: number | null;
  fps_num: number | null;
  fps_den: number | null;
  codec_video: string | null;
  bits: number | null;
  rotacao: number;
  cor: { curva: string | null; gamut: string | null; fonte: string | null };
  audio: { canais: number; taxa_hz: number; codec: string | null } | null;
}

export interface LinhaDoTempo {
  faixas: Faixa[];
  /** O Davi editou os clips à mão: as decisões passam a mexer só no trecho delas, sem remontar tudo. */
  editada_a_mao: boolean;
}

export interface Faixa {
  id: string;
  tipo: "video" | "audio";
  nome: string;
  clips: Clip[];
  mudo: boolean;
  /** Faixa de música (só em faixas de áudio; sem clips, toca desde o início). */
  musica?: Musica | null;
}

/** Música de uma faixa de áudio (src-tauri/src/projecto/modelo.rs · corte/musica.rs). */
export interface Musica {
  caminho: string;
  nome: string;
  duracao_ms: number;
  inicio_no_ficheiro_ms: number;
  /** volume em relação à voz, dB (por omissão −10; nunca acima de 0) */
  volume_db: number;
  /** entrada suave, ms (1000) */
  entrada_ms: number;
  /** saída suave, ms (2000) */
  saida_ms: number;
  /** quanto baixa debaixo da voz, dB aproximados (12) */
  baixar_db: number;
  /** quanto sobe quando ninguém fala durante uns segundos, dB (8; 0 = não sobe) */
  subir_db: number;
}

export interface Clip {
  id: string;
  bruto_id: string;
  entrada_ms: number;
  saida_ms: number;
  posicao_ms: number;
  velocidade: number;
  /** Ajuste de cor feito à mão; `null` = só a conversão técnica. */
  cor?: AjusteDeCor | null;
  /** Que câmara se vê, numa aula com várias; sem isto, a que dá o som. Lê-se com `imagemDoPlano` (ecras/camaras). */
  camara?: string | null;
  /** O que se vê por cima de quem fala (o som continua a ser o de `bruto_id`). Ganha à câmara. Lê-se com `imagemDoPlano`. */
  por_cima?: PorCima | null;
}

/** Espelho de `PorCima` em `projecto/modelo.rs`. */
export interface PorCima {
  bruto_id: string;
  /** Onde começa neste ficheiro; anda sempre à velocidade normal. */
  inicio_ms: number;
  /** O plano de quem fala que está por baixo, e a cor dele: voltam os dois quando se tira. */
  plano?: string;
  cor?: AjusteDeCor | null;
}

/** Ajuste simples de cor, por cima do Rec.709 (contas em corDoClip.ts e corte/cor.rs, iguais). */
export interface AjusteDeCor {
  /** stops, −2 a 2 (0) */
  exposicao: number;
  /** 0,5 a 1,5 (1) */
  contraste: number;
  /** −100 fria a 100 quente (0) */
  temperatura: number;
  /** −100 verde a 100 magenta (0) */
  tinta: number;
  /** 0 a 2 (1) */
  saturacao: number;
}

export interface Palavra {
  texto: string;
  inicio_ms: number;
  fim_ms: number;
  confianca: number | null;
}

export interface Corte {
  transcricoes: {
    bruto_id: string;
    motor: string;
    /** Quando o motor respondeu (RFC 3339); vazio nos projectos antigos. Corrigir texto à mão não o muda. */
    feita_em: string;
    lingua: string | null;
    palavras: Palavra[];
    silencios_ms: [number, number][];
    claude: {
      modelo: string;
      /** Com que objectivo se leu; vazio = sem nenhum. */
      objectivo?: string;
      takes: { inicio_ms: number; fim_ms: number; motivo: string }[];
      inicios_legenda_ms: number[];
      correccoes: number;
      alteracoes: { inicio_ms: number; antes: string; depois: string }[];
    } | null;
  }[];
  sugestoes: Sugestao[];
}

export interface Sugestao {
  id: string;
  /** `plano`: um plano, ou parte dele, que a IA deixou de fora. */
  tipo: "pausa" | "hesitacao" | "take_repetido" | "plano";
  bruto_id: string;
  inicio_ms: number;
  fim_ms: number;
  motivo: string;
  estado: "pendente" | "aceite" | "recusada";
}

export interface EstiloLegendas {
  /** Escrevem-se no vídeo; sem isto dito, sim. */
  ligadas?: boolean;
  letra: string;
  tamanho_px: number;
  cor: string;
  cor_destaque: string;
  cor_contorno: string;
  margem_fundo_pct: number;
  max_palavras: number;
  maiusculas: boolean;
}

export const comEstiloDasLegendas = (p: Projecto, parte: Partial<EstiloLegendas>): Projecto => ({ ...p, legendas: { ...p.legendas, estilo: { ...p.legendas.estilo, ...parte } } });

export interface Legendas {
  estilo: EstiloLegendas;
  blocos: { inicio_ms: number; fim_ms: number; texto: string; palavras: Palavra[] }[];
  /** Palavras corrigidas à mão: bruto + início no bruto → o que se escreve (vazio = não se escreve). */
  textos: { bruto_id: string; inicio_ms: number; ouvido: string; texto: string }[];
}

export interface Capa {
  tempo_ms: number | null;
  imagem: string | null;
  titulo: string | null;
}

export const projectoNovo = (titulo: string, destino?: Destino) =>
  invoke<Projecto>("projecto_novo", { titulo, destino: destino ?? null });
export const projectoAbrir = (caminho: string) => invoke<Projecto>("projecto_abrir", { caminho });
/** Na versão de ensaio, um projecto do editor de sempre abre como cópia (`src-tauri/src/ensaio.rs`). Senão devolve o mesmo caminho. */
export const projectoAAbrir = (caminho: string) => invoke<string>("projecto_a_abrir", { caminho });
export const projectoGravar = async (caminho: string, projecto: Projecto) => {
  const gravado = await invoke<Projecto>("projecto_gravar", { caminho, projecto });
  aoGravar.forEach((f) => f(caminho, gravado));
  return gravado;
};
const aoGravar = new Set<(caminho: string, projecto: Projecto) => void>();
/** Avisa a cada gravação no disco (a F3 guarda o projecto na pasta da peça). Devolve a função para deixar de ouvir. */
export function ouvirGravacoes(f: (caminho: string, projecto: Projecto) => void): () => void {
  aoGravar.add(f);
  return () => void aoGravar.delete(f);
}
export const projectoCaminhoPorOmissao = (id: string) =>
  invoke<string>("projecto_caminho_por_omissao", { id });

export type EstadoGravacao =
  | { tipo: "gravado"; em: Date }
  | { tipo: "a_gravar" }
  | { tipo: "por_gravar" }
  | { tipo: "erro"; mensagem: string };

// Gravações pendentes por ficheiro, partilhadas por todos os ecrãs: cada uma espera pela anterior do mesmo
// ficheiro. Vivem fora do `useProjecto` porque a gravação ao sair de um ecrã acaba depois de ele desaparecer.
const pendentes = new Map<string, Promise<void>>();

/** Faz `gravar` depois das gravações pendentes deste ficheiro, e nenhuma outra começa antes de acabar. */
export function porNaFila<T>(caminho: string, gravar: () => Promise<T>): Promise<T> {
  const p = (pendentes.get(caminho) ?? Promise.resolve()).then(gravar);
  const fim: Promise<void> = p.then(
    () => undefined,
    () => undefined,
  );
  pendentes.set(caminho, fim);
  void fim.then(() => {
    if (pendentes.get(caminho) === fim) pendentes.delete(caminho);
  });
  return p;
}

/**
 * Espera que acabem as gravações pendentes deste ficheiro (nunca falha; o erro é de quem gravou).
 * Chamar SEMPRE antes de abrir o projecto do disco ou de lhe escrever por outro caminho (ex.: `capa_guardar`).
 */
export async function esperarGravacao(caminho: string): Promise<void> {
  for (let p = pendentes.get(caminho); p; p = pendentes.get(caminho)) await p;
}

/** O ecrã que tem um projecto aberto agora. */
interface EcraAberto {
  /** Aplica a mudança ao projecto do ecrã; `null` se o ecrã tem outro projecto. */
  aplicar: (id: string, mudar: (p: Projecto) => Projecto) => Projecto | null;
  /** O disco ficou com esta revisão enquanto o ecrã abria: o ecrã passa a gravar a partir dela. */
  acertar: (gravado: Projecto) => void;
}
const abertos = new Map<string, EcraAberto>();
/** O que se gravou em cada ficheiro sem ecrã aberto: um ecrã que o leu pouco antes ainda traz a versão anterior. */
const gravadosSemEcra = new Map<string, Projecto>();

/**
 * Muda o projecto `id` deste ficheiro, esteja ou não aberto: aplica-se ao ecrã que o tem (que o grava sozinho) ou, se
 * já ninguém o tem, ao ficheiro no disco, na fila das gravações. É para o que acaba tarde (análise, importação):
 * o `alterar` de um ecrã já fechado, ou que mudou de peça, perdia o resultado.
 * `mudar` recebe o projecto como está NESSE momento e pode ser chamada mais de uma vez: não pode ter efeitos.
 * Devolve o projecto mudado, ou `null` se o ficheiro já é de outro projecto.
 */
export async function alterarProjecto(
  caminho: string,
  id: string,
  mudar: (p: Projecto) => Projecto,
): Promise<Projecto | null> {
  const ecra = abertos.get(caminho);
  if (ecra) return ecra.aplicar(id, mudar);
  return porNaFila(caminho, async () => {
    const entretanto = abertos.get(caminho);
    if (entretanto) return entretanto.aplicar(id, mudar);
    const p = await projectoAbrir(caminho);
    if (p.id !== id) return null;
    const gravado = await projectoGravar(caminho, mudar(p));
    gravadosSemEcra.set(caminho, gravado);
    // Abriu-se um ecrã enquanto se gravava: leu a versão anterior, recebe a mesma mudança.
    const novo = abertos.get(caminho);
    if (novo?.aplicar(id, mudar)) novo.acertar(gravado);
    return gravado;
  });
}

/**
 * Para quem escreve no ficheiro do projecto sem ser por aqui (`capa_guardar`): espera a vez na fila das gravações e, se
 * houver um ecrã com o projecto aberto, junta-lhe o que ficou no disco e fá-lo gravar a partir da revisão nova.
 */
export async function gravarPorFora<T>(caminho: string, gravar: () => Promise<T>, juntar: (p: Projecto, noDisco: Projecto) => Projecto): Promise<T> {
  return porNaFila(caminho, async () => {
    const r = await gravar();
    const ecra = abertos.get(caminho);
    if (ecra) {
      const noDisco = await projectoAbrir(caminho);
      if (ecra.aplicar(noDisco.id, (p) => juntar(p, noDisco))) ecra.acertar(noDisco);
    }
    return r;
  });
}

/**
 * Projecto com gravação automática: cada alteração grava ~1,5 s depois da última (e nunca duas ao mesmo tempo).
 * `alterar` recebe uma função que devolve o projecto novo.
 */
export function useProjecto(caminho: string | null, inicial: Projecto | null) {
  const [projecto, setProjecto] = useState<Projecto | null>(inicial);
  const [estado, setEstado] = useState<EstadoGravacao>({ tipo: "por_gravar" });
  const sujo = useRef(false);
  const aGravar = useRef(false);
  const ultimo = useRef<Projecto | null>(inicial);

  useEffect(() => {
    // Entre ler o disco e chegar aqui, uma análise pode ter gravado: vale a versão mais nova.
    const semEcra = caminho ? gravadosSemEcra.get(caminho) : undefined;
    const aberto =
      inicial && semEcra && semEcra.id === inicial.id && semEcra.revisao > inicial.revisao ? semEcra : inicial;
    setProjecto(aberto);
    ultimo.current = aberto;
    // Um projecto aberto do disco já está gravado; um novo (revisão 0) ainda não.
    if (aberto && aberto.revisao > 0) {
      const em = new Date(aberto.gravado_em);
      setEstado({ tipo: "gravado", em: isNaN(em.getTime()) ? new Date() : em });
    } else {
      setEstado({ tipo: "por_gravar" });
    }
    // `caminho` muda sempre no mesmo passo que `inicial` (Corte.tsx).
  }, [inicial]);

  // As gravações fazem fila: cada uma espera pela anterior e usa a revisão que ela devolveu.
  // Sem isto, uma alteração feita durante uma gravação e logo seguida de sair do ecrã gravava com a
  // revisão antiga, o disco recusava («mais recente») e a alteração perdia-se sem aviso.
  /**
   * Última revisão que ESTE ecrã gravou, por ficheiro. Não é partilhada entre ecrãs: um ecrã com uma cópia antiga
   * tem de continuar a ser recusado pelo disco, senão passava por cima do trabalho mais novo.
   */
  const revisoes = useRef<Record<string, { revisao: number; gravado_em: string }>>({});
  const caminhoActual = useRef(caminho);
  caminhoActual.current = caminho;

  /** Grava `p` em `c`, com a revisão mais recente que este ecrã já gravou nesse ficheiro. */
  const gravarEm = useCallback(async (c: string, p: Projecto) => {
    const conhecida = revisoes.current[c];
    const enviar = conhecida && conhecida.revisao > p.revisao ? { ...p, ...conhecida } : p;
    const g = await projectoGravar(c, enviar);
    revisoes.current[c] = { revisao: g.revisao, gravado_em: g.gravado_em };
    return g;
  }, []);

  const gravarUmaVez = useCallback(async () => {
    const c = caminho;
    if (!c || !ultimo.current || caminhoActual.current !== c) return;
    aGravar.current = true;
    sujo.current = false;
    setEstado({ tipo: "a_gravar" });
    try {
      const gravado = await gravarEm(c, ultimo.current);
      // Só a revisão e a hora vêm do disco; o resto pode ter mudado enquanto se gravava.
      if (caminhoActual.current === c && ultimo.current) {
        const novo = { ...ultimo.current, revisao: gravado.revisao, gravado_em: gravado.gravado_em };
        ultimo.current = novo;
        setProjecto(novo);
        setEstado(sujo.current ? { tipo: "por_gravar" } : { tipo: "gravado", em: new Date() });
      }
    } catch (e) {
      sujo.current = true;
      setEstado({ tipo: "erro", mensagem: String(e) });
      console.error("Projecto não gravou:", e);
    } finally {
      aGravar.current = false;
    }
  }, [caminho, gravarEm]);

  /** Grava agora, depois da gravação que estiver a decorrer (nunca duas ao mesmo tempo). */
  const gravarAgora = useCallback(() => {
    return caminho ? porNaFila(caminho, gravarUmaVez) : Promise.resolve();
  }, [caminho, gravarUmaVez]);

  useEffect(() => {
    const t = setInterval(() => {
      if (sujo.current && !aGravar.current) void gravarAgora();
    }, 1500);
    return () => {
      clearInterval(t);
      // Ao sair do ecrã (ex.: para a Capa) ou ao trocar de projecto: grava o que ficou por gravar, DEPOIS da
      // gravação em curso e com a revisão que ela devolver. Guarda-se já o caminho e o projecto deste momento.
      if (sujo.current && caminho && ultimo.current) {
        sujo.current = false;
        const c = caminho;
        const p = ultimo.current;
        porNaFila(c, () => gravarEm(c, p)).catch((e) => console.error("Projecto não gravou ao sair do ecrã:", e));
      }
    };
  }, [gravarAgora, gravarEm, caminho]);

  const alterar = useCallback((f: (p: Projecto) => Projecto) => {
    if (!ultimo.current) return;
    const novo = f(ultimo.current);
    ultimo.current = novo;
    sujo.current = true;
    setEstado({ tipo: "por_gravar" });
    setProjecto(novo);
  }, []);

  // Diz aos outros que este ficheiro está aberto aqui (`alterarProjecto`). Fica depois do efeito que grava ao sair:
  // o que chegar a seguir a fechar vai para o disco, atrás dessa gravação.
  useEffect(() => {
    if (!caminho) return;
    const eu: EcraAberto = {
      aplicar: (id, mudar) => {
        if (ultimo.current?.id !== id) return null;
        alterar(mudar);
        return ultimo.current;
      },
      acertar: (g) => {
        revisoes.current[caminho] = { revisao: g.revisao, gravado_em: g.gravado_em };
      },
    };
    abertos.set(caminho, eu);
    return () => {
      if (abertos.get(caminho) === eu) abertos.delete(caminho);
    };
  }, [caminho, alterar]);

  return { projecto, alterar, estado, gravarAgora };
}
