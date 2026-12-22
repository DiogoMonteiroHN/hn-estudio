# Camadas, luz e foco — ensaio de 22/12/2026

Pergunta do Diogo: luzes novas por camada, máscaras entre camadas, e foco e desfoque de camadas. Dá?
**Resposta curta: Pessoa e Fundo, sim. Foco por distância, sim. Em planos de unhas, «mãos e o que está em cima da mesa» contra
«mesa», sim nos dois planos ensaiados. A unha separada da mão continua a não dar: para ela fica a luz oval.**

Isto é o ensaio, feito fora do editor. O que se construiu depois está em `docs/camadas.md`.

## O que se usou
Sete cenas de licença livre, 56 a 75 fotogramas seguidos cada, a 960 px no lado maior: cabelo solto, pessoa sentada, mãos a mexer,
aula com quadro e público, selfie vertical fraca (202×360) e dois planos de unhas. Processador de 4 núcleos a 2,1 GHz, sem placa, ONNX Runtime 1.32.
Não há recorte certo feito à mão: comparou-se com o BiRefNet-matting (MIT, 941 MB, 30 a 48 s por fotograma), conferido a olho em 3 fotogramas de
cada uma de quatro cenas. O **tremer** é o que muda de um fotograma para o seguinte depois de descontado o movimento, numa faixa à volta do bordo.

## 1. Pessoa e fundo
| Modelo | Licença (código e pesos) | Descarga | Tempo por fotograma | Memória | Resultado |
|---|---|---|---|---|---|
| PP-HumanSeg (OpenCV Zoo) | Apache-2.0 | 6 MB | 9 a 12 ms | 0,25 GB | Forma certa e estável; tapa os fios de cabelo |
| MediaPipe Selfie | Apache-2.0 (ficha) | 0,25 MB | 9 ms | 0,3 GB | Igual, um pouco pior no cabelo |
| MediaPipe Multiclass | Apache-2.0 (ficha) | 16 MB | 107 a 144 ms | 0,4 GB | Boa forma; furou uma manga |
| MODNet | Apache-2.0 | 26 MB | 330 a 375 ms | 0,6 GB | O melhor no cabelo; sozinho dá saltos |
| BiRefNet lite 512 | MIT | 192 MB | 2,0 a 2,2 s | 3,4 GB | Só se mediu o tempo: demasiado lento |
| **PP-HumanSeg + MODNet** | Apache-2.0 | 32 MB | cerca de 0,4 s | 0,6 GB (o MODNet) | **O escolhido** |

O escolhido: o pequeno diz onde está a pessoa e o MODNet só desenha numa faixa à volta do bordo. Os dois alisam-se pelo movimento.

| Cena | Coincide com a referência | Tremer: MODNet sozinho | Tremer: os dois juntos |
|---|---|---|---|
| Cabelo solto | 97,9 % | 5,1 % | 2,2 % |
| Pessoa sentada | 99,0 % | 0,6 % | 0,4 % |
| Mãos a mexer | 98,2 % | 5,9 % | 4,5 % |
| Aula | ver abaixo | 4,4 % | 3,1 % |

- **Aula:** o recorte apanha o professor **e o público** (37 % de coincidência, porque a referência só viu o professor). A profundidade separa-os.
- **Vertical:** três cenas recortadas a 9:16 (20 fotogramas) ficaram com 95 a 98 % de acordo entre os dois modelos.
- **Falhou:** na selfie fraca, o MODNet abriu buracos na cara e no cabelo; o PP-HumanSeg sozinho aguentou melhor. Em unhas falham todos.
- **Fora por licença:** RobustVideoMatting (GPL-3.0), MatAnyone 2 (não comercial), VideoMaMa (licença da Stability). Matting Anything 2: não encontrei licença dos pesos na ficha.
- ⚠️ A licença dos pesos permite uso comercial, mas não verifiquei as condições de cada conjunto de imagens com que foram treinados.

## 2. Profundidade
| Modelo | Licença | Descarga | Tempo por fotograma (504×280) | Memória |
|---|---|---|---|---|
| **Video Depth Anything Small** | Apache-2.0 (só o Small) | 117 MB | 0,28 s; **0,07 s** a calcular 1 em cada 3 | 1,4 a 2,5 GB |
| Depth Anything V2 Small | Apache-2.0 | 99 MB | 0,28 s | 0,5 a 0,8 GB |

Mudança entre fotogramas, em % da distância total do plano (valor mediano), fora dos bordos:

| | Cabelo | Sentada | Aula | Mãos | Unhas 1 | Unhas 2 |
|---|---|---|---|---|---|---|
| **Video Depth Anything** | 0,04 | 0,04 | 0,04 | 0,10 | 0,44 | 0,20 |
| Depth Anything V2 | 0,48 | 0,39 | 0,23 | 0,56 | 1,54 | 1,91 |

- Lê 32 fotogramas de cada vez, com 8 repetidos para colar as janelas: num plano de 13 s não se notou salto nas colagens (0,17 % contra 0,17 %).
- Calcular 1 em cada 3 e levar os outros pelo movimento mudou a distância em 0,35 % (cabelo) e 2,0 % (unhas), em média.
- **Fora por licença:** Depth Pro 2 (só investigação), Video Depth Anything Base e Large (não comercial), DepthStream (pesos não comerciais).
- **Não ensaiado:** Depth Anything 3 Small (Apache-2.0) e FlashDepth.

## 3. Mãos contra a mesa, em planos de unhas
A mesa é uma superfície plana, e na profundidade um plano é uma conta simples. Descontada a mesa, fica o que está em cima dela, sem ninguém clicar.

| Imagem que troca de camada por fotograma | Unhas 1 | Unhas 2 |
|---|---|---|
| **Profundidade menos a mesa** | 0,53 % | 0,31 % |
| PP-HumanSeg | 2,45 % | 1,36 % |
| MODNet | 9,55 % | 4,81 % |

- **O que a camada traz:** mãos, pincel, frasco e rolo de papel, juntos. Serve para baixar e desfocar a mesa. Não serve para iluminar só a mão.
- **O que falhou:** durante uma fusão entre planos, já existente no original, apareceram manchas; e há uma auréola clara entre a mão e o frasco.
- **Por ensaiar:** mão pousada em cheio na mesa, mesa com relevo, plano muito apertado sem mesa à vista.

## 4. Tempo total
| | Por segundo de vídeo a 25 fps | Num vídeo de 30 s |
|---|---|---|
| Rápido: PP-HumanSeg afinado pela imagem + profundidade 1 em 3 | cerca de 3,5 s | perto de 2 min |
| Completo: com o MODNet no bordo | cerca de 12 s | perto de 6 min |

- São somas dos tempos medidos de cada parte. Faz-se **uma vez por plano** e guarda-se: mudar luzes, texto e foco não volta a correr modelos.
- **O que se guarda:** um vídeo cinzento com a máscara e a distância, a 720 px: 0,07 a 0,14 MB por segundo, com erro médio de 0,1 a 0,2 em 255.
  A gama tem de ser completa: na gama limitada do vídeo normal o erro médio foi de 16.
- **Com placa gráfica: não medido.** Os autores dão 7,5 ms por fotograma ao Video Depth Anything numa A100, a 518×518. Pela área e pela força
  das placas, a minha conta para uma placa de portátil é de 15 a 35 ms por fotograma, umas 10 vezes mais rápido. É uma conta, não uma medida.
- A Microsoft mantém o DirectML, mas já não o desenvolve e recomenda o Windows ML em projectos novos. Começar pelo processador e juntar a placa depois.

## 5. O vídeo de ensaio
32 s a 1280×720, com o original num canto. Fica fora do git. Mostra luz principal suave, contraluz, cor no fundo, texto e luz a passar por trás,
foco do fundo para a pessoa; a aula com três luzes (professor, quadro, público); as unhas com a mesa mais baixa e desfocada;
e um caso de falha: o recorte de pessoa (MODNet) num plano de unhas, com buracos na mão.
- Vi fotogramas seguidos nos bordos e uma linha da imagem ao longo do tempo: os fios de cabelo e o texto por trás aguentam sem saltos.
- **Tom da pessoa:** a cor no fundo não o mexeu. No conjunto, o matiz mudou 1,4° (mediana) e até 7,8° em 95 % dos pontos.
  Nas unhas: 1,5° nas cores vivas (verniz) e 2,4° no resto das mãos (medianas); 5,8° e 7,8° em 95 % dos pontos. Falta ver se se nota a olho.
- **Defeitos à vista:** auréola clara entre mão e frasco, bordo claro nas cabeças do público, e o PP-HumanSeg perde
  força nos últimos 2 % da imagem, em baixo (quando a pessoa sai por ali, tem de se prolongar o recorte).

Fontes, com luz, cor, desfoque e texto alterados por nós:
«Linnéa Claeson presenterar sig», Jan Ainali, e «Einführung in den Flipped Classroom», Christian Spannagel (Wikimedia Commons, CC BY 3.0);
«MOSZI 2010, acrylic nail demo from Hungary #2», Janos Feher (archive.org, CC BY 3.0).
No caso de falha: «Durable Polishing With Gelish gel», Janos Feher (archive.org, CC BY-SA 2.5 HU).
Só nas medições: um vídeo de Matisaar (CC BY-SA 3.0), um de Sofia Kalixto Chumacero e um de Sha'Boris (CC BY-SA 4.0), do Wikimedia Commons.

# Desenho aprovado pelo Diogo a 22/12/2026, por passos
O que já está feito e o que mudou em relação a isto está em `docs/camadas.md`.

## Que camadas prometer
| Tipo de vídeo | Camadas | Foco por distância |
|---|---|---|
| Formadora, entrevista, evento com uma pessoa | Fundo · Pessoa · Destaque (cara ou mãos) | sim |
| Aula com público | Fundo · Pessoa · À frente (público) · Destaque | sim |
| Unhas com a mesa à vista | Mesa · Mãos e objectos · Destaque (a unha) | sim |
| Unhas muito apertado, sem mesa | só Destaque | não se promete |
| Produto parado | Mesa · Objectos · Destaque (o produto), **depois de ensaiado** | depois de ensaiado |

**Destaque** é a luz oval de hoje, presa ao que o editor já segue. Não é um recorte, e o ecrã di-lo.

## Quando a separação falha
Mede-se sozinho, no fim da análise de cada plano:
- **Acordo entre os dois modelos.** Deu 94 a 98 % nas cenas boas e 56 a 70 % nas outras (a aula incluída, por causa do público). Proposta:
  abaixo de 85 %, não se usa o MODNet.
- **Imagem que troca de camada por fotograma.** Até 0,3 % nas cenas boas; 0,7 a 2,5 % nas más (PP-HumanSeg).

Três degraus: (1) bom, tudo ligado; (2) duvidoso, bordo mais largo e suave, luzes mais fracas, sem texto por trás, com aviso;
(3) mau, volta à luz oval e diz porquê numa frase. Se falhar só um bocado do plano, as camadas apagam-se nesse bocado, como a luz oval já faz.
Os limites saem de sete cenas: têm de ser afinados com brutos do Davi.

## Controlos
- **Simples:** a IA propõe um ambiente (por exemplo «Suave», «Estúdio», «Cor da marca») e diz porquê. Ligar, força, «Desfocar o fundo». Mais nada.
- **Profissional:**
  - lista de camadas, com olho, máscara à vista e bordo (alargar, suavizar);
  - várias luzes por camada: tipo (principal, contraluz, cor, recorte), cor, força, tamanho, queda, posição e distância;
  - máscara entre camadas: «por trás de…» ou «só dentro de…», inverter e suavizar, também para títulos e efeitos;
  - foco: carregar na imagem para escolher o ponto, abertura, e keyframes com as curvas dos efeitos.
- **Travas:** a força multiplica os três canais pelo mesmo número. Luz com cor na Pessoa, nas Mãos ou no Destaque mede e avisa, como hoje. Cor no
  Fundo é livre, mas mede-se se passou para a pele, o verniz ou o produto. O desfoque nunca toca no produto ou na unha sem aviso.

## Onde encaixa no motor
1. **Analisar** (Rust, ONNX Runtime): corre por plano, em fundo, e guarda ao lado das cópias leves o vídeo cinzento já afinado. Refaz-se se mudar o
   bruto ou o corte crescer. Os modelos descarregam-se na primeira vez, como os do Whisper: perto de 150 MB.
2. **Desenhar:** passo novo no sítio da luz de hoje, depois dos cantos e antes dos efeitos: separar as cores do bordo → luzes de cada camada →
   desfoque → o que passa por trás → juntar. O Rust calcula luzes e foco por fotograma; o visor (WebGL2) e a exportação só aplicam.
3. **Visor igual à exportação:** os dois leem o mesmo ficheiro de máscaras, já afinado, e fazem as mesmas contas. Teste novo para o limite
   de 3 de média e 12 no pior bloco. Os dois riscos são a gama de cor do ficheiro de máscaras e o visor atrasar-se um fotograma em relação a ele.
4. **Projecto:** `camadas_da_imagem` e `foco` por clip, com `serde(default)`; `luz[]` ganha `camada` e deixa de ter uma só por zona. Entra na `assinatura` da entrega.

## Por que ordem
1. Análise, ficheiro guardado e sinal de falha, com **desfocar o fundo** e luz separada em Pessoa e Fundo.
2. Texto e luz por trás; mesa e mãos nas unhas.
3. Várias luzes por camada e foco com keyframes.

**Antes de começar:** correr o ensaio em 3 a 5 brutos do Davi (S-Log3 já convertido) e medir no computador dele.
