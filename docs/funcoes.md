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

**Prova:** `motor` = testes do motor; `testes` = `testes/foto.test.ts`; `e2e` = `e2e/foto.mjs`, no Windows; `ensaio` = percorrido no
Chromium com o motor verdadeiro e um Hub inventado. Nada disto foi ainda usado numa peça a sério.

| O que se faz | Onde | Prova |
|---|---|---|
| Abrir uma peça de «O meu trabalho» já na medida do destino; continuar o trabalho dela, se já houver neste computador | «Abrir» na peça; Foto, lista das peças | ensaio, testes |
| Começar numa medida; abrir JPG, PNG, WebP e PSD; largar ou colar uma imagem | Foto | e2e, motor, ensaio |
| Dizer o que um PSD tem e aqui muda (letras em falta, cores convertidas, …) | aviso ao abrir | motor, ensaio |
| Camadas: ordem, ver, opacidade, 15 modos de mistura, grupos, máscara, duplicar, apagar | coluna da direita | motor, ensaio |
| Mover, esticar, rodar, recortar, seleccionar (rectângulo, elipse, laço, varinha), pincel, borracha, texto, formas, corrigir, clonar, conta-gotas | barra da esquerda, com atalhos | motor, ensaio |
| Luz, curvas, matiz e saturação, vibração e temperatura, preto e branco, desfoque, nitidez: em camadas, sem estragar a imagem | «Acrescentar» | motor, ensaio |
| Cores e logótipos da marca da peça; Montserrat; zona segura do story | painel e topo | ensaio |
| Desfazer e refazer; guardar sozinho; recuperar depois de o motor parar | topo | motor, testes, ensaio |
| Exportar JPG, PNG, WebP e PSD; por cima do original ou de outro ficheiro só depois de perguntar | «Exportar» | e2e, motor |
| Entregar na peça: exporta na medida, sobe para a pasta da peça e passa a «Para aprovar»; se falhar a meio, repete só o que faltou | «Entregar para aprovação» | testes, ensaio |

**Cores:** o que não vem em sRGB (CMYK, cinzentos, Display P3) passa a sRGB ao abrir, com aviso, para as cores da marca saírem
iguais em todas as peças. **Forma:** story, post e TikTok entregam-se na medida deles; site, email, impressos e YouTube na medida
da imagem, porque o Hub não diz qual é.

**Fora desta versão:** caneta, tirar o fundo, modelos, pedir por palavras, vários formatos da peça ao mesmo tempo, vista
Simples e Profissional, miniatura em cada camada. Um PSD posto dentro de uma peça entra como uma imagem só; as camadas dele
vêem-se em «Abrir um ficheiro», que não fica ligado a uma peça.

**Limites medidos (29/12/2026, em Linux, só o motor):** arrastar uma camada com o desenho da tela inteira dá cerca de 30 imagens por
segundo num story, e cerca de 3 numa fotografia de 4000 × 3000 ou 6000 × 4000. Num computador com Windows não foi medido.

**Onde está:** o ecrã em `src/ecras/foto/`, a ponte em `src-tauri/src/foto/`, o motor em `motor-foto/` (compila-se à parte:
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
