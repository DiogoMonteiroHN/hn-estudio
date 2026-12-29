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
