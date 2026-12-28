# Formato do projecto do HN Estúdio — versões 1 e 2

Dono: frente F1 (primeiro corte). Código: `src-tauri/src/projecto/modelo.rs` (Rust, a fonte) e
`src/ecras/corte/projecto.ts` (tipos do ecrã). **Quem mudar o formato muda os dois e este documento no mesmo commit.**

## O ficheiro
- Um ficheiro JSON por peça, extensão **`.hnestudio`**, em UTF-8.
- Sítio por omissão: `Documentos/HN Estúdio/Projectos/<id>.hnestudio` (comando `projecto_caminho_por_omissao`).
  A cópia na pasta da peça no Drive guarda-se sozinha (F3; `docs/hub.md`, «O projecto guardado com a peça»). Ao lado do
  projecto fica `<ficheiro>.hub`, que diz a que ficheiro do Hub ele corresponde: não faz parte do formato.
- **Grava sozinho:** o ecrã usa `useProjecto` (em `projecto.ts`), que grava até 1,5 s depois de cada alteração.
- **Gravação atómica** (`projecto::gravar`): escreve `<ficheiro>.tmp`, força a escrita no disco, copia o ficheiro
  actual para `<ficheiro>.anterior` e só então troca. Se o computador desligar a meio, fica sempre um ficheiro bom.
- **`revisao`** sobe 1 a cada gravação. Se o ficheiro no disco tiver uma revisão **maior** do que a do projecto aberto
  (outra cópia gravou entretanto, ex.: sincronização do Drive), a gravação é **recusada** com «o projecto no disco é
  mais recente» — nunca se pisa trabalho mais novo.

## Regras
- **Tempos em milissegundos inteiros** (campos `_ms`). Nada de segundos com vírgula.
- O que não se sabe é `null`, nunca um valor inventado.
- `formato` é sempre `"hn-estudio-projecto"`; um JSON sem isto é recusado.
- `versao` é a do formato: **1**, ou **2** se o corte tiver hesitações («hum»), que um editor mais antigo não lê. Um ficheiro com versão maior é recusado («actualiza o HN Estúdio»).
  Campos **novos** entram com valor por omissão e **sem** subir a versão; só se sobe quando um campo muda de
  significado, com a migração escrita em `projecto::de_json`.
- Ao abrir e ao gravar o projecto é validado: ids de brutos e clips únicos, cada clip e sugestão aponta para um bruto
  do projecto, `saida_ms > entrada_ms`, `velocidade > 0`.
- O projecto **não guarda dados do Hub que lá vivem** (marca, tabela dos destinos, aprovação): só o id e a cópia do
  destino usado para o render (para o render ser reprodutível).

## Campos

| Campo | Tipo | O que é |
|---|---|---|
| `formato` | texto | `"hn-estudio-projecto"` |
| `versao` | número | versão do formato (1 ou 2) |
| `id` | texto | UUID v4 do projecto |
| `criado_em`, `gravado_em` | texto | RFC 3339 UTC |
| `revisao` | número | sobe a cada gravação |
| `peca` | objecto | `id_hub` (id da peça no Hub ou null), `titulo`, `marca`, `drive_pasta_id` |
| `destino` | objecto | `codigo`, `nome`, `largura`, `altura`, `fps`, `codec_video`, `volume_lufs`, `pico_real_dbtp` (por omissão −1). Por omissão: Reels 1080×1920, 30 fps, h264, −14 LUFS |
| `cadencia_por` | texto | quem escolheu `destino.fps`: `auto` (segue os brutos onde o destino aceita 25), `davi`, ou vazio num projecto de antes disto, onde não se mexe (`ecras/corte/cadencia.ts`) |
| `brutos[]` | lista | ficheiros filmados (abaixo) |
| `linha_do_tempo.faixas[]` | lista | `id`, `tipo` (`video`/`audio`), `nome`, `mudo`, `clips[]`, `musica` (abaixo) |
| `corte` | objecto | `transcricoes[]` e `sugestoes[]` (abaixo) |
| `legendas` | objecto | `estilo` e `blocos[]` (abaixo) |
| `som` | objecto | tratamento do som (abaixo); por omissão, nenhum |
| `capa` | objecto ou null | `tempo_ms` (fotograma na linha do tempo), `imagem` (caminho), `titulo` — escrito pela F4 |
| `motion` | objecto | `abertura`, `nome`, `fecho`, `pecas` e `marca` (ver abaixo) — escrito pela F4; desligado por omissão |
| `ia` | objecto | `planos` vistos e `decisoes` da IA (abaixo; `projecto/ia.rs`); vazio por omissão |
| `ritmo` | objecto | batidas da música e quem manda nos cortes (`projecto/ritmo.rs`); vazio por omissão |
| `imagem` | objecto | cor avançada, luz e efeitos por clip (`projecto/imagem.rs`); vazio por omissão. `acabamento` (`grao`, `halo`, `profundidade` e `cena`, a luz de publicidade, 0 a 100; `escolhido` = foi alguém que o pôs) vale para todos os planos; sem ele, nenhum. Lê-se com `imagem::do_clip` (Rust) ou `comAcabamento` (ecrã), que já o juntam |
| `sons[]` | lista | efeitos sonoros e vozes feitas por IA, por cima do vídeo (abaixo; `corte/sons.rs`); vazio por omissão |

### `brutos[]`
| Campo | O que é |
|---|---|
| `id` | id do bruto no projecto |
| `nome` | nome do ficheiro original (`C0012.MP4`) |
| `original.caminho` | caminho absoluto onde foi importado (disco externo do Davi). Não muda: se o ficheiro mudar de disco, o sítio novo fica no computador onde se achou (`corte::sitios`), e quem o abre pergunta a `arquivo::original` |
| `original.disco` | etiqueta do disco, para avisar «liga o disco X» (null se não se souber) |
| `original.tamanho_bytes`, `original.modificado_em`, `original.resumo` | para reconhecer o mesmo ficheiro se mudar de caminho. `resumo` é do conteúdo (`ia::guardado::chave`); falta nos importados antes de haver, e aí valem o nome e a data |
| `comprimido` | null, ou a cópia comprimida que sobe ao Drive (só os brutos da linha do tempo, completos; `corte::arquivo`): `caminho` neste computador, `nome` do ficheiro (o mesmo em qualquer computador e no Drive), `drive_id` (null = falta subir), `largura`, `altura`, `tamanho_bytes`, `codec`, `bits`. A cor não é convertida: vale `media.cor`. Quem lê um bruto usa `arquivo::fonte`: o original se estiver acessível (e tiver o tamanho certo), senão a cópia |
| `media` | o que o ffprobe leu: `duracao_ms`, `largura`, `altura`, `fps_num`/`fps_den`, `codec_video`, `bits`, `rotacao`, `audio` (`canais`, `taxa_hz`, `codec`) |
| `media.cor` | `curva` (`s-log3`, `rec709`, `hlg`… ou null), `gamut` (`s-gamut3.cine`…), `fonte` (`xml-sony`, `xml-sony-embutido`, `ffprobe`, `manual`) |
| `claquete` | null, ou `cena`, `take`, `plano` lidos do QR (F2 escreve aqui) |
| `ruido_da_sala` | null, ou `inicio_ms`, `fim_ms`: silêncio da sala no início do bruto (≥ 4,5 s sem fala), amostra de ruído detectada pela F2 e escrita na importação |

### `linha_do_tempo.faixas[].clips[]`
`id`, `bruto_id`, `entrada_ms` e `saida_ms` (no bruto; saída exclusiva), `posicao_ms` (na linha do tempo),
`velocidade` (1 = normal, 0,5 = câmara lenta a 50%). Duração na linha do tempo = (saída − entrada) / velocidade.
`cor` (null por omissão = só a conversão técnica para Rec.709, a cor real): ajuste à mão deste clip, com `exposicao` (stops,
−2 a 2), `contraste` (0,5 a 1,5; 1 não muda), `temperatura` (−100 fria a 100 quente), `tinta` (−100 verde a 100 magenta) e
`saturacao` (0 a 2; 1 não muda). A conta é a mesma na exportação (`corte/cor.rs`) e no visor (`corDoClip.ts`).
Por omissão há duas faixas: `v1` «Vídeo 1» e `a1` «Voz». Os clips de vídeo estão sempre encostados (sem buracos).
`por_cima` (não vem quando não há): ouve-se o `bruto_id` do clip e vê-se outro ficheiro, sempre à velocidade normal. `bruto_id` e `inicio_ms` dizem qual e
onde começa; partir ou aparar o clip pelo princípio anda também com o `inicio_ms`. `plano` e `cor` são o `id` e a cor do plano de quem fala que está por
baixo, para voltar igual quando se tira o de cima; `cor`, no clip, é a do que se vê. Ganha à `camara`. Se atravessa um corte da fala são dois clips seguidos,
e o segundo começa exactamente onde o primeiro acaba. Nunca se lê o campo à mão: `camaras::imagens` (Rust), `imagemDoPlano` e `imagensSeguidas` (ecrã).

`linha_do_tempo.editada_a_mao` (falso por omissão): o Davi dividiu, apagou, aparou ou trocou clips. Enquanto é falso, cada
decisão monta a linha do tempo do zero a partir das sugestões aceites; depois, cada decisão tira ou repõe só o seu trecho e
um bruto novo entra no fim (`src-tauri/src/corte/edicao.rs`).

### `linha_do_tempo.faixas[].musica` (faixas de áudio; `null` nas outras)
A faixa `m1` «Música» (criada quando o Davi escolhe uma música) não tem clips: toca desde o início da linha do tempo
até ao fim (ou até acabar o ficheiro). Campos: `caminho` (ficheiro no computador — o repositório nunca leva músicas),
`nome`, `duracao_ms`, `inicio_no_ficheiro_ms` (0), `volume_db` (−10, em relação à voz; nunca acima de 0), `entrada_ms` (1000, entrada suave),
`saida_ms` (2000, saída suave), `baixar_db` (12, quanto baixa enquanto se fala)
e `subir_db` (8, quanto sobe onde ninguém fala durante 3 s ou mais; 0 = não sobe; nunca passa a voz, e numa aula não se faz).
Campo novo com `#[serde(default)]`: a versão do formato não sobe. A mistura (`corte::musica`) baixa a música debaixo
da voz e o volume final continua a −14 LUFS com a música incluída.

### `som` (ecrã Áudio)
`limpar` (`nao` por omissão, `pouco`, `muito`: ruído de fundo), `realcar` (falso: mais presença e frases com volumes mais
próximos) e `voz_db` (0: volume da voz em relação à música, soma-se à distância entre as duas; sem música não tem efeito,
porque o volume final é o do destino). `voz` e `musica` são o som profissional de cada pista: `eq` (graves 90 Hz, corpo
350 Hz, presença 2,5 kHz, brilho 9 kHz, −12 a 12 dB), `comp`, `ess` (só na voz) e `eco`, de 0 a 100; tudo a 0 não muda. Campos novos com `#[serde(default)]`: a versão do formato não sobe. `corte::som` trata
o som inteiro de cada bruto uma vez, na cache das cópias, e o visor e a exportação usam esse mesmo som.

### `corte`
- `transcricoes[]`: `bruto_id`, `motor` (ex.: `ElevenLabs Scribe v2`, `whisper.cpp ggml-small`, `sem som`), `lingua`, `palavras[]` com `texto`,
  `inicio_ms`, `fim_ms`, `confianca` — tempos **no bruto** — e `silencios_ms` (lista de `[início, fim]` do som,
  pelo `silencedetect` do ffmpeg; as pausas sugeridas saem daqui porque os tempos por palavra do whisper.cpp são
  imprecisos), e `claude` (`null`, ou `modelo`, `takes[]` com `inicio_ms`/`fim_ms`/`motivo`, `inicios_legenda_ms[]`,
  `correccoes`, `alteracoes[]` com `inicio_ms`/`antes`/`depois` — o que o Claude propôs sobre o texto; as correcções já estão aplicadas em `palavras`, tempos intactos).
- `sugestoes[]`: `id`, `tipo` (`pausa`, `hesitacao`: um «hum» com o silêncio à volta, `take_repetido` ou `plano`: um plano, ou parte dele, que a IA deixou de fora), `bruto_id`, `inicio_ms`/`fim_ms` (no bruto — o trecho a
  tirar), `motivo` (texto para o ecrã), `estado` (`pendente`, `aceite`, `recusada`). A IA pode
  aceitá-las ao montar; cada uma fica ligada à escolha que a explica (`ia.decisoes`) e **desfaz-se**.

Cada transcrição tem `feita_em` (quando o motor respondeu). Durante a análise, cada uma fica logo guardada na pasta de dados
do editor (`transcricoes/<projecto>/<bruto>.json`): se o editor fechar a meio, ao abrir o projecto volta o que já se pagou.

As etiquetas de som sem fala que os motores escrevem («[música de fundo]», «(risos)») não são palavras: saem ao receber a
transcrição e ao abrir um projecto que já as tenha. A regra está num só sítio, `src-tauri/src/corte/fala.rs`.

### `legendas`
- `estilo`: `ligadas` (sim: se não, o vídeo sai sem legendas em nenhuma língua, e a fala não muda), `letra` (Montserrat), `tamanho_px` (64), `cor` (#FFFFFF), `cor_destaque` (#E60F7D, a palavra a ser dita),
  `cor_contorno` (#17171C), `margem_fundo_pct` (25), `max_palavras` (4 por linha), `maiusculas` (sim). Valores por
  omissão da marca Hit Nails; configuráveis.
- `textos[]`: palavras corrigidas à mão: `bruto_id` e `inicio_ms` (no bruto) dizem qual é a palavra, `ouvido` o que o motor
  ouviu e `texto` o que se escreve (pode ter mais do que uma palavra; vazio = não se escreve). A transcrição não muda.
- `blocos[]`: `inicio_ms`, `fim_ms`, `texto`, `palavras[]` — tempos **na linha do tempo**.

### `origem` (não vem num projecto normal)
Só num vídeo curto tirado de uma gravação (`corte/excerto.rs`): `caminho` e `titulo` do projecto da gravação, `inicio_ms` e `fim_ms` no bruto de lá, `bruto_id` (o ficheiro
do som cortado, neste projecto) e `ouve_se_ms` `[de, até]`, o que é do trecho nesse ficheiro. Um vídeo que se junte depois não perde pontas. O ficheiro corta-se do original sem voltar a comprimir a imagem, por isso começa na imagem
completa anterior e traz uns segundos a mais; o que está fora de `ouve_se_ms` está calado e a sugestão de cortes tira-o sempre. Ficam em `curtos/`, na pasta de dados do
editor. A transcrição vai já com ele, e os textos corrigidos, a marca e as câmaras também.

### `gravacoes[]` (várias câmaras; frente ritmo)
Uma aula filmada por várias câmaras ao mesmo tempo. **Regra: a linha do tempo está presa ao som.** `clip.bruto_id`, `entrada_ms` e `saida_ms`
são do ficheiro que dá o som, sempre; `clip.camara` diz só que imagem se vê (sem ele, a da câmara do som). Cortes, legendas, capítulos e som
não sabem que há câmaras.
- `confirmada`: enquanto for falso é só uma proposta, e cada bruto continua por si. `recusada`: alguém disse que não são da mesma aula.
- `som`: `id` da câmara, ou do gravador, que dá o som do princípio ao fim. Só os ficheiros dela se transcrevem e se cortam.
- `camaras[]` (pela ordem das teclas 1, 2, 3): `id`, `nome`, `cor` (acerto da câmara; a cor posta à mão num plano ganha) e `ficheiros[]`
  (`bruto_id`, `inicio_ms`, `relogio`, `acerto` = `som`, `hora`, `mao` ou vazio, `aviso`). Tempo da aula = `inicio_ms` + ms do ficheiro × `relogio`.

**Quem lê a imagem** de um plano usa `camaras::imagem(&p, &clip)` (Rust) ou `imagemDoPlano(p, clip)` (ecrã): devolve o mesmo plano a apontar para o
ficheiro que se vê, com a mesma duração. **Quem lê o som** usa o plano tal como está. `vistas(p, clip)` dá todas as câmaras de um plano, e
`imagem: null` nas que não gravavam aí. Para trocar: `camarasTrocar(p, trocas)` (ecrã) ou `camaras::com_trocas(&p, &trocas)` (Rust), com o
trecho em tempos do som; parte os planos e leva os efeitos com eles.

### `som.ambiente` (frente ritmo)
Verdadeiro nos projectos novos, falso nos antigos: a sala de cada plano prolonga-se até 0,24 s para cada lado do corte, só com som do
bruto onde se sabe que não há palavras (`src-tauri/src/ritmo/desenho.rs`).
Os sons das transições (`imagem.transicoes[].som`: `ligado`, `volume_db` de −24 a 6) escolhem-se pelo `codigo`, em `ritmo/sons.rs`: feitos por
contas, no corte da janela que sai mesmo, 10 dB mais baixos onde alguém fala. Na `aproximacao` cala-se tudo 90 ms antes do corte, se ninguém falar aí.

### `som.momentos` (frente ritmo)
Os sons próprios de um vídeo com a luz de publicidade (`imagem.acabamento.cena` acima de 0); fora disso não contam. Não está no ficheiro = ainda
ninguém os pôs, e um projecto antigo sai como saía. `luz` (a luz a acender, no princípio), `gama` (o corte para o último plano) e `logotipo` (o
cartão do fim) têm `ligado` e `volume_db` (de −24 a 6; 0 = o certo para este vídeo), e `fecho_da_musica` diz se a música acaba numa batida, no
logótipo, com silêncio até ao fim do cartão. **Os instantes não se guardam:** saem da linha do tempo, da música e do cartão, em
`src-tauri/src/ritmo/momentos.rs`; onde alguém fala não há som nenhum. Sem voz, acertam-se pelo volume da música à volta. O visor recebe o mesmo
ficheiro de sons e o mesmo fecho (`musica_no_visor`, campo `acaba`). As receitas não os levam.

### `ritmo` (frente ritmo)
`ficheiro` (a música a que as batidas pertencem: se for outra, voltam a contar-se), `bpm`, `batidas_ms[]` e `fortes_ms[]`
(tempos no **ficheiro** da música; na linha do tempo, tirar `musica.inicio_no_ficheiro_ms`), `manda` (`voz`, `misto` por
omissão, `musica`), `encaixar` (falso: os cortes seguem as batidas), `acertos[]` (`clip_id`, `antes` e `depois` =
[entrada, saída] no bruto: o que a música mudou, para se partir sempre dos cortes de origem), `receita_id`, `visual` (`cor` e `imagem` da
receita, para os planos que se montarem depois de a escolher; `null` = nada; o que é só de cada plano, como o `recorte`, o `movimento` ou a
estabilização, não conta aqui), `origem` e `licenca` da
música (escritas pelo Davi), e `fontes[]` (`bruto_id`, `origem`, `licenca`, `feito_com_ia`): os brutos que não foram
filmados. O Entregar avisa se faltar uma licença ou se houver no vídeo imagem feita com IA.
As propostas por objectivo (receita, som, começos, ideias de texto e cuidados da tradução) estão em
`src-tauri/src/ritmo/objectivos.json`; não se gravam no projecto e só valem quando alguém carrega.
`versoes`: os outros vídeos que saem do mesmo projecto. `aberturas[]` (ids dos clips que servem de início, além do que está),
`linguas[]` (além do português; hoje só `es`) e `traducoes[]` (`lingua`, `lida_por` = quem a leu, `null` = ninguém, e `frases[]` com
`chave`, `original` e `texto`). Uma frase só serve enquanto o `original` for o que está no vídeo; corrigir à mão limpa `lida_por`.
As versões fazem-se na hora de exportar (`src-tauri/src/ritmo/versoes.rs`) e não ficam gravadas: a linha do tempo é sempre a do
vídeo principal. Os cortes encaixam-se em `src-tauri/src/ritmo/encaixe.rs`: só andam pelo silêncio, os planos trancados não se
tocam, e com `editada_a_mao` só a pedido. O vídeo final só depende do que ficou na linha do tempo.

`compassos[]` (`ms`, `db`: o volume de cada compasso), `pausas_ms[]` (`[início, fim]`: onde a música se cala) e `entradas[]` (`ms`, `forca`: onde ela
entra com força) contam-se com as batidas (`src-tauri/src/ritmo/partes.rs`), em tempos do ficheiro da música. Num vídeo de publicidade servem para
escolher `musica.inicio_no_ficheiro_ms`, para a entrada mais forte cair no primeiro instante da gama ou, se não der, no logótipo
(`src-tauri/src/ritmo/entrada.rs`): anda a música, e cada corte só uns centésimos de segundo, para ficar em cima da batida dele.
`remate` (`ms`, `cauda_ms`: o último golpe da música e quanto fica a soar; falta se ela desaparece devagar ou corta a meio) serve para o mesmo nos
outros vídeos: o golpe cai quando entra o cartão ou no fim, e `musica.saida_ms` encurta para não o apagar.
`inicio_por` diz quem escolheu o início: `montagem`, ou `davi`, e aí só se mexe a pedido; se não está no ficheiro, um início diferente de 0 é do Davi.
Campos novos com `#[serde(default)]`: a versão do formato não sobe.

`certificado` (o ficheiro do certificado da licença, neste computador) e `feito_com_ia` são da música; cada uma das `fontes[]` tem os seus.

### `sons[]` (Envato)
`id`, `tipo` (`efeito` ou `voz`), `caminho`, `nome`, `duracao_ms`, `clip_id` e `no_bruto_ms` (o instante do plano em que começa: se os
cortes antes dele mudarem, o som anda com o plano; se o plano sair do vídeo, o som cala-se; se outro plano ficar com esse instante, o som passa
para ele), `volume_db` (0 = o volume certo ao lado do
resto), `origem`, `licenca`, `certificado` e `feito_com_ia`. Juntam-se numa pista só, na cache, que o visor toca e a exportação mistura.
Debaixo de uma `voz`, o resto do som baixa 12 dB.

### `objectivo` (frente «olhos»)
`codigo` (`tecnica`, `produto`, `falar`, `aula`, `promocao`, `evento`, `testemunho`, `humor`, `aviso`, `outro`; vazio = por definir),
`texto` (só no `outro`, por palavras do Davi) e `por` (`ia` = proposto, muda com o título e com o que se vir; `davi` = não se mexe).
A lista é aberta: um código que o editor não conhece trata-se como `outro`. As fichas (o que procurar, montar, cortar e conferir em cada
objectivo) estão **só** em `src-tauri/src/ia/objectivos.json`, lido pelo motor e pelo ecrã. Projecto antigo = por definir, com o corte de sempre.

### `ia` (frente «olhos»)
`percebido` (null ou): para que é o vídeo e como foi filmado, de uma vista de olhos a tudo antes de ver em pormenor (`ia/perceber.rs`; paga-se uma vez). `base` (de que
material se percebeu: se mudar, pergunta-se outra vez), `objectivo` (um código), `certeza` (`alta`, `media`, `baixa`), `porque` (dito ao Davi), `titulo` (o que se escreve nos
primeiros segundos; vazio = não havia de onde o tirar), `brutos[]` (`bruto_id`, `como`: `para_a_camara`, `conversa`, `sala`, `ecra`, `maos`, `produto`, `ambiente`, `ja_montado`;
`na_mao`), `pessoas[]` (`bruto_id`, `nome`, `funcao`: só se o nome se ouviu ou está escrito no Hub), `falta` (o que faltou filmar), `publicacao` (o texto que se vai publicar) e `cartao[]`
(até 3 linhas para o cartão do fim: a data, o local e a inscrição, só bocados seguidos do que se recebeu).

`planos[]`: o que se viu em cada bruto. `id`, `bruto_id`, `inicio_ms`/`fim_ms` (no bruto), `descricao`, `etiquetas[]` (minúsculas,
sem acentos), `papel` (`fala`, `processo`, `resultado`, `produto`, `demonstracao`, `quadro`, `reaccao`, `publico`, `espaco`, `ambiente`, `grafismo` ou `descartar`), `foco` (`[x, y, largura,
altura]` de 0 a 1, ou null), `marcas_de_outros[]`, `duvida` (o que a IA não conseguiu ver; vazio = nada).
Há dois desfoques diferentes: `desfocado[]` mede-se no computador e são trechos em que **nada** está nítido; `assunto_desfocado`
é a IA que o diz, quando o nítido é outra coisa. A IA dá uma nota a **cada imagem** (`ia/ver.rs`, `Nota`): `preparacao[]` são os trechos
que não podem aparecer (mãos a enquadrar o produto, câmara a focar), `fraco[]` os que só servem à falta de melhor, e `melhor_ms[]` os momentos
que ela escolheria primeiro. Sem fala, `preparacao` nunca entra na montagem, e `fraco` só entra se não houver 30 s de imagem boa
(`ia/montar.rs`, `maus`).

Quem monta lê texto e não vê nada. Por isso, depois de escolher, a IA **olha de perto para os planos escolhidos** (`ia/conferir.rs`): uma imagem
a cada 800 ms, até 3 pedidos. O computador encurta à volta das boas, troca por uma reserva o plano que não tem nenhuma, ou tira-o. O que se viu
mau junta-se a `fraco` (`comMalFilmado`), para a música não o voltar a pôr ao acertar os cortes. Não se faz nas aulas nem com várias câmaras; as
versões (`propostas.rs`) e os pedidos por palavras (`pedir.rs`) usam as notas, mas não são vistos de perto. Os trechos pretos entram como planos com `papel` `descartar` e não vão à IA.

`capitulos[]`: só nas aulas. `bruto_id`, `inicio_ms` (no bruto) e `titulo` de cada assunto. `frases[]` é igual, nos objectivos com `frases` na ficha (com alguém a falar, só nos planos sem fala), e pode ter `lido` (o nome que a IA leu no produto desse plano): o que a
IA propõe escrever por cima; só vão para o vídeo quando o Davi as põe (`motion.pecas`).

`critica` (null ou): o que o espectador crítico disse (`ia/espectador.rs`). `resumo` e `pontos[]`: `aos_ms`, `o_que`, `porque`, `correccao`, `accoes[]`
(mudanças presas a trechos dos brutos; vazia = faz-se à mão) e `estado` (vazio, `feito` ou `recusado`; o recusado não volta a ser dito).

`visto` (null ou): se alguém viu o vídeo **depois de acabado** (`docs/motor-da-imagem.md`, «A IA vê o vídeo acabado»). `estado` (`bom`, `mau` ou `nao_visto`), `visto_em`,
`porque` (só em `nao_visto`), `edicao` (resumo do que se via quando foi visto, `edicaoDoVideo` em `ecras/ia/visto.ts`), `planos[]` e `resto` (o mesmo resumo, plano a plano e
sem o sítio de cada um, e o do que é do vídeo todo: se só mudaram planos, a IA vê só esses, `porVer`; faltam nos projectos de antes, e aí vê tudo) e `defeitos[]`: `id`, `tipo` (`maos`, `desfocado`,
`a_tremer`, `repetido`, `frase`, `cortado`, `plano_errado`, `mal_filmado` = chumbado antes de montar e entrou por não haver melhor, `por_medir`), `aos_ms` e `clip_id` (no
vídeo como estava), `trecho` (no bruto do plano, o do som), `imagem` (o trecho que se via, que por cima de quem fala é de outro ficheiro: é por ele que se procura o defeito
no vídeo de agora, e trocada ou tapada a imagem o defeito sai; falta nas frases e nos projectos de antes, e aí vale o `trecho`), `o_que` e `estado` (vazio = por decidir, `corrigido` ou `aceite`).
Não se lê o `estado` do `visto` à mão: quem sabe se ainda vale é `juizo` (`visto.ts`). Fica fora do «Desfazer», e um defeito corrigido cujo trecho volta ao
vídeo volta a contar.

`propostas[]`: montagens diferentes do mesmo material (`ia/propostas.rs`). `id`, `nome`, `ideia`, `duracao_ms`, `clips[]` (trechos, para a ver sem a
escolher), `fala_fora[]` (o que se diz e não ficou), e as `sugestoes`, `decisoes`, `capitulos` e `frases` que passam a valer se for escolhida. `em_uso` é o
`id` da que está no vídeo; `propostas_nota` diz porque são menos; `propostas_base` diz de que material saíram (se mudou, não servem).

`decisoes[]`: cada escolha da IA. `id`, `area` (`corte`, `ritmo`, `cor`…), `titulo`, `viu`, `ouviu`, `fez`, `estado` (`feita`,
`desfeita` ou `pergunta`), `trancada`, `clip_ids[]`, `sugestao_ids[]` e `ordem[]`. Nas de `corte` (`ia/montar.rs`):
- `sugestao_ids` são os cortes da escolha em `corte.sugestoes`. Desfazer troca-os: o que saiu volta e o que se guardou sai. Numa
  `pergunta` estão pendentes, e por isso não se exporta sem resposta.
- `ordem` só existe na escolha «Mudei a ordem»: trechos dos brutos (`bruto_id`, `inicio_ms`, `fim_ms`) pela ordem em que ficam.
- `abre` só existe na escolha que abre o vídeo na textura (`imagem/textura.rs`): `clip_id`, `trecho`, `movimento` (`tipo: "abrir"`) e `produto` de um clip a mais, que
  a linha do tempo põe antes de todos enquanto a escolha estiver `feita`. O `id` começa por `abre-`, também quando só passou um pormenor já filmado para a frente (`ordem`).
- `pedido`: nasceu de um pedido por palavras (`ia/pedir.rs`). Nasce trancada; só outro pedido, ou o «Desfazer», lhe mexe.
- `saiu`: se o que esta escolha tirou pode ir para o lugar de um plano que saia mais tarde. `repete` (mostra o mesmo que outro que ficou): só à falta de melhor. `nao_serve`
  (não é deste vídeo, ou está mal): nunca. Vazio: pode.
- `habito`: que género de escolha é (`ordem`, `aparar`, `silencio`, `pausas`, `marca:<nome>`), para aprender com o que o Davi lhe
  muda. Vazio = não conta. O que se aprende fica em `aprendido.json`, na pasta de dados do editor, e nunca sai do computador.
- Montar outra vez só refaz as escolhas `feita` ou `pergunta` que não estão trancadas. Um corte que o Davi decida um a um sai da
  escolha e deixa de ser da IA. Com `editada_a_mao`, a IA não monta.

Escolhas entre os planos (`ia/passagens.rs`, `ia/camara.rs`, `ia/por_cima.rs`), por `area`:
- `passagem`: `passagem` é a transição como a IA a escolheu; a que vale é a de `imagem.transicoes[]` (`por: "ia"`). Se lá não está, o Davi tirou-a.
- `movimento`: `movimento` = `{ clip_id, movimento }`, como a IA o escolheu (`ia/movimentos.rs`); o que vale é o de `imagem.clips[]`.
- `enquadramento`: uma só por projecto (`ia/enquadrar.rs`). `enquadramentos[]` = `{ clip_id, movimento }`, com `tipo: "fixar"`. Vale nos `clip_ids`;
  um plano que está em `enquadramentos` e não em `clip_ids` foi o Davi que o tirou, e não volta.
- `velocidade`: `velocidade` = `{ clip_id, velocidade }` (`ia/velocidades.rs`); o que vale é o de `imagem.clips[]`.
- `camara`: `trocas[]` (o que se passou a ver) e `antes[]` (o que se via; `camara` vazia = a do som), em tempos do bruto do som.
- `por_cima`: o plano que se mostra enquanto se fala (`ia/por_cima.rs`). `por_cima` = `{ bruto_id, inicio_ms, fim_ms, de }`, em tempos do bruto do SOM, e em
  `de` o trecho que se vê. A montagem deixa-o em `proposta`; põe-se (`feita`) com os cortes já nas batidas, e os `clip_ids` são os que o mostram. Está aqui
  e não só nos clips porque a linha do tempo se monta de novo a cada mudança. Um `desfeita` ou trancado, com a mesma imagem, não volta a ser proposto.
  Numa `desfeita`, `por_cima.cor` é a cor que o plano tinha, para voltar com ela (não vem quando não havia), e `por_cima.saiu_com_o_corte` diz que se
  desfez com o corte que o guardava (`vai por cima de quem fala`), e que é com ele que volta (não vem quando é falso). Enquanto a escolha existir, os
  clips `<id>-p…` e `<id>-d…` guardam os efeitos em `imagem.clips[]`, mesmo fora da linha do tempo. É também por ela que um corte da fala, ao desfazer-se numa linha do tempo
  mexida à mão, devolve ao plano o que lhe tinha tirado.
- `falta`: `falta` diz o que se punha antes do clip `clip_id`: `que` = `filmado` (com `trecho`), `desenho` ou `gerado` (com `texto`). `estado` é `proposta` até o Davi decidir.

`curtos[]` (não vem quando não há): os vídeos curtos que se podem tirar desta gravação, do mais forte para o mais fraco dentro de cada procura
(`ia/curtos.rs`; `src/ecras/ia/curtos.ts`). Cada um: `id`, `bruto_id` (o que dá o som), `inicio_ms` e `fim_ms` no bruto, `titulo`, `objectivo`, `porque`, `contra`
e, depois de se fazer, `caminho` (o projecto dele, neste computador). `curtos_nota` diz porque são poucos, ou porque não há nenhum, na última procura. A ordem é uma opinião sobre o que se diz: não há nota nem previsão.

O que se viu fica também em `vistos/<chave>.json`, na pasta de dados do editor. A chave sai do conteúdo do ficheiro: o mesmo
bruto noutra peça, ou com outro nome, não se paga outra vez. É também aí que se procura («Procurar um plano»). Cada plano guarda com que
objectivo (`visto_para`) e com que regras dele (`regras`, o `regras_de_ver` da ficha) foi visto. Quando as regras de um objectivo mudam, sobe-se esse
número: o editor oferece ver outra vez, com o custo, e nunca o faz sozinho. Subir a `RECEITA` (`ia/guardado.rs`) paga-se em todos os objectivos sem perguntar.

O que o Scribe ouviu e o que a IA leu também servem às outras peças deste computador: estão em `transcricoes/pagos/` (`Pago`, em `corte/bocados.rs`).
O ouvido procura-se pelo conteúdo do ficheiro; a leitura, pelas palavras, pelas regras do objectivo e pelo modelo. Mudar qualquer destes é outra
leitura. «Analisar de novo» e ler outra vez vão sempre à IA. Ficam os 500 mais novos. O que se corrige à mão está só no projecto.

### `motion`
`abertura` (título por cima do vídeo), `nome` (nome e função, por cima das legendas) e `fecho` (cartão com o logo). Cada um:
`ligado` (não), `texto`, `texto_2` (função; chamada do fecho), `inicio_ms` (na linha do tempo; sem uso no fecho),
`duracao_ms`, `cor` (#RRGGBB ou `null` = a primeira da marca), `logo_id` (do Hub, só no fecho), `imagem` (PNG transparente
do tamanho do destino, em `<projecto>-motion/`) e `desenho` (com que dados se desenhou; `null` = por desenhar, e não
deixa exportar). O visor mostra esse PNG e a exportação sobrepõe-no, com 0,4 s de entrada e de saída; o que começa nos 0 ms já lá está inteiro na primeira imagem. O **fecho
acrescenta** a sua duração ao fim do vídeo, com a última imagem parada por baixo: nunca tapa fala. Os tempos estão em
`src-tauri/src/motion/mod.rs` e em `src/ecras/motion/tempos.ts`, e têm de ser iguais. Campo novo com `serde(default)`: a
versão do formato não sobe.

`pecas[]` (não vem quando não há): aberturas de capítulo, nomes de passo e frases. Cada uma tem `id`, `tipo` (`capitulo`, `passo`, `frase` ou `nome`), `bruto_id`,
`no_bruto_ms` (onde a parte começa, no bruto), `por` e os campos de um elemento, sem usar `inicio_ms` nem `texto_2`. Presas ao bruto, seguem o plano
quando se remonta ou se troca a ordem. O número conta-se pela ordem no vídeo e uma sozinha não o leva. A que ficar num trecho cortado não se vê. Cada
uma acaba antes de a seguinte começar (`pecas` em `motion/mod.rs`, `ondeFicamAsPecas` em `tempos.ts`: as mesmas contas). Uma `frase` não leva
número, sai com o plano em que está, e desenha-se onde a IA viu que o produto não está (`ecras/motion/sitio.ts`): o sítio faz parte de `desenho`,
por isso mudar o movimento da câmara ou o plano desenha-a de novo. O `texto` do fecho pode ter várias linhas, separadas por « · ». Um `nome` (`texto` é a pessoa, `texto_2` o que ela faz) é em baixo, não encurta nem
é encurtado pelas outras, e sai quando o vídeo passa a outro ficheiro.

`marca` (não vem enquanto ninguém a pôs nem tirou): o logótipo pequeno em branco, em baixo à esquerda, do princípio ao fim. Usa `ligado`, `logo_id`,
`imagem` e `desenho` de um elemento, e `por`: `ia` enquanto segue o objectivo (`marca_fixa` na ficha: hoje só a técnica), `davi` assim que ele a liga, a
desliga ou lhe escolhe o logótipo. Liga-se sozinha já com a imagem feita, e só se a peça tiver marca no Hub; um vídeo exportado e igual ao projecto não
muda. Serve o primeiro logótipo sem fundo (`medirLogo`); se nenhum servir, o nome da marca em letra. Fica por cima do que as redes tapam e, se houver
fala, por cima das legendas. Sai enquanto se lê o `nome` ou uma peça `nome`, e o cartão do fecho tapa-a.

### `imagem.clips[]` (cor avançada, acabamento e efeitos; `docs/motor-da-imagem.md`)
`clip_id` diz de que clip é; sem entrada, o clip não tem nada disto. Aplica-se depois do `cor` do clip. Um clip dividido ou
montado outra vez herda a entrada do antigo (`edicao.ts`).
- `rodas` (null ou `sombras`, `meios`, `luzes`, cada uma `[R, G, B, brilho]` de −1 a 1) e `curvas` (quatro listas de pontos
  `[entrada, saída]` de 0 a 1: todos os canais, R, G, B; vazia = recta).
- `uma_cor` (null ou): `centro` (0 a 360°), `largura` (5 a 90°) e `minimo` (0 a 1, quão viva) dizem que cor é; `tom` (−60 a 60°),
  `forca` e `luz` (−100 a 100) o que lhe acontece.
- `nitidez`, `cantos` e `grao`: 0 a 100.
- `produto` (omitido se não se mediu): onde está o produto, para a luz de publicidade e para as frases: x, y, largura e altura, de 0 a 1 no fotograma do bruto.
- `camadas[]` (efeitos; a última fica por cima): `id`, `tipo` (`brilho`, `nome`, `titulo`, `zoom`; o `po` e o `flash` de projectos antigos já não se desenham), `ligada`, `texto` e `cor`
  (do nome), `mistura` (`normal`, `ecra`, `somar`, `escurecer`, `sobrepor`), `segue`, `pulsar` (0 a 40 %, em cada batida de `ritmo`),
  `desfoque` e `chaves[]`: `propriedade` (`x`, `y` em % do quadro; `escala`, `opacidade` em %; `rotacao` em graus), `tempo_ms` (no
  clip), `valor` e `curva` (cubic-bezier até à chave seguinte; null = linear). Uma chave só é um valor fixo.
- `camadas[]` pode ainda ter `mascara` (omitida = por cima de tudo): `camada` (`fundo` = por trás da pessoa, `pessoa`, `frente`), `inverter` e
  `suavizar` (0 a 100). Só conta com o plano separado. O tipo `titulo` são letras grandes, com a cor em `cor` (null = branca).
- `seguir` (null ou): `pontos[]` `[ms no bruto, x, y]`, de 0 a 1 no fotograma do bruto, e `perdida_ms[]`. Parte de `ia.planos[].foco`
  (caixa x, y, largura, altura, de 0 a 1 no fotograma do bruto) ou de onde o Davi carregou.
  `sem_ver_ms[]` diz de quando a quando não se viu a unha (ms do bruto) e `bruto_id` de que bruto é o caminho.
  `assunto` diz o que se segue: `unha`, `cara`, `maos`, `produto`, `quadro` ou `zona`; vazio = unha.
- `luz[]` (uma por `zona`; hoje só `unha`, que é a que vai atrás de `seguir`, seja qual for o assunto; as outras guardam-se e não se desenham): `ligada`, `forca`, `escurecer` (0 a 100),
  `temperatura` e `tinta` (−100 a 100), `tamanho` (largura da oval, % do vídeo), `forma` (altura, % da largura), `angulo`,
  `suavidade`, `x`, `y` (% do quadro, a contar da unha) e `chaves[]` só com `opacidade` (a força ao longo do tempo).
- `separacao` (omitido se não houver): a pessoa e o fundo tratados à parte. `ligada`, `bruto_id`, `de_ms` e `ate_ms` (o trecho do bruto que se
  analisou; fora dele não há camadas), `qualidade` (`boa`, `fraca` ou `ma`, que não se usa), `porque`, `ambiente` (`suave`, `estudio`, `marca` ou vazio),
  `tipo` (`mesa` = mãos e objectos contra a mesa; senão pessoa), `frente` (há quem esteja à frente, como o público),
  `forca` e `desfocar` (0 a 100), `por` (`ia` ou `davi`) e `luzes[]`: `id`, `camada` (`pessoa`, `fundo`, `frente`), `tipo` (`principal`, `contraluz`, `cor`), `ligada`,
  `forca`, `temperatura`, `tinta` (−100 a 100), `cor` (`#RRGGBB`, só no tipo `cor`), `tamanho` (mancha, % da largura; 0 = a camada toda), `suavidade`,
  `x`, `y` (% a contar do meio), `angulo` (de onde vem: 0 direita, 90 baixo) e `relevo` (0 a 100). `foco` (omitido = não há): `ligado`, `abertura` (0 a 100) e
  `chaves[]` com `tempo_ms` (no clip), `onde` (a distância nítida, 0 a 1; null = na pessoa) e `curva`; ligado, `desfocar` não conta. As máscaras **não** vão no projecto: ficam na cache
  deste computador e refazem-se a partir do bruto, também antes de exportar.

- `recorte` (omitido = corta-se o mesmo dos dois lados): que parte se vê de um bruto que não tem a forma do vídeo. `centro` ([x, y] de 0 a 1 no
  fotograma do bruto, já rodado: o ponto que fica ao meio; a janela nunca passa da borda), `bruto_id` (de que bruto é: se o plano passar a mostrar outro, não conta) e `por`
  (`ia`: escolhido em `ia/recortar.rs` a partir de `ia.planos[].foco`, refaz-se em cada montagem; ou `davi`, que não se mexe). A conta é `realizar::parte_vista`, igual a `parteVista`
  no ecrã (`imagem/medidas.ts`): tudo o que passa do bruto para o quadro usa uma delas.
- `movimento` (null = câmara parada; `imagem/realizar.rs`): `tipo` (`aproximar`, `golpe`, `recuar`, `acompanhar`, `fixar`: quieta, com o `foco` posto em `alvo`, de 0 a 1 no quadro do vídeo; ou `abrir`: um recorte apertado, com o `foco` em `alvo`, que recua devagar), `inicio_ms` e `fim_ms` no
  clip, `quanto` (tamanho com a câmara mais perto, 1,05 a 1,6; em `abrir`, até 3,5), `foco` ([x, y] de 0 a 1 no fotograma do bruto que se vê), `curva`
  (cubic-bezier; null = a do tipo), `desfoque` (rasto do movimento), `porque` (dito ao Davi) e `por` (`ia`, `davi` ou `montagem`: a câmara lenta da publicidade, ou um `fixar` sem `alvo` num corte a meio da fala (`ia/saltos.rs`), que se refazem em cada montagem). Só `tipo`,
  tempos, `quanto` e `foco` são precisos. O que se usa é limitado por `realizar::limite`: os píxeis do bruto e o que a IA viu, que nunca se corta. As excepções são a da `montagem`, até 1,1, e a de `abrir`.
- `parada` (omitido se falso): alguém quis a câmara parada neste plano, e nenhuma montagem a volta a pôr a andar.

- `velocidade` (null = sempre igual; `imagem/tempo.rs`): `inicio_ms` e `fim_ms` do trecho no clip, `quanto` (vezes a velocidade do clip, 0,4 a 3),
  `porque` e `por`. **O clip dura o mesmo**: `saida_ms` não muda, e o que se vê acaba antes dela (a abrandar) ou depois (a acelerar, se sobrar
  bruto). O que se usa é limitado por `tempo::limite`: nada com fala ou por ouvir, e só se abranda até haver uma imagem filmada por cada uma do vídeo.

`imagem.transicoes[]` (passagens entre planos, `imagem/transicoes.rs`): `clip_id` do clip que **entra**, `codigo` (`movimento`, `foco`,
`aproximacao`, `luz`), `duracao_ms` (240 a 1200), `corte` (parte da duração antes do corte, 0,2 a 0,8), `direcao` (graus: 0 direita, 90 baixo,
180 esquerda, 270 cima), `centro` (0 a 1), `aceleracao` (2 a 6), `por` e `som` (`ligado`, `volume_db`). A linha do tempo não mexe: usa-se a imagem que sobra no
bruto de cada lado. O que sai de facto, já encolhido ao que há, é `transicoes::janelas`; sem espaço, é corte seco.

## Exemplo mínimo
```json
{
  "formato": "hn-estudio-projecto",
  "versao": 1,
  "id": "6f1c…",
  "criado_em": "2026-12-21T17:00:00.000Z",
  "gravado_em": "2026-12-21T17:05:00.000Z",
  "revisao": 12,
  "peca": { "id_hub": null, "titulo": "Reel de exemplo", "marca": null, "drive_pasta_id": null },
  "destino": { "codigo": "reels", "nome": "Instagram Reels", "largura": 1080, "altura": 1920, "fps": 30,
               "codec_video": "h264", "volume_lufs": -14, "pico_real_dbtp": -1 },
  "brutos": [{ "id": "b1", "nome": "C0001.MP4",
               "original": { "caminho": "E:/brutos/C0001.MP4", "disco": "EXTERNO", "tamanho_bytes": 1, "modificado_em": null },
               "comprimido": null,
               "media": { "duracao_ms": 48000, "largura": 3840, "altura": 2160, "fps_num": 25, "fps_den": 1,
                          "codec_video": "h264", "bits": 10, "rotacao": 0,
                          "cor": { "curva": "s-log3", "gamut": "s-gamut3.cine", "fonte": "xml-sony" },
                          "audio": { "canais": 2, "taxa_hz": 48000, "codec": "pcm_s16be" } },
               "claquete": null }],
  "linha_do_tempo": { "faixas": [
    { "id": "v1", "tipo": "video", "nome": "Vídeo 1", "mudo": false,
      "clips": [{ "id": "c1", "bruto_id": "b1", "entrada_ms": 1200, "saida_ms": 9800, "posicao_ms": 0, "velocidade": 1 }] },
    { "id": "a1", "tipo": "audio", "nome": "Voz", "mudo": false, "clips": [] }] },
  "corte": { "transcricoes": [], "sugestoes": [] },
  "legendas": { "estilo": { "letra": "Montserrat", "tamanho_px": 64, "cor": "#FFFFFF", "cor_destaque": "#E60F7D",
                            "cor_contorno": "#17171C", "margem_fundo_pct": 22, "max_palavras": 4, "maiusculas": true },
                "blocos": [] },
  "capa": null
}
```
(`motion` pode faltar: fica tudo desligado.)

## Comandos (Tauri)
| Comando | Argumentos | Devolve |
|---|---|---|
| `projecto_novo` | `titulo`, `destino` (opcional) | projecto novo, não gravado |
| `projecto_abrir` | `caminho` | projecto (validado e migrado) |
| `projecto_gravar` | `caminho`, `projecto` | projecto gravado (revisão nova) — ou erro de conflito |
| `projecto_caminho_por_omissao` | `id` | caminho em Documentos |

Em Rust, os outros módulos usam `crate::projecto::{abrir, gravar, Projecto, …}` directamente.
