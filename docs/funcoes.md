# O que o editor faz e onde está agora

Lista feita antes de mudar o ecrã (775df8d) e confirmada uma a uma na moldura nova. **Prova:** `e2e` = teste no Windows;
`ensaio` = percorrido no Chromium com o lado do Windows simulado; `código` = mudou só de sítio, com o mesmo código, e não se
percorreu.

| Função | Antes | Agora | Prova |
|---|---|---|---|
| Entrar e sair do Hub, retomar a sessão, tentar outra vez sem rede | Início | O meu trabalho | ensaio, `código` (sair, sem rede) |
| Fila por prazo, estado, nota de alterações pedidas | Início | O meu trabalho; só os vídeos, também em Vídeo · Peças | ensaio |
| Marca, para onde vai, roteiro, briefing, pasta, tempo de edição de cada peça | Início · No Hub | O meu trabalho, «Ver mais» na peça | ensaio |
| Começar e parar a edição (cronómetro do Hub) | Início · No Hub | O meu trabalho, «Ver mais» na peça | código |
| Testar a subida para o Drive | Início | O meu trabalho, em «Testar a subida» | código |
| Confirmar os destinos e as medidas de cada rede | Para onde vai | «Para onde vai»: no topo do Montar e em «O meu trabalho», «Ver mais» | e2e |
| Lista de planos, claquete QR; mudar, juntar e apagar cenas e planos | Planos | Filmar; mexer na lista é em «Editar lista» | e2e (abre), código |
| Telemóvel do Davi, importar e arrumar pelo QR, falta filmar | Planos | Filmar | código |
| Começar, abrir e reabrir um projecto; o último aberto | Corte | Montar | e2e |
| Projecto da peça: o deste computador, o do Hub ou um novo; perguntar quando não se sabe | Corte | Montar | código |
| Título, destino, «Guardado há…», «Guardado no Hub» | Corte | Montar, no topo | e2e, código (Hub) |
| Escolher entre duas edições da mesma peça | Corte | Montar, por baixo do topo | código |
| Importar brutos, curva de cor, tirar, disco desligado, usar a cópia | Corte · Brutos | Montar · Plano | e2e |
| Guardar e descarregar brutos no Hub | Corte · Brutos no Hub | Montar · Plano | código |
| Estado do ffmpeg | Corte, em baixo | Montar · Plano, «Estado do editor»; se faltar, avisa | ensaio |
| Fazer o vídeo: um botão ouve, vê e monta de seguida, com o custo e o tempo, e continua de onde parou | novo | Montar · «O que a IA fez», à vista até haver montagem; o resto fica recolhido | e2e (sem IA), ensaio |
| Analisar, analisar de novo, pedir ao Claude, motor, chaves, descarregar o modelo | Corte | Montar · «O que a IA fez», em «Passo a passo e definições» | e2e (whisper), código |
| Recuperar uma análise interrompida | Corte | Montar, ao abrir | código |
| Ver, aceitar, recusar e desfazer sugestões; aceitar as pausas todas | Corte | Montar · «O que a IA fez» | e2e |
| Visor: tocar, régua, teclado, legendas, zona segura | Corte e mais quatro | Montar, ao meio | e2e |
| Visor: botões de uma imagem, tempo exacto, limpar as cópias | Corte e mais quatro | Montar, em Profissional (as setas do teclado servem sempre) | ensaio |
| Linha do tempo: dividir, aparar, mudar a ordem, apagar, arrastar, zoom, teclas S I O Delete | Corte | Montar, em baixo; ordem e apagar aparecem com um plano escolhido, aparar e zoom em «Mais» | e2e |
| Desfazer e refazer (Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y) | Corte e Cor | Montar, no topo, em todos os separadores | e2e |
| Vídeos de mais de 10 minutos: vista geral, capítulos, procurar no que se diz, cortar pelo texto | novo | Montar · Plano e por cima da linha do tempo | ensaio, testes |
| Comparar as versões do mesmo material, usar uma ou trazer um plano de outra | novo | Montar · «O que a IA fez», no lugar do visor | ensaio |
| Mostrar outro plano enquanto se fala, sem mexer no som: a IA escolhe o plano e a palavra em que entra, e o computador confirma o sítio, a duração e o que se vê | novo | Montar, «O que a IA fez»; na linha do tempo, a etiqueta «por cima»; tira-se no separador Plano | testes |
| Trocar um plano por outro com a mesma duração, sem mexer no resto; por cima de quem fala, tapa só uns segundos e a voz fica | novo | Montar · Plano («Outra imagem neste sítio»), em «Falta decidir» («Trocar o plano») e em «Procurar um plano» | por testar no Windows |
| Usar outro bocado do mesmo plano, ou mover só o corte com o seguinte (também para a batida ao lado) | novo | Montar · Plano («Outro bocado»; «Corte com o plano seguinte» em Profissional) | por testar no Windows |
| Pedir por palavras outra música, outro título, legendas ou capa, além dos cortes; cada pedido desfaz-se de uma vez | Montar, só cortes | Montar · «Pedir mudanças» | testes, por testar com a IA a sério |
| Voltar a ligar os vídeos que mudaram de letra de disco (sozinho) ou de pasta («Procurar numa pasta»), só quando é mesmo o mesmo ficheiro | novo | Montar, por cima do visor | testes, por testar no Windows |
| Várias câmaras da mesma aula: vê-las lado a lado e trocar com um clique ou com 1, 2, 3, também a tocar | novo | Montar, por baixo do visor, e o número da câmara em cada plano da linha do tempo; só com uma gravação de várias câmaras confirmada | ensaio |
| Tirar vídeos curtos de uma gravação comprida: a IA propõe até 7 trechos por ordem de força, com a razão; os escolhidos cortam-se do original e entram na fila de «Fazer o vídeo» | novo | Montar, na vista simples: «Tirar vídeos curtos»; em «O meu trabalho», na fila, «Abrir» | ensaio, testes |
| A IA vê o vídeo de produto acabado, corrige e diz o que falta decidir | novo | Montar, no fim de «Fazer o vídeo»; também na «Verificação final», em Entregar | ensaio, testes |
| Marcas do espectador crítico | novo | Montar, na linha do tempo | ensaio |
| Cancelar e continuar uma subida grande, e quanto falta | novo | Entregar | testes |
| Voltar ao corte automático | Corte | Montar, na linha do tempo | código |
| Legendas: corrigir o texto, aspecto, verificação palavra a palavra | Corte | Montar · Texto | e2e |
| Cor: cinco ajustes, antes e depois, aplicar a todos, repor | Cor | Montar · Cor | e2e |
| Escolher o plano na Cor | lista própria | linha do tempo (diz quais têm a cor ajustada) | e2e |
| Limpar o ruído, realçar, volume da voz, aviso de sala ruidosa, som antes e depois | Áudio | Montar · Som | e2e |
| Música: escolher, trocar, tirar, mudo, volumes, entrada e saída | Corte e Áudio | Montar · Som (entrada, saída e baixar em Profissional) | e2e |
| Sons do vídeo: os das transições e, num vídeo de publicidade, a luz, a gama e o logótipo, com a música a acabar nele; e pô-la a entrar com a gama | novo | Montar · Som | testes, ensaio |
| Título, nome em baixo, fecho com logo | Motion | Montar · Texto | e2e |
| Capa: fotograma, propostas, modelos, destaque, logo, guia, grelha, guardar | Capa | Montar · Capa | e2e |
| Capa sem projecto nenhum | Capa | Montar, «Fazer só uma capa» | e2e |
| Exportar outra vez só refaz as partes que mudaram, e diz quantas foram | novo | Entregar; «Ver mais» diz quantas partes se refizeram | testes, por testar no Windows |
| Ficheiro, volume e codificador do vídeo exportado | Entregar | Entregar, em «Ver mais» | ensaio |
| Ir do Montar para o Entregar | «Rever e entregar», no topo do Montar | «Entregar», no topo do módulo Vídeo | e2e |
| Exportar, cancelar, verificar, ver o vídeo final, abrir a pasta | Entregar | Entregar | e2e |
| Texto da publicação, subir, subir outro ficheiro, versões, «Aprovo, entregar» | Entregar | Entregar | ensaio, código |

**Novo no caminho:** no separador Plano, o que se ouve no plano debaixo do cursor, e −1 s, +1 s e «Tirar plano».

## Conferido na moldura por módulos (29/12/2026)

O editor de vídeo entrou inteiro: `src/ecras/base/registo.tsx`, a lista do que está em cada sítio do Montar, do Entregar, do
Filmar e de «O meu trabalho», tem os mesmos componentes de antes. O que mudou foi o caminho até lá:

- **Hoje** é agora o módulo **O meu trabalho**, com tudo o que tinha.
- **Montar**, **Para onde vai** e **Entregar** estão no módulo **Vídeo**. **Entregar** é o botão do topo do módulo, e ganha a cor
  da marca quando já não há nada por decidir.
- **Filmar** é um módulo próprio, como nas maquetes.
- Novo: o **Início** com os módulos e o último projecto, **Vídeo · Peças** (a fila, só com os vídeos) e as **Definições**
  (aspecto, língua, Hub e versão).
- A lista completa dos textos por traduzir sai com `node scripts/textos-por-traduzir.mjs --lista`.

## Módulo Foto (29/12/2026)

**Prova:** cada ferramenta, acção de menu e painel tem um ensaio que a usa com o rato e o teclado e confere a imagem: gesto, opções,
desfazer, refazer, gravar e reabrir. O resultado de cada um, no Windows, está na tabela no fim desta secção. Nada disto foi ainda
usado numa peça a sério.

| O que há | Onde |
|---|---|
| 68 ferramentas em 22 grupos, com atalhos, dicas e opções de cada uma | barra da esquerda; carregar sem largar abre o grupo |
| Editar, Imagem, Camada, Seleccionar, Filtro e Ver: 301 acções, com pré-visualização nas que se regulam | menus de cima |
| Propriedades, amostras e cores da marca, histograma | coluna da direita, em cima |
| Camadas com miniatura, várias seleccionadas, efeitos, máscaras, objectos inteligentes; canais; caminhos; histórico | coluna da direita, em baixo |
| Réguas, guias, grelha, encaixe, zona segura do story | «Ver» |
| Abrir uma peça já na medida do destino e continuar o trabalho dela | «Abrir» na peça; Foto, lista das peças |
| Abrir JPG, PNG, WebP e PSD, com aviso do que um PSD tem e aqui muda; largar ou colar uma imagem | Foto |
| Guardar sozinho; recuperar depois de o motor parar | topo |
| Exportar JPG, PNG, WebP e PSD; por cima de um ficheiro só depois de perguntar | «Exportar» |
| Entregar na peça: exporta na medida, sobe e passa a «Para aprovar»; se falhar a meio, repete só o que faltou | «Entregar para aprovação» |

**Cores:** o que não vem em sRGB (CMYK, cinzentos, Display P3) passa a sRGB ao abrir, com aviso, para as cores da marca saírem
iguais em todas as peças. **Forma:** story, post e TikTok entregam-se na medida deles; site, email, impressos e YouTube na medida
da imagem, porque o Hub não diz qual é.

**«Escolher o assunto» e «Tirar o fundo» trabalham por cor e contraste, no próprio computador; não reconhecem o que está na
imagem.** Em três fotografias livres (as de exemplo do scikit-image): a chávena sobre a mesa saiu bem, com um pouco de sombra; a
astronauta saiu com falhas na gola e no capacete; o gato em grande plano falhou, só ficaram os olhos e o nariz. Um fundo liso é o
caso em que servem.

**Fora, e porquê:**

| O quê | Razão |
|---|---|
| Fatias (as duas ferramentas) | só servem para cortar páginas de internet |
| Deslocar por mapa; Igualar cor | pedem outro documento aberto ao mesmo tempo, e a Foto abre um |
| Filtro à medida (matriz); HSB/HSL | técnicos, sem uso numa peça |
| Ponto de fuga; Grande angular adaptável | pedem um editor próprio de planos |
| Desentrelaçar; Cores NTSC | são de vídeo antigo |
| Chamas, Árvore, Moldura de quadro, Efeitos de luz | desenhos decorativos; para a luz há «Mudar a luz» |
| Modos de cor (CMYK, Lab, …) e perfis | a Foto entrega sempre em sRGB |
| Preenchimento por inteligência artificial | o motor chamaria um serviço de fora |
| Acções gravadas, extensões, importar predefinições, ligar ficheiros de fora | abrem ficheiros ou programas que a pessoa não escolheu |
| Modelos, pedir por palavras, vários formatos da peça ao mesmo tempo | não eram desta fase |

Um PSD posto dentro de uma peça entra como uma imagem só; as camadas dele vêem-se em «Abrir um ficheiro», que não fica ligado a uma
peça.

**Velocidade, medida a 29/12/2026.** Pergunta: quantas vezes por segundo a imagem muda no ecrã enquanto se arrasta uma camada. Contado
no Chromium em Linux, sem placa gráfica, uma camada por cima de uma fotografia, durante 3 segundos:

| Imagem | Antes | Agora |
|---|---|---|
| 1080 × 1920 | 15,6 | 24,8 |
| 4000 × 3000 (medianas de 5) | 7,6 | 21,6 |
| 6000 × 4000 | 5,3 | 20,8 |

- Enquanto se arrasta com a imagem reduzida, o motor lê um píxel por célula em vez de os compor todos; ao parar vem a imagem certa.
  A 100% ou mais perto não há nada para reduzir e a velocidade é a de antes.
- **No Windows** (máquina do GitHub, sem placa gráfica, com a app instalada, corrida #241): 25,1 imagens por segundo a 6000 × 4500; na
  corrida #239 tinham sido 22,6. O valor de antes não foi medido no Windows, nem nenhum num computador da equipa.
- No Windows os píxeis passam por memória partilhada com o ecrã; se o WebView2 a recusar, vão na mensagem, como antes.
- **Placa gráfica: não se usa.** O módulo do motor compõe sempre no tamanho real e devolve a imagem inteira: a 6000 × 4000 são cerca de
  380 MB por movimento. Isto sai de ler o código; não foi corrido, por não haver placa nesta máquina nem na do GitHub.

**Onde está:** o ecrã em `src/ecras/foto/`, a ponte em `src-tauri/src/foto/`, o motor em `motor-foto/` (compila-se à parte:
`cargo build --release --locked`, e aponta-se com `HN_HN_FOTO`). Os trabalhos ficam em `Documentos/HN Estúdio/Foto`. Os ensaios em
`e2e/foto-ferramentas.mjs`, `e2e/foto-menus.mjs`, `e2e/foto-paineis.mjs` e `e2e/foto-uso.mjs`. Este último (30/12/2026) usa a Foto como uma
pessoa: com a máscara rápida ligada, uma imagem importada escolhida, textos a meio e recados antigos no ecrã.

### Ferramenta a ferramenta

**A falha do «Esferizar», já com causa:** a 29/12/2026, numa passagem completa em Linux, «Filtro › Distorcer › Esferizar» deu uma vez
o erro `Cannot read properties of null (reading 'getBoundingClientRect')`; noutra, deu-o «Substituir cor». Não era de nenhum dos dois:
vinha das réguas, que ao fechar a imagem ainda a tentavam medir. A gravar e reabrir com as réguas à vista, em Linux, repetiu-se 13 vezes
em 717; corrigido em `Reguas.tsx`, 0 vezes em 716. O erro ficava só na consola.

<!-- tabela-da-foto -->
**De onde vem:** corrida #241 do GitHub em Windows (29/12/2026, código 1448d88), com a app instalada. 398 linhas: 398 passaram, 0 falharam. Captura vista: 398.

### Ferramentas da barra (68)

| O quê | Gesto | Opções e teclas | Desfazer e refazer | Gravar e reabrir | Captura | O que falhou, ou se mediu |
|---|---|---|---|---|---|---|
| Mover | passou | passou | passou | passou | vista |  |
| Prancheta | passou | passou | passou | passou | vista |  |
| Selecção rectangular | passou | passou | passou | passou | vista |  |
| Selecção elíptica | passou | passou | passou | passou | vista |  |
| Selecção de uma linha | passou | passou | passou | passou | vista |  |
| Selecção de uma coluna | passou | passou | passou | passou | vista |  |
| Laço | passou | passou | passou | passou | vista |  |
| Laço poligonal | passou | passou | passou | passou | vista |  |
| Laço magnético | passou | passou | passou | passou | vista |  |
| Selecção de objecto | passou | passou | passou | passou | vista |  |
| Selecção rápida | passou | passou | passou | passou | vista |  |
| Varinha mágica | passou | passou | passou | passou | vista |  |
| Pincel de selecção | passou | passou | passou | passou | vista |  |
| Recortar | passou | passou | passou | passou | vista |  |
| Recortar em perspectiva | passou | passou | passou | passou | vista |  |
| Moldura | passou | passou | passou | passou | vista |  |
| Conta-gotas | passou | passou | não se aplica | não se aplica | vista |  |
| Amostrador de cor | passou | passou | passou | passou | vista |  |
| Régua | passou | passou | não se aplica | passou | vista |  |
| Nota | passou | passou | passou | passou | vista |  |
| Contagem | passou | passou | passou | passou | vista |  |
| Corrigir | passou | passou | passou | passou | vista |  |
| Remover | passou | passou | passou | passou | vista |  |
| Corrigir a partir de outra zona | passou | passou | passou | passou | vista |  |
| Remendo | passou | passou | passou | passou | vista |  |
| Mover com preenchimento | passou | passou | passou | passou | vista |  |
| Olhos vermelhos | passou | passou | passou | passou | vista |  |
| Pincel | passou | passou | passou | passou | vista |  |
| Lápis | passou | passou | passou | passou | vista |  |
| Substituir cor | passou | passou | passou | passou | vista |  |
| Pincel misturador | passou | passou | passou | passou | vista |  |
| Clonar | passou | passou | passou | passou | vista |  |
| Carimbo de padrão | passou | passou | passou | passou | vista |  |
| Pincel do histórico | passou | passou | passou | passou | vista |  |
| Pincel artístico do histórico | passou | passou | passou | passou | vista |  |
| Borracha | passou | passou | passou | passou | vista |  |
| Borracha de fundo | passou | passou | passou | passou | vista |  |
| Borracha mágica | passou | passou | passou | passou | vista |  |
| Degradê | passou | passou | passou | passou | vista |  |
| Balde de tinta | passou | passou | passou | passou | vista |  |
| Desfocar | passou | passou | passou | passou | vista |  |
| Dar nitidez | passou | passou | passou | passou | vista |  |
| Esbater com o dedo | passou | passou | passou | passou | vista |  |
| Clarear | passou | passou | passou | passou | vista |  |
| Escurecer | passou | passou | passou | passou | vista |  |
| Esponja | passou | passou | passou | passou | vista |  |
| Caneta | passou | passou | passou | passou | vista |  |
| Caneta livre | passou | passou | passou | passou | vista |  |
| Caneta de curvatura | passou | passou | passou | passou | vista |  |
| Acrescentar ponto | passou | não tem | passou | passou | vista |  |
| Tirar ponto | passou | não tem | passou | passou | vista |  |
| Converter ponto | passou | passou | passou | passou | vista |  |
| Selecção de caminho | passou | passou | passou | passou | vista |  |
| Selecção directa | passou | passou | passou | passou | vista |  |
| Texto | passou | passou | passou | passou | vista |  |
| Texto vertical | passou | não tem | passou | passou | vista |  |
| Selecção em forma de texto | passou | passou | passou | passou | vista |  |
| Selecção em forma de texto vertical | passou | não tem | passou | passou | vista |  |
| Rectângulo | passou | passou | passou | passou | vista |  |
| Elipse | passou | passou | passou | passou | vista |  |
| Triângulo | passou | passou | passou | passou | vista |  |
| Polígono | passou | passou | passou | passou | vista |  |
| Estrela | passou | passou | passou | passou | vista |  |
| Linha | passou | passou | passou | passou | vista |  |
| Forma pronta | passou | passou | passou | passou | vista |  |
| Mão | passou | passou | não se aplica | não se aplica | vista |  |
| Rodar a vista | passou | passou | não se aplica | não se aplica | vista |  |
| Lupa | passou | passou | não se aplica | não se aplica | vista |  |

### Menus (301)

| O quê | Gesto | Opções e teclas | Desfazer e refazer | Gravar e reabrir | Captura | O que falhou, ou se mediu |
|---|---|---|---|---|---|---|
| Editar › Cortar | passou | não tem | passou | passou | vista |  |
| Editar › Copiar | passou | não tem | passou | passou | vista |  |
| Editar › Copiar o que se vê | passou | não tem | passou | passou | vista |  |
| Editar › Colar | passou | não tem | passou | passou | vista |  |
| Editar › Colar no mesmo sítio | passou | não tem | passou | passou | vista |  |
| Editar › Colar dentro da selecção | passou | não tem | passou | passou | vista |  |
| Editar › Encher… | passou | não tem | passou | passou | vista |  |
| Editar › Traçar o contorno… | passou | não tem | passou | passou | vista |  |
| Editar › Preencher pelo que está à volta | passou | não tem | passou | passou | vista |  |
| Editar › Transformar | passou | não tem | passou | passou | vista |  |
| Editar › Deformar com uma malha | passou | não tem | passou | passou | vista |  |
| Editar › Deformar com pinos | passou | não tem | passou | passou | vista |  |
| Editar › Esticar sem deformar o assunto… | passou | não tem | passou | passou | vista |  |
| Editar › Repetir a transformação | passou | não tem | passou | passou | vista |  |
| Editar › Repetir numa cópia | passou | não tem | passou | passou | vista |  |
| Editar › Rodar e espelhar › Rodar 180° | passou | não tem | passou | passou | vista |  |
| Editar › Rodar e espelhar › Rodar 90° para a direita | passou | não tem | passou | passou | vista |  |
| Editar › Rodar e espelhar › Rodar 90° para a esquerda | passou | não tem | passou | passou | vista |  |
| Editar › Rodar e espelhar › Espelhar na largura | passou | não tem | passou | passou | vista |  |
| Editar › Rodar e espelhar › Espelhar na altura | passou | não tem | passou | passou | vista |  |
| Imagem › Tom automático | passou | não tem | passou | passou | vista |  |
| Imagem › Contraste automático | passou | não tem | passou | passou | vista |  |
| Imagem › Cor automática | passou | não tem | passou | passou | vista |  |
| Imagem › Tamanho da imagem… | passou | não tem | passou | passou | vista |  |
| Imagem › Tamanho da tela… | passou | não tem | passou | passou | vista |  |
| Imagem › Aparar margens… | passou | não tem | passou | passou | vista |  |
| Imagem › Mostrar o que está fora da imagem | passou | não tem | passou | passou | vista |  |
| Imagem › Rodar a imagem › Rodar 180° | passou | não tem | passou | passou | vista |  |
| Imagem › Rodar a imagem › Rodar 90° para a direita | passou | não tem | passou | passou | vista |  |
| Imagem › Rodar a imagem › Rodar 90° para a esquerda | passou | não tem | passou | passou | vista |  |
| Imagem › Rodar a imagem › Rodar um ângulo… | passou | não tem | passou | passou | vista |  |
| Imagem › Rodar a imagem › Espelhar na largura | passou | não tem | passou | passou | vista |  |
| Imagem › Rodar a imagem › Espelhar na altura | passou | não tem | passou | passou | vista |  |
| Camada › Camada vazia | passou | não tem | passou | passou | vista |  |
| Camada › Grupo | passou | não tem | passou | passou | vista |  |
| Camada › Duplicar | passou | não tem | passou | passou | vista |  |
| Camada › Cortar para camada nova | passou | não tem | passou | passou | vista |  |
| Camada › Efeitos da camada… | passou | não tem | passou | passou | vista |  |
| Camada › Copiar efeitos | passou | não tem | passou | passou | vista |  |
| Camada › Colar efeitos | passou | não tem | passou | passou | vista |  |
| Camada › Tirar os efeitos | passou | não tem | passou | passou | vista |  |
| Camada › Passar os efeitos a camadas | passou | não tem | passou | passou | vista |  |
| Camada › Camada de preenchimento › Cor lisa | passou | não tem | passou | passou | vista |  |
| Camada › Camada de preenchimento › Degradê | passou | não tem | passou | passou | vista |  |
| Camada › Camada de preenchimento › Padrão | passou | não tem | passou | passou | vista |  |
| Camada › Objecto inteligente › Fazer objecto inteligente | passou | não tem | passou | passou | vista |  |
| Camada › Objecto inteligente › Cópia independente | passou | não tem | passou | passou | vista |  |
| Camada › Objecto inteligente › Voltar a camadas | passou | não tem | passou | passou | vista |  |
| Camada › Objecto inteligente › Transformar a camada em imagem | passou | não tem | passou | passou | vista |  |
| Camada › Objecto inteligente › Tirar os filtros | passou | não tem | passou | passou | vista |  |
| Camada › Máscara › Criar, a mostrar tudo | passou | não tem | passou | passou | vista |  |
| Camada › Máscara › Criar, a esconder tudo | passou | não tem | passou | passou | vista |  |
| Camada › Máscara › Criar da selecção | passou | não tem | passou | passou | vista |  |
| Camada › Máscara › Aplicar a máscara à imagem | passou | não tem | passou | passou | vista |  |
| Camada › Máscara › Apagar a máscara | passou | não tem | passou | passou | vista |  |
| Camada › Máscara › Criar máscara de contorno | passou | não tem | passou | passou | vista |  |
| Camada › Máscara › Criar máscara de contorno do caminho | passou | não tem | passou | passou | vista |  |
| Camada › Máscara › Máscara de contorno ligada | passou | não tem | passou | passou | vista |  |
| Camada › Máscara › Apagar a máscara de contorno | passou | não tem | passou | passou | vista |  |
| Camada › Tirar o fundo | passou | não tem | passou | passou | vista |  |
| Camada › Ordem › Trazer para a frente | passou | não tem | passou | passou | vista |  |
| Camada › Ordem › Avançar | passou | não tem | passou | passou | vista |  |
| Camada › Ordem › Recuar | passou | não tem | passou | passou | vista |  |
| Camada › Ordem › Levar para trás | passou | não tem | passou | passou | vista |  |
| Camada › Ordem › Inverter a ordem | passou | não tem | passou | passou | vista |  |
| Camada › Alinhar › Pela esquerda | passou | não tem | passou | passou | vista |  |
| Camada › Alinhar › Ao centro, na largura | passou | não tem | passou | passou | vista |  |
| Camada › Alinhar › Pela direita | passou | não tem | passou | passou | vista |  |
| Camada › Alinhar › Por cima | passou | não tem | passou | passou | vista |  |
| Camada › Alinhar › Ao centro, na altura | passou | não tem | passou | passou | vista |  |
| Camada › Alinhar › Por baixo | passou | não tem | passou | passou | vista |  |
| Camada › Distribuir › Espaços iguais, na largura | passou | não tem | passou | passou | vista |  |
| Camada › Distribuir › Espaços iguais, na altura | passou | não tem | passou | passou | vista |  |
| Camada › Distribuir › Pela esquerda | passou | não tem | passou | passou | vista |  |
| Camada › Distribuir › Ao centro, na largura | passou | não tem | passou | passou | vista |  |
| Camada › Distribuir › Pela direita | passou | não tem | passou | passou | vista |  |
| Camada › Distribuir › Por cima | passou | não tem | passou | passou | vista |  |
| Camada › Distribuir › Ao centro, na altura | passou | não tem | passou | passou | vista |  |
| Camada › Distribuir › Por baixo | passou | não tem | passou | passou | vista |  |
| Camada › Combinar formas › Unir | passou | não tem | passou | passou | vista |  |
| Camada › Combinar formas › Tirar a da frente | passou | não tem | passou | passou | vista |  |
| Camada › Combinar formas › Só onde se cruzam | passou | não tem | passou | passou | vista |  |
| Camada › Combinar formas › Tirar o que se cruza | passou | não tem | passou | passou | vista |  |
| Camada › Ligar as camadas | passou | não tem | passou | passou | vista |  |
| Camada › Texto › Deformar o texto… | passou | não tem | passou | passou | vista |  |
| Camada › Texto › Transformar em forma | passou | não tem | passou | passou | vista |  |
| Camada › Texto › Fazer caminho das letras | passou | não tem | passou | passou | vista |  |
| Camada › Texto › Passar a caixa de texto | passou | não tem | passou | passou | vista |  |
| Camada › Texto › Passar a linha solta | passou | não tem | passou | passou | vista |  |
| Camada › Texto › Pôr na vertical | passou | não tem | passou | passou | vista |  |
| Camada › Texto › Pôr na horizontal | passou | não tem | passou | passou | vista |  |
| Camada › Transformar a camada em imagem | passou | não tem | passou | passou | vista |  |
| Camada › Bordos recortados › Tirar a franja… | passou | não tem | passou | passou | vista |  |
| Camada › Bordos recortados › Limpar a cor dos bordos | passou | não tem | passou | passou | vista |  |
| Camada › Bordos recortados › Tirar o halo preto | passou | não tem | passou | passou | vista |  |
| Camada › Bordos recortados › Tirar o halo branco | passou | não tem | passou | passou | vista |  |
| Camada › Fundir camadas | passou | não tem | passou | passou | vista |  |
| Camada › Fundir as que se vêem | passou | não tem | passou | passou | vista |  |
| Camada › Cópia fundida do que se vê | passou | não tem | passou | passou | vista |  |
| Camada › Juntar tudo numa imagem | passou | não tem | passou | passou | vista |  |
| Camada › Soltar o fundo | passou | não tem | passou | passou | vista |  |
| Seleccionar › Tudo | passou | não tem | passou | passou | vista |  |
| Seleccionar › Tirar a selecção | passou | não tem | passou | passou | vista |  |
| Seleccionar › Voltar à última selecção | passou | não tem | passou | passou | vista |  |
| Seleccionar › Inverter | passou | não tem | passou | passou | vista |  |
| Seleccionar › Escolher o assunto | passou | não tem | passou | passou | vista |  |
| Seleccionar › Escolher o céu | passou | não tem | passou | passou | vista |  |
| Seleccionar › Gama de cores… | passou | não tem | passou | passou | vista |  |
| Seleccionar › Zona focada… | passou | não tem | passou | passou | vista |  |
| Seleccionar › Refinar o contorno… | passou | não tem | passou | passou | vista |  |
| Seleccionar › Modificar › Só o contorno… | passou | não tem | passou | passou | vista |  |
| Seleccionar › Modificar › Arredondar… | passou | não tem | passou | passou | vista |  |
| Seleccionar › Modificar › Alargar… | passou | não tem | passou | passou | vista |  |
| Seleccionar › Modificar › Encolher… | passou | não tem | passou | passou | vista |  |
| Seleccionar › Modificar › Esbater | passou | não tem | passou | passou | vista |  |
| Seleccionar › Aumentar às cores vizinhas… | passou | não tem | passou | passou | vista |  |
| Seleccionar › Escolher cores parecidas… | passou | não tem | passou | passou | vista |  |
| Seleccionar › Transformar a selecção | passou | não tem | passou | passou | vista |  |
| Seleccionar › Máscara rápida (Q) | passou | não tem | passou | passou | vista |  |
| Seleccionar › Fazer caminho da selecção… | passou | não tem | passou | passou | vista |  |
| Seleccionar › Guardar a selecção… | passou | não tem | passou | passou | vista |  |
| Seleccionar › Carregar uma selecção… | passou | não tem | passou | passou | vista |  |
| Filtro › Preparar para filtros que se podem alterar | passou | não tem | passou | passou | vista |  |
| Filtro › Dissolver | passou | não tem | passou | passou | vista |  |
| Ver › Aproximar | passou | não tem | não se aplica | não se aplica | vista |  |
| Ver › Afastar | passou | não tem | não se aplica | não se aplica | vista |  |
| Ver › Ver a imagem toda | passou | não tem | não se aplica | não se aplica | vista |  |
| Ver › Tamanho real | passou | não tem | não se aplica | não se aplica | vista |  |
| Ver › Endireitar a vista | passou | não tem | não se aplica | não se aplica | vista |  |
| Ver › Réguas | passou | não tem | não se aplica | não se aplica | vista |  |
| Ver › Guias | passou | não tem | não se aplica | não se aplica | vista |  |
| Ver › Grelha | passou | não tem | não se aplica | não se aplica | vista |  |
| Ver › Encaixar nas guias e nos bordos | passou | não tem | não se aplica | não se aplica | vista |  |
| Ver › Guia nova… | passou | não tem | passou | passou | vista |  |
| Ver › Guias em colunas… | passou | não tem | passou | passou | vista |  |
| Ver › Tirar as guias | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Brilho e contraste | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Níveis | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Curvas | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Exposição | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Vivacidade | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Matiz e saturação | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Equilíbrio de cor | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Preto e branco | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Filtro fotográfico | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Mistura de canais | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Aspecto pronto (LUT) | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Cor selectiva | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Mapa de degradê | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Posterizar | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Limiar | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Inverter as cores | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Sombras e altas luzes | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Substituir cor… | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Tons HDR | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Igualar os tons | passou | não tem | passou | passou | vista |  |
| Imagem › Ajustes › Tirar a cor | passou | não tem | passou | passou | vista |  |
| Filtro › Desfocar › Média | passou | não tem | passou | passou | vista |  |
| Filtro › Desfocar › Desfoque leve | passou | não tem | passou | passou | vista |  |
| Filtro › Desfocar › Desfoque mais forte | passou | não tem | passou | passou | vista |  |
| Filtro › Desfocar › Desfoque de caixa | passou | não tem | passou | passou | vista |  |
| Filtro › Desfocar › Desfoque gaussiano | passou | não tem | passou | passou | vista |  |
| Filtro › Desfocar › Desfoque da lente | passou | não tem | passou | passou | vista |  |
| Filtro › Desfocar › Desfoque de movimento | passou | não tem | passou | passou | vista |  |
| Filtro › Desfocar › Desfoque radial | passou | não tem | passou | passou | vista |  |
| Filtro › Desfocar › Desfoque com forma | passou | não tem | passou | passou | vista |  |
| Filtro › Desfocar › Desfoque inteligente | passou | não tem | passou | passou | vista |  |
| Filtro › Desfocar › Desfoque de superfície | passou | não tem | passou | passou | vista |  |
| Filtro › Desfoques com foco › Campo | passou | não tem | passou | passou | vista |  |
| Filtro › Desfoques com foco › Íris | passou | não tem | passou | passou | vista |  |
| Filtro › Desfoques com foco › Faixa em foco | passou | não tem | passou | passou | vista |  |
| Filtro › Desfoques com foco › Por um caminho | passou | não tem | passou | passou | vista |  |
| Filtro › Desfoques com foco › Em rotação | passou | não tem | passou | passou | vista |  |
| Filtro › Distorcer › Beliscar | passou | não tem | passou | passou | vista |  |
| Filtro › Distorcer › Coordenadas polares | passou | não tem | passou | passou | vista |  |
| Filtro › Distorcer › Ondulação | passou | não tem | passou | passou | vista |  |
| Filtro › Distorcer › Curvar | passou | não tem | passou | passou | vista |  |
| Filtro › Distorcer › Esferizar | passou | não tem | passou | passou | vista |  |
| Filtro › Distorcer › Torcer | passou | não tem | passou | passou | vista |  |
| Filtro › Distorcer › Onda | passou | não tem | passou | passou | vista |  |
| Filtro › Distorcer › Ziguezague | passou | não tem | passou | passou | vista |  |
| Filtro › Ruído › Acrescentar ruído | passou | não tem | passou | passou | vista |  |
| Filtro › Ruído › Tirar pontos | passou | não tem | passou | passou | vista |  |
| Filtro › Ruído › Pó e riscos | passou | não tem | passou | passou | vista |  |
| Filtro › Ruído › Mediana | passou | não tem | passou | passou | vista |  |
| Filtro › Ruído › Reduzir ruído | passou | não tem | passou | passou | vista |  |
| Filtro › Pixelizar › Meio-tom de cor | passou | não tem | passou | passou | vista |  |
| Filtro › Pixelizar › Cristalizar | passou | não tem | passou | passou | vista |  |
| Filtro › Pixelizar › Facetas | passou | não tem | passou | passou | vista |  |
| Filtro › Pixelizar › Fragmentar | passou | não tem | passou | passou | vista |  |
| Filtro › Pixelizar › Gravura a pontos | passou | não tem | passou | passou | vista |  |
| Filtro › Pixelizar › Mosaico | passou | não tem | passou | passou | vista |  |
| Filtro › Pixelizar › Pontilhar | passou | não tem | passou | passou | vista |  |
| Filtro › Luz e nuvens › Nuvens | passou | não tem | passou | passou | vista |  |
| Filtro › Luz e nuvens › Nuvens por diferença | passou | não tem | passou | passou | vista |  |
| Filtro › Luz e nuvens › Fibras | passou | não tem | passou | passou | vista |  |
| Filtro › Luz e nuvens › Reflexo da lente | passou | não tem | passou | passou | vista |  |
| Filtro › Luz e nuvens › Mudar a luz | passou | não tem | passou | passou | vista |  |
| Filtro › Nitidez › Nitidez leve | passou | não tem | passou | passou | vista |  |
| Filtro › Nitidez › Nitidez nos contornos | passou | não tem | passou | passou | vista |  |
| Filtro › Nitidez › Nitidez mais forte | passou | não tem | passou | passou | vista |  |
| Filtro › Nitidez › Nitidez inteligente | passou | não tem | passou | passou | vista |  |
| Filtro › Nitidez › Máscara de nitidez | passou | não tem | passou | passou | vista |  |
| Filtro › Estilizar › Difundir | passou | não tem | passou | passou | vista |  |
| Filtro › Estilizar › Relevo | passou | não tem | passou | passou | vista |  |
| Filtro › Estilizar › Extrudir | passou | não tem | passou | passou | vista |  |
| Filtro › Estilizar › Achar contornos | passou | não tem | passou | passou | vista |  |
| Filtro › Estilizar › Pintura a óleo | passou | não tem | passou | passou | vista |  |
| Filtro › Estilizar › Solarizar | passou | não tem | passou | passou | vista |  |
| Filtro › Estilizar › Azulejos | passou | não tem | passou | passou | vista |  |
| Filtro › Estilizar › Traçar o contorno | passou | não tem | passou | passou | vista |  |
| Filtro › Estilizar › Vento | passou | não tem | passou | passou | vista |  |
| Filtro › Outros › Passa-alto | passou | não tem | passou | passou | vista |  |
| Filtro › Outros › Máximo | passou | não tem | passou | passou | vista |  |
| Filtro › Outros › Mínimo | passou | não tem | passou | passou | vista |  |
| Filtro › Outros › Deslocar | passou | não tem | passou | passou | vista |  |
| Filtro › Outros › Uma cor passa a transparente | passou | não tem | passou | passou | vista |  |
| Filtro › Artísticos › Lápis de cor | passou | não tem | passou | passou | vista |  |
| Filtro › Artísticos › Recorte de papel | passou | não tem | passou | passou | vista |  |
| Filtro › Artísticos › Pincel seco | passou | não tem | passou | passou | vista |  |
| Filtro › Artísticos › Grão de filme | passou | não tem | passou | passou | vista |  |
| Filtro › Artísticos › Fresco | passou | não tem | passou | passou | vista |  |
| Filtro › Artísticos › Brilho néon | passou | não tem | passou | passou | vista |  |
| Filtro › Artísticos › Pinceladas | passou | não tem | passou | passou | vista |  |
| Filtro › Artísticos › Espátula | passou | não tem | passou | passou | vista |  |
| Filtro › Artísticos › Película plástica | passou | não tem | passou | passou | vista |  |
| Filtro › Artísticos › Cartaz com contornos | passou | não tem | passou | passou | vista |  |
| Filtro › Artísticos › Pastéis | passou | não tem | passou | passou | vista |  |
| Filtro › Artísticos › Esfuminho | passou | não tem | passou | passou | vista |  |
| Filtro › Artísticos › Esponja | passou | não tem | passou | passou | vista |  |
| Filtro › Artísticos › Pintura de base | passou | não tem | passou | passou | vista |  |
| Filtro › Artísticos › Aguarela | passou | não tem | passou | passou | vista |  |
| Filtro › Traços › Contornos realçados | passou | não tem | passou | passou | vista |  |
| Filtro › Traços › Traços inclinados | passou | não tem | passou | passou | vista |  |
| Filtro › Traços › Tramado cruzado | passou | não tem | passou | passou | vista |  |
| Filtro › Traços › Traços escuros | passou | não tem | passou | passou | vista |  |
| Filtro › Traços › Contornos a tinta | passou | não tem | passou | passou | vista |  |
| Filtro › Traços › Salpicos | passou | não tem | passou | passou | vista |  |
| Filtro › Traços › Traços de spray | passou | não tem | passou | passou | vista |  |
| Filtro › Traços › Tinta japonesa | passou | não tem | passou | passou | vista |  |
| Filtro › Esboço › Baixo-relevo | passou | não tem | passou | passou | vista |  |
| Filtro › Esboço › Giz e carvão | passou | não tem | passou | passou | vista |  |
| Filtro › Esboço › Carvão | passou | não tem | passou | passou | vista |  |
| Filtro › Esboço › Cromado | passou | não tem | passou | passou | vista |  |
| Filtro › Esboço › Lápis conté | passou | não tem | passou | passou | vista |  |
| Filtro › Esboço › Caneta fina | passou | não tem | passou | passou | vista |  |
| Filtro › Esboço › Trama de meio-tom | passou | não tem | passou | passou | vista |  |
| Filtro › Esboço › Papel de carta | passou | não tem | passou | passou | vista |  |
| Filtro › Esboço › Fotocópia | passou | não tem | passou | passou | vista |  |
| Filtro › Esboço › Gesso | passou | não tem | passou | passou | vista |  |
| Filtro › Esboço › Reticulação | passou | não tem | passou | passou | vista |  |
| Filtro › Esboço › Carimbo | passou | não tem | passou | passou | vista |  |
| Filtro › Esboço › Papel rasgado | passou | não tem | passou | passou | vista |  |
| Filtro › Esboço › Papel molhado | passou | não tem | passou | passou | vista |  |
| Filtro › Textura › Estalado | passou | não tem | passou | passou | vista |  |
| Filtro › Textura › Grão | passou | não tem | passou | passou | vista |  |
| Filtro › Textura › Azulejos partidos | passou | não tem | passou | passou | vista |  |
| Filtro › Textura › Retalhos | passou | não tem | passou | passou | vista |  |
| Filtro › Textura › Vitral | passou | não tem | passou | passou | vista |  |
| Filtro › Textura › Aplicar textura | passou | não tem | passou | passou | vista |  |
| Filtro › Textura › Vidro | passou | não tem | passou | passou | vista |  |
| Filtro › Textura › Ondas do mar | passou | não tem | passou | passou | vista |  |
| Filtro › Textura › Brilho difuso | passou | não tem | passou | passou | vista |  |
| Filtro › Textura › Contornos a brilhar | passou | não tem | passou | passou | vista |  |
| Filtro › Corrigir a lente | passou | não tem | passou | passou | vista |  |
| Camada › Camada de ajuste › Luz | passou | não tem | passou | passou | vista |  |
| Camada › Camada de ajuste › Brilho e contraste | passou | não tem | passou | passou | vista |  |
| Camada › Camada de ajuste › Níveis | passou | não tem | passou | passou | vista |  |
| Camada › Camada de ajuste › Curvas | passou | não tem | passou | passou | vista |  |
| Camada › Camada de ajuste › Exposição | passou | não tem | passou | passou | vista |  |
| Camada › Camada de ajuste › Vivacidade | passou | não tem | passou | passou | vista |  |
| Camada › Camada de ajuste › Matiz e saturação | passou | não tem | passou | passou | vista |  |
| Camada › Camada de ajuste › Equilíbrio de cor | passou | não tem | passou | passou | vista |  |
| Camada › Camada de ajuste › Preto e branco | passou | não tem | passou | passou | vista |  |
| Camada › Camada de ajuste › Filtro fotográfico | passou | não tem | passou | passou | vista |  |
| Camada › Camada de ajuste › Mistura de canais | passou | não tem | passou | passou | vista |  |
| Camada › Camada de ajuste › Aspecto pronto (LUT) | passou | não tem | passou | passou | vista |  |
| Camada › Camada de ajuste › Cor selectiva | passou | não tem | passou | passou | vista |  |
| Camada › Camada de ajuste › Mapa de degradê | passou | não tem | passou | passou | vista |  |
| Camada › Camada de ajuste › Posterizar | passou | não tem | passou | passou | vista |  |
| Camada › Camada de ajuste › Limiar | passou | não tem | passou | passou | vista |  |
| Camada › Camada de ajuste › Inverter as cores | passou | não tem | passou | passou | vista |  |
| Camada › Camada de ajuste › Claridade local e névoa | passou | não tem | passou | passou | vista |  |
| Camada › Camada de ajuste › Grão | passou | não tem | passou | passou | vista |  |
| Camada › Camada de ajuste › Revelação | passou | não tem | passou | passou | vista |  |
| Camada › Camada de filtro › Desfoque gaussiano | passou | não tem | passou | passou | vista |  |
| Camada › Camada de filtro › Desfoque de caixa | passou | não tem | passou | passou | vista |  |
| Camada › Camada de filtro › Desfoque de movimento | passou | não tem | passou | passou | vista |  |
| Camada › Camada de filtro › Desfoque de superfície | passou | não tem | passou | passou | vista |  |
| Camada › Camada de filtro › Máscara de nitidez | passou | não tem | passou | passou | vista |  |
| Camada › Camada de filtro › Nitidez inteligente | passou | não tem | passou | passou | vista |  |
| Camada › Camada de filtro › Acrescentar ruído | passou | não tem | passou | passou | vista |  |
| Camada › Camada de filtro › Mediana | passou | não tem | passou | passou | vista |  |
| Camada › Camada de filtro › Pó e riscos | passou | não tem | passou | passou | vista |  |
| Camada › Camada de filtro › Mosaico | passou | não tem | passou | passou | vista |  |
| Camada › Camada de filtro › Relevo | passou | não tem | passou | passou | vista |  |
| Camada › Camada de filtro › Achar contornos | passou | não tem | passou | passou | vista |  |
| Camada › Camada de filtro › Passa-alto | passou | não tem | passou | passou | vista |  |
| Camada › Camada de filtro › Máximo | passou | não tem | passou | passou | vista |  |
| Camada › Camada de filtro › Mínimo | passou | não tem | passou | passou | vista |  |
| Todas as linhas dos menus abrem | passou | não tem | não se aplica | não se aplica | vista |  |

### Painéis e teclas (29)

| O quê | Gesto | Opções e teclas | Desfazer e refazer | Gravar e reabrir | Captura | O que falhou, ou se mediu |
|---|---|---|---|---|---|---|
| Opacidade | passou | não tem | passou | passou | vista |  |
| Enchimento | passou | não tem | passou | passou | vista |  |
| Mistura | passou | não tem | passou | passou | vista |  |
| Trancar a posição | passou | não tem | passou | passou | vista |  |
| Força e esbater da máscara | passou | não tem | passou | passou | vista |  |
| Camada de degradê | passou | não tem | passou | passou | vista |  |
| Contorno da forma | passou | não tem | passou | passou | vista |  |
| Carácter | passou | não tem | passou | passou | vista |  |
| Parágrafo | passou | não tem | passou | passou | vista |  |
| Regular uma camada de ajuste | passou | não tem | passou | passou | vista |  |
| Regular um efeito outra vez | passou | não tem | passou | passou | vista |  |
| Regular um filtro outra vez | passou | não tem | passou | passou | vista |  |
| Esconder um efeito | passou | não tem | passou | passou | vista |  |
| Cores guardadas | passou | não tem | não se aplica | não se aplica | vista |  |
| Histograma | passou | não tem | não se aplica | não se aplica | vista |  |
| Canais: ver um a um | passou | não tem | não se aplica | não se aplica | vista |  |
| Canais: guardar a selecção | passou | não tem | passou | passou | vista |  |
| Caminhos: guardar e apagar | passou | não tem | passou | passou | vista |  |
| Histórico: saltar para um passo | passou | não tem | não se aplica | não se aplica | vista |  |
| Alinhar com a ferramenta Mover | passou | não tem | passou | passou | vista |  |
| Atalhos dos menus | passou | não tem | passou | passou | vista |  |
| Copiar e colar | passou | não tem | passou | passou | vista |  |
| Cortar a meio de uma transformação | passou | não tem | passou | passou | vista |  |
| Janela aberta não se grava sozinha | passou | não tem | não se aplica | não se aplica | vista |  |
| Copiar, cortar e colar depois de escrever um número | passou | não tem | não se aplica | não se aplica | vista |  |
| Arrastar com a imagem reduzida | passou | não tem | não se aplica | não se aplica | vista |  |
| Arrastar numa imagem de 27 MP | passou | não tem | não se aplica | não se aplica | vista | 25.1 imagens por segundo a 6000 × 4500, por memória partilhada |
| Aproximar com um recorte por aplicar | passou | não tem | não se aplica | não se aplica | vista |  |
| Abrir um menu com um recorte por aplicar | passou | não tem | passou | passou | vista |  |
<!-- /tabela-da-foto -->

`cargo build --release --locked`, e aponta-se com `HN_HN_FOTO`). Os trabalhos ficam em `Documentos/HN Estúdio/Foto`.

## Módulo Vetor (29/12/2026)

Para logótipos e placas. As ferramentas são as do motor: o ecrã manda-lhe o rato e o teclado e desenha as guias e as pegas que ele
devolve. Ainda não foi usado num trabalho a sério, e nada disto está dado como feito sem o Diogo o testar.

**Prova:** cada ferramenta usa-se com o rato, no programa instalado em Windows (`e2e/vetor.mjs`), e o resultado confere-se no documento.
A tabela escreve-se sozinha a partir desse teste (`scripts/vetor-tabela.mjs`): nenhuma linha passa por parecer igual a outra.

<!-- vetor:tabela -->
Total: 115 ferramentas na barra; 115 passaram, 0 falharam, 0 não testadas.

| Ferramenta | Gesto com o rato | Teclas auxiliares e outros gestos | Opções mexidas | Desfazer e refazer | Gravar e reabrir igual | Captura | Resultado |
|---|---|---|---|---|---|---|---|
| Selecção | passou | Shift junta à escolha; Alt a arrastar faz uma cópia; o rectângulo de escolha apanha os dois; a pega do canto muda o tamanho | não tem | passou | passou | vista | **passou** |
| Selecção directa | passou | — | não tem | passou | passou | vista | **passou** |
| Selecção de grupo | passou | — | não tem | passou | passou | vista | **passou** |
| Pontos partilhados | passou | — | não tem | passou | passou | vista | **passou** |
| Seleccionar por caminho | passou | — | Ignorar os preenchimentos | não se aplica | não se aplica | vista | **passou** |
| Varinha mágica | passou | — | não tem | não se aplica | não se aplica | vista | **passou** |
| Laço | passou | — | não tem | não se aplica | não se aplica | vista | **passou** |
| Laço envolvente | passou | — | não tem | não se aplica | não se aplica | vista | **passou** |
| Laço poligonal | passou | — | não tem | não se aplica | não se aplica | vista | **passou** |
| Caneta | passou | fecha ao clicar no primeiro ponto; Shift prende a direcção | não tem | passou | passou | vista | **passou** |
| Juntar ponto de âncora | passou | — | não tem | passou | passou | vista | **passou** |
| Tirar ponto de âncora | passou | — | não tem | passou | passou | vista | **passou** |
| Ponto de âncora | passou | — | não tem | passou | passou | vista | **passou** |
| Caneta rápida | passou | — | Traço seguinte, Volta | passou | passou | vista | **passou** |
| Caneta inteligente | passou | — | Troço seguinte | passou | passou | vista | **passou** |
| Curvatura | passou | — | não tem | passou | passou | vista | **passou** |
| Texto | passou | arrastar faz uma caixa de texto | não tem | passou | passou | vista | **passou** |
| Texto em área | passou | — | não tem | passou | passou | vista | **passou** |
| Texto em caminho | passou | — | não tem | passou | passou | vista | **passou** |
| Texto vertical | passou | — | não tem | passou | passou | vista | **passou** |
| Texto vertical em área | passou | — | não tem | passou | passou | vista | **passou** |
| Texto vertical em caminho | passou | — | não tem | passou | passou | vista | **passou** |
| Retocar letras | passou | — | não tem | passou | passou | vista | **passou** |
| Linha | passou | Shift prende a 45 graus | Encher a linha, Unir às pontas | passou | passou | vista | **passou** |
| Arco | passou | — | Base ao longo de, Fechado, Encher o arco, Unir às pontas, Comprimento em X, Comprimento em Y, Inclinação | passou | passou | vista | **passou** |
| Arco por três pontos | passou | — | Direcção, Unir às pontas, Encaixar em tangente | passou | passou | vista | **passou** |
| Espiral | passou | — | Sentido dos ponteiros, Redução por volta, Segmentos | passou | passou | vista | **passou** |
| Grelha rectangular | passou | — | Inclinar as colunas, Colunas, Com preenchimento, Moldura à volta, Altura, Inclinar as linhas, Linhas, Largura | passou | passou | vista | **passou** |
| Grelha polar | passou | — | Caminho composto, Anéis, Inclinar os anéis, Com preenchimento, Altura, Divisões, Inclinar as divisões, Largura | passou | passou | vista | **passou** |
| Rectângulo | passou | Shift faz um quadrado; Alt desenha a partir do centro | não tem | passou | passou | vista | **passou** |
| Rectângulo arredondado | passou | Shift faz um quadrado | Raio dos cantos | passou | passou | vista | **passou** |
| Elipse | passou | Shift faz um círculo | Pontos | passou | passou | vista | **passou** |
| Polígono | passou | a seta para cima junta um lado | Lados | passou | passou | vista | **passou** |
| Estrela | passou | — | Pontas, Raio de dentro | passou | passou | vista | **passou** |
| Brilho de lente | passou | — | Brilho, Diâmetro, Direcção, Desfoque, Crescimento, Maior, Mais comprido, Opacidade, Comprimento do caminho, Desfoque dos raios, Raios, Com raios, Anéis, Com anéis | passou | passou | vista | **passou** |
| Círculo por pontos | passou | — | Mostrar o centro, Medir pelo, Cor, Diâmetro, Arrastar o terceiro ponto, Desenhar a partir do centro, Mostrar os raios, Medidas redondas, Quatro pontos certos, Tangente ao caminho de partida | passou | passou | vista | **passou** |
| Círculo de curvatura | passou | — | Mostrar o raio, Raio constante, Distância de encaixe, Encaixar sem guias, Quatro pontos certos | passou | passou | vista | **passou** |
| Pincel | passou | — | Fechar a menos de, Emendar a menos de, Suavidade do traço, Com preenchimento, Unir às pontas, Deixar escolhido | passou | passou | vista | **passou** |
| Pincel de mancha | passou | — | Ângulo, Variar o ângulo, Variação do ângulo, Suavidade do traço, Deixar escolhido, Unir só ao que está escolhido, Arredondamento, Variar o arredondamento, Variação do arredondamento, Tamanho, Variar o tamanho, Variação do tamanho | passou | passou | vista | **passou** |
| Desenhar formas à mão | passou | — | não tem | passou | passou | vista | **passou** |
| Lápis | passou | — | Alt suaviza, Fechar a menos de, Emendar a menos de, Suavidade do traço, Com preenchimento, Unir às pontas, Deixar escolhido, Ajustar enquanto se desenha, Mostrar enquanto se faz | passou | passou | vista | **passou** |
| Suavizar | passou | — | Suavidade do traço, Suavidade | passou | passou | vista | **passou** |
| Borracha de caminho | passou | — | não tem | passou | passou | vista | **passou** |
| Unir | passou | — | não tem | passou | passou | vista | **passou** |
| Borracha | passou | — | Ângulo, Variar o ângulo, Variação do ângulo, Arredondamento, Variar o arredondamento, Variação do arredondamento, Tamanho, Variar o tamanho, Variação do tamanho | passou | passou | vista | **passou** |
| Tesoura | passou | — | não tem | passou | passou | vista | **passou** |
| Faca | passou | — | não tem | passou | passou | vista | **passou** |
| Aparar nos cruzamentos | passou | — | Unir às pontas | passou | passou | vista | **passou** |
| Espelhar e cortar | passou | — | Eixo, Ficar com o lado | passou | passou | vista | **passou** |
| Corte em linha | passou | — | não tem | passou | passou | vista | **passou** |
| Corte em rectângulo | passou | — | não tem | passou | passou | vista | **passou** |
| Rodar | passou | Shift prende a 45 graus; Alt deixa uma cópia | não tem | passou | passou | vista | **passou** |
| Reflectir | passou | — | não tem | passou | passou | vista | **passou** |
| Escalar | passou | Shift mantém a proporção | não tem | passou | passou | vista | **passou** |
| Inclinar | passou | — | não tem | passou | passou | vista | **passou** |
| Remodelar | passou | — | não tem | passou | passou | vista | **passou** |
| Largura do traço | passou | — | não tem | passou | passou | vista | **passou** |
| Deformar | passou | — | Mexer nos pontos, Mexer nas pegas de entrada, Mexer nas pegas de saída, Ângulo, Complexidade, Pormenor, Altura, Horizontal, Intensidade, Ritmo, Mostrar o pincel, Simplificar, Simplificar no fim, Usar a pressão da caneta, Vertical, Largura | passou | passou | vista | **passou** |
| Remoinho | passou | — | Mexer nos pontos, Mexer nas pegas de entrada, Mexer nas pegas de saída, Ângulo, Complexidade, Pormenor, Altura, Horizontal, Intensidade, Ritmo, Mostrar o pincel, Simplificar, Simplificar no fim, Usar a pressão da caneta, Vertical, Largura | passou | passou | vista | **passou** |
| Encolher | passou | — | Mexer nos pontos, Mexer nas pegas de entrada, Mexer nas pegas de saída, Ângulo, Complexidade, Pormenor, Altura, Horizontal, Intensidade, Ritmo, Mostrar o pincel, Simplificar, Simplificar no fim, Usar a pressão da caneta, Vertical, Largura | passou | passou | vista | **passou** |
| Inchar | passou | — | Mexer nos pontos, Mexer nas pegas de entrada, Mexer nas pegas de saída, Ângulo, Complexidade, Pormenor, Altura, Horizontal, Intensidade, Ritmo, Mostrar o pincel, Simplificar, Simplificar no fim, Usar a pressão da caneta, Vertical, Largura | passou | passou | vista | **passou** |
| Recortes em concha | passou | — | Mexer nos pontos, Mexer nas pegas de entrada, Mexer nas pegas de saída, Ângulo, Complexidade, Pormenor, Altura, Horizontal, Intensidade, Ritmo, Mostrar o pincel, Simplificar, Simplificar no fim, Usar a pressão da caneta, Vertical, Largura | passou | passou | vista | **passou** |
| Cristalizar | passou | — | Mexer nos pontos, Mexer nas pegas de entrada, Mexer nas pegas de saída, Ângulo, Complexidade, Pormenor, Altura, Horizontal, Intensidade, Ritmo, Mostrar o pincel, Simplificar, Simplificar no fim, Usar a pressão da caneta, Vertical, Largura | passou | passou | vista | **passou** |
| Enrugar | passou | — | Mexer nos pontos, Mexer nas pegas de entrada, Mexer nas pegas de saída, Ângulo, Complexidade, Pormenor, Altura, Horizontal, Intensidade, Ritmo, Mostrar o pincel, Simplificar, Simplificar no fim, Usar a pressão da caneta, Vertical, Largura | passou | passou | vista | **passou** |
| Transformação livre | passou | — | Manter as proporções, Modo | passou | passou | vista | **passou** |
| Marioneta | passou | — | Alargar a malha, Mostrar a malha | passou | passou | vista | **passou** |
| Construtor de formas | passou | Alt tira uma parte | Clicar no traço parte o caminho, Mostrar as amostras no cursor, Detectar falhas, Tamanho da falha, Cor do realce, Realçar o preenchimento, Realçar o traço, Contar os abertos como fechados, Ir buscar a cor a, Gesto | passou | passou | vista | **passou** |
| Balde de pintura dinâmica | passou | — | Cor do realce, Mostrar as amostras no cursor, Realçar, Pintar os preenchimentos, Pintar os traços, Largura | passou | passou | vista | **passou** |
| Preencher área | passou | — | Detectar falhas, Tamanho da falha, Contar os abertos como fechados | passou | passou | vista | **passou** |
| Selecção de pintura dinâmica | passou | — | Cor do realce, Escolher preenchimentos, Escolher traços, Largura | passou | passou | vista | **passou** |
| Grelha de perspectiva | passou | — | não tem | passou | passou | vista | **passou** |
| Selecção em perspectiva | passou | — | não tem | passou | passou | vista | **passou** |
| Malha | passou | — | não tem | passou | passou | vista | **passou** |
| Gradiente | passou | — | não tem | passou | passou | vista | **passou** |
| Conta-gotas | passou | — | não tem | passou | passou | vista | **passou** |
| Medir | passou | — | não tem | não se aplica | não se aplica | vista | **passou** |
| Mistura | passou | — | não tem | passou | passou | vista | **passou** |
| Objectos no caminho | passou | — | Rodar | passou | passou | vista | **passou** |
| Cota | passou | — | Modo | passou | passou | vista | **passou** |
| Ligação entre objectos | passou | — | Seta, Caminho | passou | passou | vista | **passou** |
| Pulverizar símbolos | passou | — | Densidade, Diâmetro, Intensidade, Mostrar o pincel, Transparência, Juntar, Tamanho, Rodar, Tinta, Estilo, Usar a pressão da caneta | passou | passou | vista | **passou** |
| Deslocar símbolos | passou | — | Densidade, Diâmetro, Intensidade, Método, Mostrar o pincel, Usar a pressão da caneta | passou | passou | vista | **passou** |
| Juntar símbolos | passou | — | Densidade, Diâmetro, Intensidade, Método, Mostrar o pincel, Usar a pressão da caneta | passou | passou | vista | **passou** |
| Tamanho dos símbolos | passou | — | Mudar a densidade, Densidade, Diâmetro, Intensidade, Método, Manter as proporções, Mostrar o pincel, Usar a pressão da caneta | passou | passou | vista | **passou** |
| Rodar símbolos | passou | — | Densidade, Diâmetro, Intensidade, Método, Mostrar o pincel, Usar a pressão da caneta | passou | passou | vista | **passou** |
| Tingir símbolos | passou | — | Cor, Densidade, Diâmetro, Intensidade, Método, Mostrar o pincel, Usar a pressão da caneta | passou | passou | vista | **passou** |
| Transparência dos símbolos | passou | — | Densidade, Diâmetro, Intensidade, Método, Mostrar o pincel, Usar a pressão da caneta | passou | passou | vista | **passou** |
| Estilo dos símbolos | passou | — | Densidade, Diâmetro, Intensidade, Método, Mostrar o pincel, Usar a pressão da caneta | passou | passou | vista | **passou** |
| Gráfico de colunas | passou | — | não tem | passou | passou | vista | **passou** |
| Gráfico de colunas empilhadas | passou | — | não tem | passou | passou | vista | **passou** |
| Gráfico de barras | passou | — | não tem | passou | passou | vista | **passou** |
| Gráfico de barras empilhadas | passou | — | não tem | passou | passou | vista | **passou** |
| Gráfico de linhas | passou | — | não tem | passou | passou | vista | **passou** |
| Gráfico de área | passou | — | não tem | passou | passou | vista | **passou** |
| Gráfico de dispersão | passou | — | não tem | passou | passou | vista | **passou** |
| Gráfico circular | passou | — | não tem | passou | passou | vista | **passou** |
| Gráfico de radar | passou | — | não tem | passou | passou | vista | **passou** |
| Prancheta | passou | — | Levar o desenho com a prancheta, Escalar o desenho com a prancheta | passou | passou | vista | **passou** |
| Fatia | passou | — | não tem | passou | passou | vista | **passou** |
| Selecção de fatia | passou | — | não tem | passou | passou | vista | **passou** |
| Mão | passou | — | não tem | não se aplica | não se aplica | vista | **passou** |
| Rodar a vista | passou | — | não tem | não se aplica | não se aplica | vista | **passou** |
| Mosaico de impressão | passou | — | não tem | passou | passou | vista | **passou** |
| Zoom | passou | — | não tem | não se aplica | não se aplica | vista | **passou** |
| Apagar pontos de âncora | passou | — | Pressão da caneta, Tamanho, Tolerância | passou | passou | vista | **passou** |
| Prolongar caminho | passou | — | Modo | passou | passou | vista | **passou** |
| Medir e inspeccionar | passou | — | não tem | não se aplica | não se aplica | vista | **passou** |
| Forma paramétrica | passou | — | Quantos, Altura, Tipo, Raio, Rotação, Fim da fatia, Fatia aberta, Início da fatia, Largura | passou | passou | vista | **passou** |
| Cantos | passou | — | Tipo, Raio, Usar o último raio | passou | passou | vista | **passou** |
| Deslizar ponto de âncora | passou | — | não tem | passou | passou | vista | **passou** |
| Juntar arestas partilhadas | passou | — | Diâmetro, Mover as duas arestas, Tolerância | passou | passou | vista | **passou** |
| Círculo tangente | passou | — | Juntar pontos aos caminhos, Guardar o último raio, Mostrar o centro, Cor, Mostrar os raios, Raio, Distância de encaixe, Encaixar sem guias | passou | passou | vista | **passou** |
| Paralela | passou | — | Quantos, Apagar o original, Distância, Cantos, Mostrar enquanto se faz, Limite do bico | passou | passou | vista | **passou** |
| Contornos sucessivos | passou | — | Cantos, Limite do bico | passou | passou | vista | **passou** |
| Caixa 3D | passou | — | Rodar em X, Rodar em Y, Rodar em Z, Paralelas em X, Paralelas em Y, Paralelas em Z | passou | passou | vista | **passou** |
<!-- /vetor:tabela -->

**Resposta à mão (Windows, 29/12/2026):** a arrastar um objecto entre 300, com a tela de 950 × 717, cada movimento demora 5,4 ms pela
memória partilhada e 26,3 ms sem ela (o valor do meio de 60 movimentos, na máquina de testes do GitHub).

**O resto, provado da mesma maneira:** os comandos dos menus, os efeitos, as opções de cada ferramenta e os botões dos painéis (cada um
tem de mudar alguma coisa, sem erro); abrir e exportar SVG, PDF, AI, EPS e PNG e voltar a abri-los; PDF com sangria, marcas de corte e
CMYK; várias pranchetas; um ficheiro estragado; claro e escuro; as cinco línguas.

**Logótipos:** abrem de Marketing → Marcas, numa cópia. **Placas:** os pedidos lêem-se dos pedidos à gráfica e o modelo abre com o
nome, o escalão e o ano. O modelo é um exemplo e di-lo: falta o ficheiro e a medida da placa verdadeira (`src/ecras/vetor/placa.ts`).
Vê o pedido quem vê a tarefa dele no Hub. O parceiro e o escalão tiram-se do texto que o Hub escreve na tarefa: se esse texto mudar de
forma, os campos ficam vazios e escrevem-se à mão. A função própria do Hub (`placas_o_estado`) só responde a quem gere parceiros.

**Avisos ao abrir e ao exportar:** diz-se o que o formato não leva e que letras faltam no computador. O EPS sai em CMYK, e avisa.
Exportar por cima do ficheiro de origem só depois de perguntar, também num trabalho reaberto noutro dia.

**Fora desta versão, e porquê:**
- Pegas e janelas que só existem no ecrã original do motor, fora das ferramentas, e que teriam de ser feitas de novo: fatias de um
  símbolo (9 partes), modo próprio da ferramenta Shaper, eixo do espelho, divisória «antes e depois» do vectorizar, pegas das
  repetições (o valor muda-se no painel).
- Pôr um desenho sobre a fotografia de um produto (mockup): não é preciso para logótipos nem placas.
- Texto que continua de uma caixa para outra: não deu tempo.
- Efeitos de imagem, 3D e combinar formas como efeito: o motor tem-nos, o menu Efeito não os mostra. Combinar formas faz-se no painel.
- Rótulos com texto legal (o Hub já os faz) e pedir por palavras: fora por decisão.

**Limites conhecidos:** a cota escrita dentro do desenho sai com ponto («35.28 mm»), porque é o motor que a escreve. A legenda de um gráfico novo diz «Series 1» até se carregar em «Aplicar» na janela dos dados. Um texto cuja letra não
está no computador só se escreve depois de lhe mudar a letra.

**Onde está:** o ecrã em `src/ecras/vetor/`, a ponte em `src-tauri/src/vetor/` e `src-tauri/src/motores/` (comum à Foto), o motor em
`motor-vetor/`. Os trabalhos ficam em `Documentos/HN Estúdio/Vetor`.

## Módulo Marcas (29/12/2026)

Uma linha por função. **Resultado:** `passou` = usada no ecrã, no Chromium, com um Hub, um Drive e marcas inventados, e o resultado
conferido (`node e2e/marcas-navegador.mjs`); `testes` = a parte do computador contra um Hub e um Drive a fingir
(`cargo test --lib hub::marca`). A descarga foi
ainda corrida uma vez, em Linux, contra o Drive verdadeiro, com um ficheiro de cada formato que lá há. No Windows (corrida #237) passaram os `testes`
e abriu-se o módulo em claro e escuro, sem entrar no Hub. **Ninguém o usou ainda com uma conta no Hub verdadeiro.**

| Função | Resultado |
|---|---|
| Abrir as Marcas a partir do Início; entrar com a conta do Hub; entrar outra vez quando a sessão acaba | passou |
| Lista das marcas, com contas, cores, secções e licenças; procurar uma marca | passou, testes |
| Sem ligação, sem permissão, erro do Hub, sem marcas, marca que saiu do Hub, marca sem ficheiros: cada um com a sua frase | passou, testes |
| Ler outra vez do Hub; uma falha não apaga o que se via | passou |
| Copiar HEX, RGB, CMYK e Pantone; o que falta diz «Por preencher no Hub»; copiar as cores todas | passou |
| Miniaturas com a transparência, sobre xadrez, claro ou escuro; miniatura que falha, com o motivo | passou, testes |
| Amostra das letras com o texto que se escrever | passou |
| Filtrar por secção e formato, procurar, limpar os filtros | passou |
| Tom de voz: ler e copiar | passou |
| Licenças: válida, a acabar em 30 dias, passou, sem data, falta; ver ou copiar a ligação | passou |
| Registo que é só uma ligação: copiar | passou |
| Abrir no Hub e ver no Drive | endereço conferido; abrir o navegador não testado |
| Descarregar um, vários ou a marca toda, com as licenças por confirmar ditas antes | passou, testes |
| Escolher a pasta na janela do Windows | não testado |
| Ficheiros que já existem: outro nome, deixar, substituir ou cancelar | passou, testes |
| Andamento, parar, descarregar os que faltam, continuar noutro módulo | passou, testes |
| Falha a meio, disco cheio, limite do Drive, ficheiro não partilhado | passou, testes |
| Abrir a pasta | passou até ao pedido; o Explorador não testado |
| Limpar o que ficou a meio se o Estúdio se fechar durante uma descarga | testes |
| Só com o teclado; foco preso na pergunta e devolvido ao sair; regras WCAG 2.1 AA com o axe | passou, com uma excepção em baixo |
| Leitor de ecrã verdadeiro (Narrador, NVDA) | não testado |
| Claro e escuro; cinco línguas a 1100 × 700 sem nada cortado | passou; as traduções não foram revistas por quem fala as línguas |

- O branco sobre o cor-de-rosa dos botões principais tem 4,44 de contraste, e a regra pede 4,5. É o botão comum a todos os
  módulos e não se mudou aqui.

## Módulo Página (30/12/2026)

A nossa versão do InDesign: folhetos, livretos e manuais. O motor é código aberto de terceiros, num processo à parte.

**Prova:** o mesmo guião (`e2e/pagina-guiao.mjs`) usa cada função com o rato e o teclado e confere o resultado no documento ou no
ficheiro que saiu. `Linux` = passou com o ecrã num Chromium e o motor verdadeiro (`e2e/pagina-navegador.mjs`). `Windows` = passou no
editor instalado (`e2e/pagina.mjs`). O que só tem `Linux` não está provado em Windows. Na corrida de ensaio n.º 248 (30/12/2026) passaram em Windows 99 provas de 99.

<!-- pagina:tabela -->
| Função | Prova |
|---|---|
| aspecto · Claro e escuro, nas cinco línguas | Linux, Windows |
| caderno · As miniaturas aparecem ao descer a coluna | Linux, Windows |
| caderno · Colocar do disco junta, e «Trocar imagem» troca | Linux, Windows |
| caderno · Copiar numa página e colar noutra | Linux, Windows |
| caderno · Número de página que não cabe na mestra: trava, e «Ver onde» leva à mestra | Linux, Windows |
| caderno · Sangria diferente em cada lado não se perde | Linux, Windows |
| caderno · Seleccionar tudo e apagar só mexe na página à vista | Linux, Windows |
| caderno · Várias imagens seguidas ficam todas | Linux, Windows |
| caixas · Colunas e folga por dentro | Linux, Windows |
| caixas · Desligar as caixas | Linux, Windows |
| caixas · Ligar duas caixas: o texto que não cabe passa para a segunda | Linux, Windows |
| caixas · Texto na vertical e crescer com o texto | Linux, Windows |
| colar · Desenhar por cima do texto em que se estava a escrever | Linux, Windows |
| colar · Desenhar, copiar e colar logo a seguir, sem esperar pelos painéis | Linux, Windows |
| colar · O nome da casa, copiado de um texto, cola-se como texto | Linux, Windows |
| colar · O que se copiou noutro módulo avisa, e não escreve o nome dele | Linux, Windows |
| colar · Texto para outro programa | Linux, Windows |
| colar · Texto vindo de outro programa | Linux, Windows |
| exportar · «Ver onde» leva à caixa cortada | Linux, Windows |
| exportar · Com texto cortado não deixa exportar, e só sai depois de aceite | Linux, Windows |
| exportar · IDML, e voltar a trazê-lo: avisa primeiro e só abre com um sim | Linux, Windows |
| exportar · PDF para a gráfica, com sangria e marcas | Linux, Windows |
| exportar · PDF para ver no ecrã | Linux, Windows |
| exportar · PNG de cada página | Linux, Windows |
| ferramentas · addAnchor: põe um ponto no traçado | Linux, Windows |
| ferramentas · convertDirection: faz de um canto uma curva | Linux, Windows |
| ferramentas · deleteAnchor: tira um ponto do traçado | Linux, Windows |
| ferramentas · directSelection: puxa um canto da forma | Linux, Windows |
| ferramentas · ellipse, pelo teclado: escolhe-se só com o teclado | Linux, Windows |
| ferramentas · ellipse: faz uma elipse | Linux, Windows |
| ferramentas · ellipseFrame: faz uma moldura redonda | Linux, Windows |
| ferramentas · erase: apaga parte do traço | Linux, Windows |
| ferramentas · eyedropper: leva o aspecto de um objecto para outro | Linux, Windows |
| ferramentas · freeTransform: puxa e roda na mesma ferramenta | Linux, Windows |
| ferramentas · gradientSwatch: põe um degradê | Linux, Windows |
| ferramentas · hand: arrasta a página | Linux, Windows |
| ferramentas · line: faz uma linha | Linux, Windows |
| ferramentas · measure: mede sem mexer em nada | Linux, Windows |
| ferramentas · pen: faz um traçado ponto a ponto | Linux, Windows |
| ferramentas · pencil: desenha à mão | Linux, Windows |
| ferramentas · polygon: faz um polígono | Linux, Windows |
| ferramentas · polygonFrame: faz uma moldura de vários lados | Linux, Windows |
| ferramentas · rectangle: faz um rectângulo | Linux, Windows |
| ferramentas · rectangleFrame: faz uma moldura | Linux, Windows |
| ferramentas · rotate: roda | Linux, Windows |
| ferramentas · scale: aumenta | Linux, Windows |
| ferramentas · scissors: corta o contorno | Linux, Windows |
| ferramentas · shear: inclina | Linux, Windows |
| ferramentas · smooth: alisa o traço | Linux, Windows |
| ferramentas · type: faz uma caixa de texto | Linux, Windows |
| ferramentas · typeOnPath: escreve ao longo de uma linha | Linux, Windows |
| ferramentas · zoom: aproxima | Linux, Windows |
| marca · Apagar uma cor: sem uso vai-se logo, em uso pergunta por qual se troca | Linux, Windows |
| marca · Cor da marca no preenchimento | Linux |
| marca · Cor nova em tintas, com nome | Linux, Windows |
| marca · Logótipo da marca na página | Linux |
| menu-editar · Todas as entradas do menu Editar | Linux, Windows |
| menu-objecto · Todas as entradas do menu Objecto | Linux, Windows |
| menu-paginas · Todas as entradas do menu Páginas | Linux, Windows |
| menu-tabela · Todas as entradas do menu Tabela | Linux, Windows |
| menu-texto · Todas as entradas do menu Texto | Linux, Windows |
| menu-ver · Todas as entradas do menu Ver | Linux, Windows |
| objectos · Alinhar ao centro da página | Linux, Windows |
| objectos · Arrastar com o rato | Linux, Windows |
| objectos · Camadas: nova, esconder e apagar | Linux, Windows |
| objectos · Cantos redondos | Linux, Windows |
| objectos · Desenhar um rectângulo e pô-lo no sítio em milímetros | Linux, Windows |
| objectos · Guia tirada da régua | Linux, Windows |
| objectos · Opacidade, sombra e texto à volta | Linux, Windows |
| objectos · Pôr uma imagem e encaixá-la | Linux, Windows |
| objectos · Preenchimento, traço e intensidade | Linux, Windows |
| objectos · Puxar por um canto | Linux, Windows |
| paginas · Clicar numa página da coluna leva lá | Linux, Windows |
| paginas · Índice pelos títulos | Linux, Windows |
| paginas · Inserir páginas pela janela | Linux, Windows |
| paginas · Margens e colunas | Linux, Windows |
| paginas · Mover e apagar páginas | Linux, Windows |
| paginas · Numeração que recomeça | Linux, Windows |
| paginas · Página-mestra com número de página | Linux, Windows |
| tabela · Escolher a linha e juntar as células | Linux, Windows |
| tabela · Juntar linha e coluna, fundo da célula | Linux, Windows |
| tabela · Tabela nova, escrever e saltar de célula | Linux, Windows |
| texto · Caixa de texto com o rato, e escrever | Linux, Windows |
| texto · Corpo, entrelinha e alinhamento na barra | Linux, Windows |
| texto · Desfazer e refazer | Linux, Windows |
| texto · Enter faz um parágrafo novo e Backspace volta atrás | Linux, Windows |
| texto · Escolher a letra na lista | Linux, Windows |
| texto · Estilo de parágrafo: criar, mudar o nome e voltar a aplicar | Linux, Windows |
| texto · Guarda sozinho e reabre igual | Linux, Windows |
| texto · Passar as mudanças para o estilo | Linux, Windows |
| texto · Procurar e trocar | Linux, Windows |
| texto · Recuos, espaços, capitular e lista no painel | Linux, Windows |
<!-- /pagina:tabela -->

| À parte do guião | Prova |
|---|---|
| Abrir quatro IDML verdadeiros do InDesign (7, 8, 84 e 63 páginas), mexer e exportar em PDF | Linux |
| Abrir um INDD verdadeiro pelo ecrã (84 páginas), mexer e exportar em PDF | Linux |
| Foto, Vetor e Página abertas à vez, duas vezes, na mesma sessão (`e2e/junto.mjs`) | Windows |
| Leitor de ecrã verdadeiro (Narrador, NVDA) | por provar |
| Traduções revistas por quem fala as línguas | por fazer |

**Texto igual ao InDesign?** Com as letras instaladas, comparou-se onde acaba cada linha no PDF do InDesign e no nosso, em linhas de 5 ou
mais palavras de sete documentos públicos (Linux). Em seis: 368 de 373 linhas (98,7 %) iguais. No sétimo, um livro de 63 páginas com o
texto justificado: 598 de 859 (69,6 %); aí o texto muda de linha, passa para a página seguinte e pode deixar de caber.
Procurou-se também o que desaparece: em 5 folhas, nenhuma letra. No livro, 358 de 50 608 letras: as dos fins de texto que deixaram de
caber e os números de página, escritos com uma letra que faltava. As duas coisas travam a exportação. Nos cartões falta só o texto que
está dentro de ilustrações ligadas que não vieram com o ficheiro, e essas também travam.
Ao abrir, o ecrã diz quantos parágrafos justificados há. É por serem justificados que se avisa; a causa exacta dentro do motor não se apurou.

**O que não se deixa passar:** texto que não cabe, letra que falta no computador e imagem perdida travam a exportação até se corrigir ou
se marcar cada aviso. Várias imagens perdidas são um aviso só, com os nomes todos. Antes de abrir um ficheiro do InDesign diz-se o que muda,
e o original nunca se toca.

**Fora desta versão, e porquê:**
- Gravar em INDD: o motor não o faz. Sai IDML, que o InDesign abre.
- Ferramentas Página, Intervalo, Recolher e Colocar conteúdo, Texto vertical, Tema de cor, Nota e Difusão de degradê: não são precisas para folhetos e manuais.
- Documentos fiscais e rótulos com texto legal: fora por decisão.

**Limites conhecidos do motor:** o espaço entre pares de letras «óptico» não é igual ao do InDesign; as ligações dentro de tabelas perdem-se ao
abrir um IDML; o corrector ortográfico só sabe inglês, por isso não está no ecrã; não há PDF/X-3 (há X-4); as letras têm de estar
instaladas em Windows, não basta uma pasta do trabalho. Cada PDF pesa pelo menos 2 MB, que são o perfil de cor da impressão.

**Onde está:** o ecrã em `src/ecras/pagina/`, a ponte em `src-tauri/src/pagina/` e `src-tauri/src/motores/` (comum), o motor em
`motor-pagina/`. Os trabalhos ficam em `Documentos/HN Estúdio/Página`.

## Módulo Biblioteca (30/12/2026)

Uma linha por função. **Resultado:** `passou` = usada no ecrã, no Chromium em Linux, com um Hub, um Drive, pastas e ficheiros
inventados, e o resultado conferido (`node e2e/biblioteca-navegador.mjs`); `testes` = a parte do computador contra um Hub e um Drive
a fingir (`cargo test --lib hub::biblioteca`). Na corrida de ensaio n.º 246 (30/12/2026), em
Windows: esses testes passaram todos e a Biblioteca abriu no programa, em claro e escuro, até ao pedido da conta. **Ninguém a usou
ainda com uma conta no Hub verdadeiro, e com ficheiros o ecrã só se viu em Linux.**

| Função | Resultado |
|---|---|
| Abrir a Biblioteca a partir do Início; entrar com a conta do Hub; entrar outra vez quando a sessão acaba | passou |
| Sem acesso ao Marketing, Drive desligado no Hub, sem pasta configurada, sem ligação, erro do Hub: cada um com a sua frase | passou, testes |
| Entrar nas pastas, voltar pelo caminho, voltar à mesma pasta depois de sair do módulo | passou |
| Pasta vazia, pasta que saiu do Drive, lista cheia (100): não se confundem | passou, testes |
| Ler outra vez do Hub; uma falha não apaga o que se via | passou |
| Procurar pelo nome, filtrar por tipo, ordenar por nome, data, tamanho ou tipo | passou, testes |
| Procurar nas subpastas, com andamento e parar; as que não se leram ditas uma a uma | passou, testes |
| Pasta com 300 ficheiros: 120 de cada vez, até 4 miniaturas ao mesmo tempo, só as que se vêem | passou |
| Miniaturas; a que falha diz o motivo e deixa tentar | passou, testes |
| Ficha do ficheiro: imagem grande, tipo, tamanho, datas, pasta | passou |
| Descarregar um, vários, uma pasta ou uma mistura: cada ficheiro vem uma vez, no lugar da pasta escolhida | passou, testes |
| Escolher a pasta na janela do Windows | não testado |
| Ficheiros que já existem: outro nome, deixar, substituir ou cancelar | passou, testes |
| Andamento, parar, descarregar os que faltam nos mesmos sítios, continuar noutro módulo | passou, testes |
| Falha a meio, disco cheio, ficheiro não partilhado, documento do Google | passou, testes |
| Abrir na Foto e no Vetor: a cópia chega ao módulo; o que ele recusa diz-se na Biblioteca | passou, com os motores verdadeiros em Linux |
| Pôr uma imagem no trabalho aberto da Foto ou do Vetor | passou, com os motores verdadeiros em Linux; se entretanto se abrir outro trabalho, não se põe nada |
| Vídeo e som: juntar ao projecto aberto ou começar um novo | passou: o ficheiro fica gravado no projecto certo; a leitura do vídeo é a do «Importar brutos», que passou em Windows na mesma corrida |
| A cópia fica em `Documentos/HN Estúdio/Biblioteca`; o original nunca se altera | testes (não há nenhum pedido de escrita ao Drive) |
| Ver no Drive e abrir no Hub | endereço conferido; abrir o navegador não testado |
| Só com o teclado; regras WCAG 2.1 AA com o axe | passou, com a excepção do botão comum dita nas Marcas |
| Leitor de ecrã verdadeiro (Narrador, NVDA) | não testado |
| Claro e escuro; cinco línguas a 1100 × 700 sem nada cortado | passou; as traduções não foram revistas por quem fala as línguas |

**Limites que vêm do Hub**, e que o ecrã diz a quem o usa:
- Cada lista traz no máximo 100 ficheiros e 100 pastas, e não diz se há mais.
- O que foi posto directamente no Drive, sem passar pelo Hub, não aparece.
- Um ficheiro sem partilha por ligação não se descarrega nem se abre.

## Módulo Modelos (30/12/2026)

Uma linha por função. **Resultado:** `navegador` = usada no ecrã, no Chromium, com os motores verdadeiros da Foto e do Vetor e um Hub
inventado, e o ficheiro conferido depois (`node e2e/modelos-navegador.mjs`); `programa` = na app verdadeira, sem Hub
(`node e2e/modelos.mjs`); `testes` = a parte do computador contra um Hub e um Drive a fingir (`cargo test --lib modelos`) ou a conta à
parte (`npm test`).

| Função | Resultado |
|---|---|
| Lista com miniatura; procurar; filtrar por marca, destino e ferramenta; limpar | navegador |
| Três modelos neutros que vêm com o programa, nas quatro medidas, e exportados | navegador, programa (um deles) |
| Guardar um trabalho da Foto ou do Vetor como modelo, a dizer o que se muda e o que fica preso | navegador, programa |
| O que está trancado, o logótipo e as formas propõem-se como presos | navegador, testes |
| Começar um trabalho sem tocar no modelo (o ficheiro do modelo fica igual, byte a byte) | navegador |
| Começar com uma peça de «O meu trabalho», já na medida do destino; só esse trabalho leva a peça | navegador |
| Story, post, quadrado e deitada a partir da mesma peça; juntar outra medida depois | navegador, programa |
| Escrever, mudar a cor e trocar a imagem em todas as medidas; sair logo a seguir não perde nada | navegador, programa |
| O que está escondido numa medida também muda, e continua escondido | navegador |
| No Vetor: o texto guarda as cores e os pesos do que não se mudou; a imagem trocada guarda opacidade, mistura, efeitos e máscara | navegador, testes (do motor) |
| Letra que não está no computador: aviso em cada medida | navegador (Vetor); na Foto, o aviso do motor não foi ensaiado aqui |
| Acertar só uma medida na Foto e voltar | navegador |
| Logótipo nunca esticado; grupos, recortes, máscaras presas e soltas, trancas, camadas ligadas e escondidas | navegador |
| Texto que não cabe: aviso em cada medida, e não se exporta sem dizer que se aceita | navegador, programa |
| O mesmo aviso dentro da Foto (exportar e entregar) e do Vetor (exportar): não deixa seguir sem se dizer que sim | navegador (Foto), programa (exportar nos dois) |
| Aviso de imagem cortada e de coisas umas por cima das outras | navegador, testes |
| Exportar todas, com os píxeis certos; no Vetor também a partir de um desenho em milímetros | navegador, programa |
| Versão nova (guarda a anterior), duplicar, mudar o nome, apagar com confirmação | navegador, programa, testes |
| Partilhar com a equipa: diz antes que quem tiver o link abre o ficheiro; versão nova; retirar | navegador, testes |
| Partilha que falha a meio: repetir não sobe nem regista duas vezes | testes |
| Versão da equipa mudada por outra pessoa entretanto: não se escreve por cima | testes |
| Nome ou frase mudados pela equipa entretanto: a versão nova não os repõe, a não ser que se mudem aqui | navegador (a frase), testes (o nome) |
| Escrever a meio de exportar ou de sair: as imagens saem todas com o mesmo texto, e o que se escreveu grava-se | navegador |
| Sem sessão, sem permissão, disco ou Hub que não respondem: cada um com a sua frase | navegador, testes |
| O programa fecha a meio de começar um trabalho: o modelo fica igual, byte a byte | navegador (motor da Foto), testes (Foto) |
| Se uma medida não se grava, nenhuma muda: os ficheiros ficam iguais, byte a byte. O que não se consegue gravar diz «Por gravar» e não deixa exportar; «Largar a mudança» devolve o campo ao que está nos ficheiros | navegador |
| A medida que se junta depois fica igual à que nasce com as outras, e avisa do mesmo | navegador |
| O computador desliga-se a meio de trocar as medidas: voltam todas ao que eram | testes |
| O computador desliga-se a meio de guardar a versão nova de um modelo: volta a anterior, documento e ficha | testes |
| O que falhou com o ecrã já fechado diz-se ao voltar | navegador |
| A fotografia trocada guarda os filtros que tinha (desfoque, por exemplo) | navegador |
| Abrir uma medida na Foto ou no Vetor enquanto os ficheiros se trocam: espera e abre já a nova | navegador (Foto) |
| Uma arte muito comprida passa para as medidas sem trocar a ordem das partes | testes |
| Forma do Vetor com vários preenchimentos: mostra-se e muda-se a cor de cima | testes |
| Fundo trocado: enche a folha, sem ampliar pelo que o antigo tinha para fora dela | navegador (Foto e Vetor) |
| Programa aberto duas vezes: o segundo espera que a troca do primeiro acabe | testes |
| Versão nova depois de se perder a resposta do Hub: fica na mesma linha, sem repetir o modelo | testes (Hub inventado) |
| A imagem trocada continua trancada e com a máscara solta, se a antiga estava | navegador |
| Sem internet ou sem sessão: vêem-se os modelos da equipa que já estão no computador, e diz-se que podem não ser os mais recentes | navegador e testes (Hub inventado) |
| Texto pousado num selo que sai um pouco do cartão: fica no selo em todas as medidas | testes |
| Versão nova no Vetor: um texto sem nome próprio guarda «muda» ou «preso», mesmo com outras letras | testes |
| Uma fotografia escondida cabe na folha nova, como se estivesse à vista | navegador (Foto e Vetor) |
| Retirar um da equipa com a resposta do Hub perdida: fica retirado, sem erro | testes (Hub inventado) |
| Uma medida que não abre deixa-se abrir no editor, para a corrigir | navegador |
| Fotografia cortada por um contorno: conta pelo que se vê | navegador e motor da Foto |
| Vetor: as medidas exportadas têm a folha branca, como no ecrã | navegador |
| Repetir uma partilha que outra pessoa já mudou ou retirou: diz-se, e não se repete o modelo | testes (Hub inventado) |
| Resposta do Hub perdida: fica o nome que outra pessoa deu, e a versão a seguir partilha-se | testes (Hub inventado) |
| Medida aberta na Foto que não se conseguiu gravar: a peça abre na mesma e volta-se a ela | navegador |
| Texto ao longo de uma linha que passa do fim dela: avisa-se antes de exportar | motor da Foto |
| Mudar a peça depois de exportar tira o «Exportado» do ecrã | navegador |
| Uma imagem inclinada ou deformada não se troca em todas: não muda nenhuma medida e diz-se | navegador e testes |
| Escrever e carregar logo em exportar ou juntar medida: vai com o que se escreveu | navegador |
| Uma medida que falha ao começar: ficam as outras, e a que falta junta-se depois | navegador |
| Teclado, cinco línguas, claro e escuro, 1024 × 700 | navegador |

**Não testado:** partilhar com o Hub e o Drive verdadeiros (a primeira partilha é do Diogo, com um modelo de teste); leitor de ecrã; as
traduções lidas por quem fala cada língua.

**Limites:** fechar o programa enquanto o ecrã diz «Por gravar» ou que está a gravar perde o que se acabou de escrever. Se o computador se desligar no instante em que as medidas se trocam, ao abrir o
programa voltam todas ao que eram antes; se entretanto se mexeu numa delas, não se toca em nada e os originais ficam na pasta
`.a-mudar-…`, ao lado dos trabalhos. Uma faixa de cor de lado a lado
mantém a largura na medida deitada, não se estica até às pontas. Uma imagem com máscara aberta (que não
esconde o que está à volta) troca-se por outra que cabe na moldura em vez de a encher: podem ficar margens. Um desenho do Vetor com mais do que uma prancheta não serve de modelo, e o ecrã diz porquê.
