# Motor da imagem — como o visor e o vídeo saem iguais

Decidido a 22/12/2026 (frente «imagem»). Vale para cor profissional, acabamento, efeitos e luz.

## A decisão
**As contas fazem-se uma vez, no Rust. O visor e a exportação só aplicam o resultado.**

| O quê | Quem faz a conta | No visor | Na exportação |
|---|---|---|---|
| Cor (ajuste simples, rodas, curvas, mudar só uma cor) | `imagem/tabelas.rs`: tabelas de cor por clip | WebGL2, `ecras/imagem/motor.ts` | ffmpeg: `lut1d`, `colorchannelmixer`, `lut3d` |
| Efeitos (zoom, brilho, nome, título) | `imagem/efeitos.rs`: por fotograma, onde e como se desenha cada coisa; `folhas.rs`: os desenhos | o mesmo programa WebGL2 | `imagem/motor.rs` |
| Luz na unha | `imagem/luz.rs`: a oval e a força em cada fotograma, presa ao caminho da unha | o mesmo programa WebGL2 | `imagem/luz.rs`, depois dos cantos e antes dos efeitos |
| Pessoa e fundo à parte (`docs/camadas.md`) | `camadas/quadro.rs`: por fotograma, que máscara e que luzes | `ecras/camadas/motor.ts`, numa passagem à parte | `camadas/juntar.rs`, depois da luz e antes dos efeitos |
| Seguir a unha | `imagem/seguir.rs`, uma vez; o caminho fica no projecto | lê o caminho | lê o caminho |
| Acabamento (nitidez, cantos, grão) | números do clip | o mesmo programa WebGL2 | `imagem/motor.rs`, fotograma a fotograma |

- **Tabelas:** uma curva por canal com 1024 pontos e a matriz da saturação (o ajuste de sempre), outra de 1024 para rodas e
  curvas, e um cubo de 33×33×33 para «mudar só uma cor». Os dois lados leem entre pontos da mesma maneira (em linha recta
  e, no cubo, por tetraedros).
- **Acabamento:** uma tabela não chega, porque cada ponto depende dos vizinhos ou do sítio. São três contas curtas escritas
  duas vezes (Rust e placa gráfica), de propósito pequenas, e é isso que o teste compara. O grão é ruído calculado só com
  números inteiros: sai igual ponto por ponto.
- **Dois caminhos na exportação:** só com cor, tudo num ffmpeg, como sempre. Com acabamento, um ffmpeg lê, corta e faz a
  cor, o motor trata os fotogramas (vários ao mesmo tempo) e outro ffmpeg junta letras, som e grava (`imagem/ponte.rs`).
- **Ordem:** S-Log3 → Rec.709 (como hoje) → tamanho do destino → ajuste simples → rodas e curvas → uma só cor → zoom →
  nitidez → cantos → luz → efeitos → halo e profundidade → grão → títulos e legendas. A cor faz-se já no tamanho do vídeo final, que é o que o visor tem.
- **Sem cor profissional num plano, nada muda** em relação ao que havia: mesmo filtro no visor, mesmas contas no vídeo.

## Porque não de outra forma
- *Escrever cada efeito em filtros do ffmpeg e outra vez no visor:* é o que havia. Dá para cinco cursores; com keyframes e
  misturas os dois lados iam divergir.
- *Exportar pelo próprio visor:* sairia igual por construção, mas obrigava a janela a estar aberta e à vista até ao fim, e
  impedia o render noutra máquina.

## O teste
`node scripts/comparar-imagem/comparar.mjs` passa a mesma carta de cores pelos dois lados e compara ponto a ponto. Falha se a
diferença média passar de 0,6 (em 255) ou se um ponto diferir mais de 6. Corre-se sempre que se mexer em `tabelas.rs`,
`motor.rs` ou `motor.ts`. Precisa do Playwright, que não é dependência do editor. Os testes do Rust cobrem as contas e o
vídeo gravado.

## Quanto demora
6 s de vídeo 4K vertical de 10 bits para 1080×1920, computador de 4 núcleos sem placa gráfica, libx264 (22/12/2026):

| O que o plano tem | Tempo |
|---|---|
| nada | 11,1 s |
| ajuste simples | 13,4 s (só a imagem, sem o som: 16,3 s como se fazia antes, 12,7 s agora) |
| + rodas e «mudar só uma cor» | 13,8 s |
| + nitidez e cantos | 15,6 s |
| + grão a 20 | 22,2 s, e o ficheiro fica 3 a 4 vezes maior: o grão é difícil de comprimir |

Com os cinco efeitos ligados, noutra medição: 29,0 s, contra 19,2 s do ajuste simples na mesma altura (a máquina estava mais
ocupada do que na tabela de cima). São mais 10 s por cada 6 s de vídeo.

## O acabamento do vídeo todo
- **Um só para todos os planos** (`imagem.acabamento` no projecto): grão, halo e profundidade. Um plano novo já nasce com ele. Do grão vale o mais
  forte, o do vídeo ou o do plano. Em Simples escolhe-se «Nenhum», «Discreto» ou «Marcado»; em Profissional, os três valores.
- **Halo:** um pouco de luz quente à volta do que está quase branco. **Profundidade:** o que já é mais escuro do que está à volta escurece mais um nada.
- **O verniz e a pele estão trancados:** o halo e a profundidade só tocam em pontos quase sem cor. Doze cores, de vernizes e de peles claras a
  escuras, ficam iguais ponto por ponto com tudo a 100 (teste em `pelicula.rs`). O grão mexe só na luz e a cor média não muda.
- **Limite:** um verniz branco, preto ou cinzento não se distingue do fundo. Com «Discreto» a média dele muda menos de 3 em 255; junto a um brilho
  grande nota-se o halo.
- **Medido** (11 s, 1080×1920, 4 planos, 4 núcleos, sem placa, duas vezes cada): sem nada 18 s; cor igualada 20 s; com halo e profundidade 23 s;
  «Discreto» 26 s e ficheiro 17 % maior; «Marcado» 31 s e ficheiro 2,2 vezes maior, por causa do grão.
- **Visor sem placa gráfica,** a tocar: 21 a 34 imagens por segundo, 17 a 24 com o processador a metade. A tela encolhe enquanto toca; parada, é inteira.

## A luz de publicidade
- **O que é** (`acabamento.cena`, 0 a 100; `imagem/cena.rs` e `FORMA` em `motor.ts`, as mesmas contas): o produto com a luz toda, o que está à
  volta a cair para escuro, uma faixa de luz larga que atravessa o plano, e a luz a acender no princípio: a primeira imagem já se vê com metade
  da luz e em 0,35 s está toda. Nas redes é ela que faz parar.
- **Quanto escurece à volta** (`A_VOLTA`, 0,4): perde-se no máximo cerca de um quarto da luz. O Diogo escolheu-o a 24/12/2026, com três versões lado a lado: com a queda
  toda via-se a mancha escura. Como o fundo ficou mais claro, a frase do anúncio leva duas ou três sombras justas à letra (`SOMBRAS`, em `motion/desenho.ts`),
  para o contraste ficar em 3 para 1 num fundo rosa claro.
- **A cor do produto não muda:** dentro da oval os três canais multiplicam-se pelo mesmo número. Cá fora, o fundo fica mais vivo e mais frio ao cair,
  menos no que está na caixa do produto e quase não tem cor (uma tampa branca, um rótulo): esse só escurece.
- **Abre na textura** (`imagem/textura.rs`, `imagem_abertura`): procura nos planos escolhidos o material (o que está dentro de um aro claro, ou uma zona toda ela
  textura), mede a nitidez **dentro** dele, e abre com 1,5 s de um recorte apertado, com o material a 60 a 70 % da largura e a câmara a recuar 1,07 vezes. Um bruto
  de 1080 recorta-se até 2,3 vezes; um com mais píxeis, até 3,5. O plano inteiro continua no sítio dele e, se der, noutro instante. Se já houver um
  pormenor filmado nítido, é esse que passa para a frente; se nada servir, ou o vídeo já estiver no tamanho máximo, não se força. É uma escolha do
  corte (`ia.decisoes[].abre`): vê-se porquê, desfaz-se e tranca-se. Se a IA o tirar no fim (`tirou_a_ia`), a montagem seguinte procura noutro sítio. O acerto
  à música encurta-o, mas não o estica: fora do trecho não se mediu nada. Montar outra vez guarda a cor e a câmara que lhe deram.
- **A câmara não corta frascos** (`comCamaraLenta`): com o produto a menos de 7 % de uma borda, recua e acaba no quadro inteiro, e o lado apertado não anda;
  o último plano recua sempre; os outros alternam. O último é o que mostra mais cores com tudo inteiro (`ia/publicidade.rs`, com o que a IA viu de perto).
- **Onde está o produto** mede-se na imagem (`imagem_produto`), em cada montagem, e guarda-se em `imagem.clips[].produto`. Sem medida, a luz fica ao meio.
- **O que muda no vídeo todo** quando ela está ligada (`ePublicidade`): a câmara anda devagar em todos os planos e os cortes são secos, sem pedir
  transições à IA (`ecras/ia/publicidade.ts`); as frases vão ao meio, em maiúsculas espaçadas, só na faixa vazia por cima ou por baixo do produto;
  o cartão do fim é escuro, com o logótipo em branco, entra em 0,7 s e apaga-se em 0,35 s
  (menos, num cartão com menos de 1,8 s, para o logótipo se chegar a ver inteiro).
- **Uma câmara muito lenta** (até 1,1) anda mesmo quando o produto já enche o quadro (`DEVAGAR`, em `realizar.rs`): num pormenor ele já está cortado.
  Só a que a montagem põe; um plano que alguém quis parado (`parada`) não volta a andar.
- **Montar outra vez** troca o «Discreto» que a montagem de antes punha sozinha. O que alguém escolheu (`acabamento.escolhido`) fica.
  Com alguém a explicar (`alguemExplica`) põe-se o «Discreto»: a luz escurecia a pessoa. Se o objectivo deixar de ser «Produto», a luz e a câmara de publicidade que a montagem pôs saem.
- **Um projecto a sério, sem abrir o programa:** `HN_PECA=peca.json HN_GUARDAR=final.mp4 cargo test --release --lib exportar_uma_peca -- --ignored`.

## A cor igual em todos os planos
- **Compara-se a pele** (`imagem/igualar.rs`) com a do plano que o Davi diz que está certo, e não a imagem toda: uma flor vermelha em grande plano
  puxava o resto para o verde. O sítio do verniz ou do produto, que a IA viu, fica fora da conta.
- **Só muda a exposição e a temperatura,** nos ajustes simples de cada plano: vê-se, mexe-se e desfaz-se como os outros. Na mesma mão com a mesma
  luz, a temperatura da pele varia ±20 e a tinta ±45: por isso a tinta não se acerta, e a temperatura só a partir de 22.
- **Não adivinha:** sem pele que chegue, ou com mais de 0,8 stops ou 90 de temperatura de diferença, não mexe e diz em que planos. Não sabe se são
  pessoas diferentes, e o ecrã avisa.
- **Muda o verniz desses planos,** porque muda a cor toda: o ecrã pede para comparar com o frasco.
- **Demora:** 4 s para quatro planos.
- **Sozinha, no vídeo de um clique** (`igualar::imagem_igualar_sozinho`, com `cor_igual` na ficha): compara pela pele e, sem pele, pelo branco das tampas
  e dos rótulos: a maior mancha clara e lisa, e só sem nenhuma os pontos com menos cor, que são contornos. Numa tampa grande tira-se o verde quase todo (a tinta até 60; de resto,
  30), e depois de acertar volta-se a medir: se ainda se notar (`nota_se`), diz-se. Só corre nos objectivos em que a cor dos planos tem de ser a mesma. Num vídeo com a luz de publicidade, brancos todos cinzentos sobem até `BRANCO_LIMPO`, no máximo 0,35 stops; nos outros ficam como foram filmados.
  Pela pele corrige-se no máximo 0,35 stops e 50 de temperatura, porque ninguém disse que é a mesma pessoa; e num plano de fundo branco a luz não desce, para o branco não sair cinzento. Pelo branco, num anúncio, desce: aí nenhum fica abaixo de 0,85.

## O vídeo sai acabado
- **Depois de montar** (`ecras/ia/acabarOVideo.ts`), e sem mais cliques: põe o acabamento da ficha, enquadra cada plano pelo que interessa, procura a textura para abrir (só com a luz de publicidade), põe os planos por cima de quem fala (e enquadra-os), tira o tremor e escolhe o trecho mais firme, acerta o
  enquadramento, iguala a cor, pede as transições à IA (ou, com a luz de publicidade, põe a câmara a andar), disfarça os cortes a meio da fala, põe as frases e o cartão da marca. Cada passo que falhar salta-se e diz-se; o resto segue.
- **Nada passa por cima do Davi:** só se mexe no que ninguém escolheu, e cada coisa é um passo do «Desfazer».

## O que o clique escolhe pelo objectivo e pela maneira como foi filmado
`ecras/ia/doObjectivo.ts` (só contas) e, a pô-las, `prepararMontagem.ts` (antes da primeira montagem) e `acabarOVideo.ts` (depois).
- **O que mais conta é se alguém fala para quem vê** (`haVoz`: 10 palavras num ficheiro em que a pessoa está virada para a câmara; nos outros, um quarto do ficheiro falado ou 6 s de fala seguida). Com
  voz, corta-se pelas frases; sem ela, pela música. A receita é a do objectivo (`ritmo/objectivos.json`), e muda se uma técnica, uma promoção ou um aviso não têm voz, ou se
  um evento a tem. Um anúncio não leva receita: tem regras suas.
- **Sem voz e sem música escolhida**, vai buscar a última da biblioteca com a licença escrita, e diz qual foi. Sem licença, ou por perguntar de onde veio, nunca.
- **A voz** limpa-se e realça-se se ninguém mexeu no som, ainda antes de montar; **o título** vem do que a IA percebeu (só com o que se disse ou escreveu; `titulo` nas propostas) e desvia-se da cara:
  por baixo dela, com a letra mais pequena se for preciso, ou por cima do peito quando a cara enche o quadro;
  **o nome de quem fala** entra na primeira vez que a pessoa fala; **os capítulos** de uma aula põem-se, e **os passos** de uma técnica só se todos se ouviram
  ou se reconhecem de ver.
- **Outra vez**, o que alguém corrigiu, escreveu ou tirou fica como está: um nome corrigido não volta errado, e uma peça da montagem que se tira fica guardada, desligada,
  para não se propor de novo. O título e o cartão que a montagem escreveu com uma data que entretanto mudou no Hub escrevem-se outra vez (`comPercebido`).

## A IA vê o vídeo acabado
Nos objectivos com `ver_no_fim` na ficha (todos menos a aula, que tem horas de mais, e o vídeo por definir), é o último passo do clique: `ecras/ia/verECorrigir.ts` e `ia/acabado.rs`.
- **Vê o que sai:** exporta-se o vídeo às escondidas (o mesmo caminho do espectador crítico) e mostram-se três imagens de cada plano, tiradas do ficheiro, com
  perguntas fechadas: mãos, desfocado, a tremer, cenário repetido, o que se escreveu a tapar ou ilegível, cortado pela borda, imagem de outro plano. O que
  conta como defeito muda com o objectivo: num anúncio uma mão a ajeitar o frasco estraga o plano; numa técnica, mãos a trabalhar são o que se veio ver (`MAOS`).
- **Imagens soltas:** um corte uma ou duas imagens ao lado não se apanha com três imagens por plano. Medem-se os saltos no ficheiro (`soltas`) e mostra-se à IA a imagem
  suspeita. No ensaio de 24/12/2026 (6 planos, 15,6 s) apanhou as duas imagens de outro plano que lá estavam, aos 4,1 s, e mais nada.
- **Corrige sozinha** (`corrigir`) só o que tem correcção certa, por esta ordem: tirar a frase; encurtar para fora do trecho mau, se sobrarem 1,2 s; trocar pela melhor
  reserva, com a mesma duração; e, sem reserva, tirá-lo se o vídeo não ficar curto (`passa_sem_ele`). O que quem montou deixou de fora por não ser deste vídeo nunca é
  reserva, e o que tirou por repetir outro só entra à falta de melhor, e nunca no lugar de um que se repete (`saiu` na escolha). Num passo a passo (objectivo sem tempos na ficha), só entra um plano com pelo menos metade das etiquetas do que sai, e o que se repete sai sem outro no lugar. Um plano trancado, pedido, reposto ou com fala não se toca: diz-se. A seguir, `acabarOVideo` corre outra vez sem pagar nada, para o plano novo
  ter a luz, a cor, a câmara e o tremor dos outros. Um plano que sai não volta como reserva de outro, e de dois que se repetem sai o que tiver outro defeito.
- **Se ela não responder,** o que já tinha apontado e ninguém decidiu continua no ecrã.
- **Uma volta só:** a IA confirma apenas os planos que mudaram (`mudados`) e os que deixou por responder. O que ficar mal fica por decidir.
- **Três estados** (`juizo`, em `ecras/ia/visto.ts`): «O vídeo está pronto» só com o vídeo de agora visto e sem nada por decidir; «Falta decidir 1 plano», com o momento;
  e «Ninguém viu o vídeo acabado», sem IA, com o limite do dia gasto, com uma resposta estragada, ou se a imagem mudou desde então (`edicaoDoVideo`).
- **Custo** (`acabado::custo`): estimado em 0,07 a 0,08 dólares por um vídeo de 12 a 15 s, e 0,12 a 0,13 com a confirmação. É o que entra na conta que se diz antes. ⚠️ Por acertar
  com o primeiro vídeo pago.
- **Tempo:** uma exportação a mais, ou duas se houver correcções.
- **O que não vê:** o movimento entre as imagens (o tremor mede-se, `imagem/estabilizar.rs`), o som e o cartão da marca.

## Limites conhecidos
- Seguir a unha: segue o sítio onde se carregou, mesmo com um pincel a passar à frente. Se a unha sai do quadro ou fica tapada mais
  de 0,7 s, avisa em que instante. Numa câmara lenta ou num plano muito desfocado pode perder-se: escolhe-se outra vez.
- Num computador sem placa gráfica o Chromium converte mal o azul das cópias (até 12 em 255); o vídeo sai certo.
- O visor toca cópias de 720 px: a nitidez vê-se nele mais suave do que no vídeo feito a partir do original.
- Sem WebGL2 o visor mostra só o ajuste simples e di-lo; o vídeo sai completo.

## Luz que segue o assunto
- **O que se segue** (`ecras/imagem/assunto.ts`): unha, mãos, cara, produto, quadro ou uma zona escolhida à mão (com um clique ou uma caixa). Propõe-se
  pelo que a IA viu no plano (`papel` e `foco`) e, sem isso, pelo objectivo do vídeo. O seguir é o mesmo código para todos.
- **A cor que se guarda** depende do assunto: verniz, pele ou produto. Num quadro ou numa zona não há aviso. Se há verniz no plano mas se segue
  outra coisa, a luz com cor avisa sempre, porque não se sabe onde ele está. A luz só muda luz e cor: não alisa nem muda feições.
- **O brilho nasce num reflexo** (`imagem/reflexo.rs`): procura-se, dentro do assunto, o ponto claro que cai para todos os lados. Se não houver, o
  brilho não se põe e o ecrã diz porquê: sem luz por baixo parece um autocolante. Dura menos de um segundo e não roda.
- **Efeitos e visuais por objectivo** (`SUGESTOES`): só dizem o que aparece à frente, nada se aplica sozinho. Sem objectivo, mostra-se tudo.
- **O tom do verniz não muda com a força nem com o escurecer:** os três canais multiplicam-se pelo mesmo número, que baixa perto do branco para
  nenhum queimar primeiro. Só a cor da luz mexe no tom. O separador Luz mede a unha no visor, sem a luz e com ela, e avisa
  (`ecras/imagem/corDoAssunto.ts`); num vídeo de produto aceita menos.
- **Nunca ilumina ao acaso:** sem se saber onde está o assunto não há luz. Se o assunto se perde mais de 0,7 s, apaga-se nos 0,4 s
  antes e volta a acender nos 0,4 s depois de reaparecer. Um caminho seguido noutro bruto não vale.
- **Tempo:** 6 s de 4K passaram de 12,3–12,7 s para 13,6–14,8 s (4 núcleos, sem placa, duas medições de cada).
- **Zonas novas** (mão, fundo) entram como mais um elemento em `luz[]`, sem mudar o formato do projecto.

## Transições entre planos
- **A linha do tempo não mexe:** usa-se a imagem que sobra no bruto de cada lado do corte, sem sair do plano que a IA viu. Se falta, a
  passagem encolhe; abaixo de 240 ms fica corte seco (`transicoes::janelas`). Legendas, títulos e som ficam por fora.
- **Exportação:** outro ffmpeg lê só o que sobra e `transicoes.rs` junta os dois planos já acabados. Também em blocos, com a passagem na junta.
- **Visor:** dois vídeos escondidos (`ecras/imagem/sombra.ts`) mostram o outro plano. `PASSAGEM`, em `motor.ts`, faz as mesmas contas.
- **Medido:** pelos dois lados, com a mesma imagem, diferença média até 0,25 em 255. No ecrã, com vídeo real a 30 imagens por segundo, pior
  bloco 5. Em 1080×1920 (4 núcleos, sem placa), quatro passagens
  juntam 14 s à exportação, 3 a 4 s cada; antes de as contas se fazerem por linhas e colunas (`somar`) eram 18 s cada. «Este computador» mede-o.
- **Têm de parecer feitas pela câmara:** o movimento corre dois quadros, com rasto de obturador e sem se reconhecer nada a meio; a aproximação é um corte
  seco escondido pela velocidade, e o plano que entra só assenta; o desfoque abre como uma lente e só troca de plano quando já não se lê nada; a luz
  multiplica o que lá está e nunca deixa o quadro branco (teste em `transicoes.rs`).
- **O que a IA pode pôr** está em `passagens` na ficha do objectivo, no máximo 3 ou 4 por minuto. A luz é só à mão: pede dois planos com o mesmo
  enquadramento, como os frascos fechados e abertos.
- **Direcção do movimento:** `seguir::movimento` mede para onde anda a imagem à volta do corte.

## Movimento de câmara dentro do plano
- **O que há:** aproximar devagar, de repente (numa palavra), recuar, e acompanhar o caminho que já serve a luz (`seguir`). É a mesma
  base do zoom: legendas, títulos e zona segura ficam por cima e não mexem.
- **Até onde vai** (`realizar::limite`): 1,15 vezes os píxeis que o bruto tem por cada um do vídeo, nunca mais de 1,6, e nunca até cortar a
  caixa que a IA viu. Um 1080 num vídeo 1080 dá 1,15; um 4K em pé dá 1,6. Com menos de 1,05 a câmara fica parada, e o ecrã diz porquê.
- **Só da montagem:** `fixar` (quieta, no mesmo sítio dos outros passos) e `abrir` (o recorte com que um vídeo de publicidade começa, que vai além destes limites).
- **Nitidez:** na exportação, estes planos lêem-se com os píxeis a mais do bruto (`ler_grandes`) e só depois se enquadram. O visor usa a
  cópia leve: o enquadramento é o mesmo, a nitidez do vídeo é maior.
- **Rasto:** média de até 16 posições durante meio fotograma (obturador a 180°), só quando os cantos andam mais de 2 píxeis.
- **Medido** (4K em pé → 1080×1920, 6 s, 4 núcleos, sem placa): sem nada 10,7 s; motor ligado 11,5 s; a aproximar até 1,12, 12,8 s; até
  1,4, 14,4 s. O bruto lê-se uma vez só: a leitura normal dá preto nesses planos.

## Que parte se vê de cada plano
- **O que é** (`imagem.clips[].recorte`): um bruto deitado num vídeo ao alto só mostra 31,6 % da largura. `ia/recortar.rs` põe ao meio o que a IA viu
  em cada plano (`foco`), sem passar da borda; sem `foco`, ou quando se corta menos de 2 %, fica o meio. Neste computador e sem custo.
- **Uma conta só de cada lado:** `realizar::parte_vista` na exportação e `parteVista` (`imagem/medidas.ts`) no ecrã. Quem passar um ponto do bruto para
  o quadro usa uma delas. Corta-se de dois em dois píxeis dos dois lados, que é como o ffmpeg corta em 4:2:0.
- **Os planos do mesmo bruto com o assunto quase no mesmo sítio levam todos o mesmo recorte:** a caixa da IA é aproximada.
- **Corre antes** da textura, do tremor e da câmara, que se medem no que se vê. O recorte sozinho não liga o motor: vai no `crop` do ffmpeg.
- **À mão:** «Que parte se vê», no separador do plano. O que o Davi escolhe não volta a mudar.

## Cortes a meio da fala
- **O que é** (`ia/saltos.rs`): tirar um bocado do que alguém disse faz a imagem dar um salto. Um plano fica inteiro e o seguinte um pouco mais perto,
  à volta dos olhos, como se houvesse outra câmara. Quanto, está em `saltos` na ficha do objectivo (1,2 a 1,25; 1,15 num testemunho; nada em aula e evento): menos do que isso parecia um engano, e não outra câmara. Um bruto em 1080 fica-se por 1,15.
- **Só** entre pedaços do mesmo bruto, com fala, com menos de 20 s tirados, sem transição, onde ninguém escolheu a câmara, com píxeis para isso e com
  a cara inteira. Menos de 1,05 não se põe. É um `fixar` com `por: montagem`, que sai e se escolhe outra vez de cada vez que se faz o vídeo.
- **Mexer nos cortes à mão** não o refaz logo: podem ficar dois planos seguidos à mesma distância até se fazer o vídeo outra vez.

## O mesmo enquadramento de passo para passo
- **O que é** (`ia/enquadrar.rs`): nos vídeos de técnica (`mesmo_enquadramento` na ficha do objectivo), a unha fica no mesmo sítio e do mesmo
  tamanho nos planos de perto. Corre sozinho no fim da montagem, neste computador e sem custo, com a caixa que a IA já viu em cada plano.
- **Nunca inventa imagem:** só amplia, até 1,15 vezes os píxeis do bruto e no máximo 1,6. O plano que não chega lá, ou que cortava a unha,
  fica como foi filmado. Um 4K em pé dá margem; um 1080 quase não dá.
- **Planos já iguais levam o mesmo acerto:** a caixa da IA é aproximada, e um acerto para cada um punha saltos onde não os havia.
- **O Davi manda:** desfaz-se de uma vez em «Transições e movimento», ou plano a plano em «Movimento de câmara». O que ele tira não volta.
- **Falta provar** com brutos reais: depende de a IA acertar na caixa da unha.

## Estabilizar um plano filmado à mão
- **Código nosso** (`imagem/estabilizar.rs`): o vid.stab é GPL e não vem no ffmpeg do instalador.
- **Medir, uma vez:** segue-se uma grelha de pontos na cópia leve e fica o movimento em que a maior parte concorda, espalhada pelo quadro.
  As mãos a mexer não contam como câmara. O caminho guarda-se no projecto, um ponto por fotograma; até 5 minutos por plano.
- **Alisar, ao desenhar:** «Suave» deixa a câmara andar, «Forte» quase a pára. A imagem amplia-se o que for preciso para nunca se ver a
  borda, até 1,10 (Suave) ou 1,16 (Forte); onde não chega, corrige-se menos. O que amplia conta no limite do movimento de câmara.
- **Visor e vídeo:** a mesma conta. A tocar, o visor corrige pelo fotograma que o vídeo mostrou mesmo (`requestVideoFrameCallback`).
- **Sozinho:** no fim de «Fazer o vídeo» medem-se os planos até 1 minuto. Os que tremem 0,15 % da largura ou mais ficam em «Suave»; a partir de 0,3 %, em «Forte».
  Só conta o que se passa dentro do plano: os dois segundos antes e depois ajudam a alisar, mas só enquanto a câmara está quieta.
  Um plano que treme e não se percebeu fica como está, e diz-se.
- **Medido** em vídeos artificiais, no ficheiro exportado: tremor de 1,34 % para 0,01 %; a 25 imagens por segundo, de 1,26 % para 0,05 %;
  a meia velocidade, de 1,12 % para 0,02 %.
- **Não tira** o desfoque que o tremor deixou em cada fotograma, nem a ondulação do sensor. Falta provar com brutos reais.

## Que fotograma do bruto se vê em cada imagem
- **Uma regra só:** a imagem `n` do vídeo mostra o que a linha do tempo tem no instante `n / fps`, e do bruto vê-se o último fotograma que
  já passou. Um plano começa na imagem mais próxima do início dele. `contas` em `corte/exportar.rs`, `imagemEm` em `corte/visorTempo.ts`.
- **O som não mexe:** cortes, legendas e batidas continuam em ms na linha do tempo.
- **No visor vale parado.** A tocar, manda o relógio do vídeo; ao parar, acerta-se. «+1 imagem» anda uma imagem do vídeo final.
- **Provado** com brutos a 23,976, 25, 29,97, 50 e 59,94 em vídeos a 25 e a 30, inteiros e em blocos, a várias velocidades: o teste lê o número
  de cada fotograma no vídeo exportado (`a_imagem_do_video_e_a_que_o_visor_mostra`). Antes, com brutos a 25, um em cada quatro instantes calhava ao lado.

## A cadência do vídeo
- **Segue o que se filmou:** brutos a 25 ou 50 dão um vídeo a 25; a 30 ou 60, a 30. Misturados, manda a que tem mais tempo de vídeo. A 30, um
  bruto a 25 repetia uma imagem em cada seis e o movimento tremia.
- **Só onde está escrito que se aceita 25** (visto a 22/12/2026 na documentação oficial): Reels e Stories (API do Instagram, 23 a 60), TikTok
  (23 a 60), YouTube e Shorts (a do que se filmou). A aula sai só para ficheiro: também. Do feed e dos anúncios da Meta não se encontrou nada: 30.
- **Quando:** ao importar, enquanto não há cortes, e ao mudar de destino. Vê-se e troca-se num toque no Entregar (e em Plano, Profissional). Projectos de antes não mexem.

## Velocidade dentro do plano
- **O plano dura o mesmo e começa no mesmo sítio:** som, batidas, legendas e o plano seguinte não mexem. O som ambiente fica à velocidade normal.
- **O caminho** (`tempo::Tempo`) é uma linha partida com rampas de 0,44 s. O visor recebe-a do Rust (`imagem_tempos`); a exportação põe-na no `setpts`.
  O que segue o assunto (câmara, luz, efeitos, pessoa separada) e as passagens usam o mesmo caminho.
- **Limites:** nada com fala, em brutos por ouvir, em gravações de várias câmaras, nem em planos com menos de 0,8 s ou mais de 60 s. Abranda até
  o vídeo ter uma imagem filmada por cada uma dele: com 50 num vídeo a 25, até metade; com 25, não abranda, e o ecrã di-lo.
- **A tocar,** o visor troca de velocidade de uma vez, sem a rampa. Parado e no vídeo, a rampa é a mesma.
- **Dividir** um plano a meio do trecho: a segunda metade fica à velocidade normal, e pode ver-se um salto no corte.

## O visor sem placa gráfica
- **Um plano sem acabamento não passa pelo motor:** zero desenhos. A cor simples também não.
- **Medido a 22/12/2026** no editor inteiro, 1080×1920, sem placa e com o processador travado 4 vezes: sem nada, 41 a 59 imagens por segundo; com
  acabamento, 8 desenhos por segundo, iguais em `fe98151`, `4ca3b96` e `9ec9f18`; numa passagem de foco, 5 a 6. Desde `95e23a3`, 11 e 10.
- **No ensaio do Windows,** a linha `[desempenho]` diz as imagens por segundo do visor e, ao lado, uma conta e um desenho sempre iguais. Uma descida com
  a máquina na mesma é do editor; se a máquina também desceu, é dela.
- **Efeito a efeito** (mesmo ensaio, 720×1280 de cópia): sozinho, cada um dava 8 a 11 desenhos por segundo, quase iguais. O que custava era passar o
  fotograma inteiro do vídeo ao desenho (13 ms, sem travão), e não as contas. Reduzido antes, 3 ms: faz-se só quando a máquina não acompanha, a tocar.
- **Gráficos abertos:** eram 25 mil pinceladas por leitura; somam-se agora numa imagem só, e nunca levam mais de um décimo do tempo.
- **Um vídeo só com passagens** já não passa todo pelo motor: fora delas, um plano sem efeitos é o próprio vídeo.
- **Uso normal** (cor profissional, movimento e uma passagem), imagens por segundo: 25 a 35 sem travão, 15 a 21 com o processador a metade, 6 a 9 a um quarto.
