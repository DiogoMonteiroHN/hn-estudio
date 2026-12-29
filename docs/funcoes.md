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
- No Windows os píxeis passam por memória partilhada com o ecrã; se o WebView2 a recusar, vão na mensagem, como antes.
- **Placa gráfica: não se usa.** O módulo do motor compõe sempre no tamanho real e devolve a imagem inteira: a 6000 × 4000 são cerca de
  380 MB por movimento. Isto sai de ler o código; não foi corrido, por não haver placa nesta máquina nem na do GitHub.

**Onde está:** o ecrã em `src/ecras/foto/`, a ponte em `src-tauri/src/foto/`, o motor em `motor-foto/` (compila-se à parte:
`cargo build --release --locked`, e aponta-se com `HN_HN_FOTO`). Os trabalhos ficam em `Documentos/HN Estúdio/Foto`. Os ensaios em
`e2e/foto-ferramentas.mjs`, `e2e/foto-menus.mjs` e `e2e/foto-paineis.mjs`.

### Ferramenta a ferramenta

**A falha do «Esferizar», já com causa:** a 29/12/2026, numa passagem completa em Linux, «Filtro › Distorcer › Esferizar» deu uma vez
o erro `Cannot read properties of null (reading 'getBoundingClientRect')`; noutra, deu-o «Substituir cor». Não era de nenhum dos dois:
vinha das réguas, que ao fechar a imagem ainda a tentavam medir. A gravar e reabrir com as réguas à vista, em Linux, repetiu-se 13 vezes
em 717; corrigido em `Reguas.tsx`, 0 vezes em 716. O erro ficava só na consola.

<!-- tabela-da-foto -->
<!-- /tabela-da-foto -->
