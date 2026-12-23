# A placa gráfica e o trabalho pesado (F3, 22/12/2026)

O Diogo viu o `ffmpeg.exe` a 100 % do processador enquanto a IA fazia os cortes, com uma placa dedicada parada.

## Onde se ia o tempo (medido em Linux, 4 núcleos, sem placa, vídeos 4K artificiais de 6 s)
| | HEVC 4:2:0 10 bits | H.264 4:2:2 10 bits |
|---|---|---|
| Ler o vídeo: parte do processador gasto na cópia leve com S-Log3 | 86 % | 70 % |
| Ler o vídeo: parte do processador gasto ao exportar em Rec.709 | 86 % | 74 % |
| Ler o vídeo: parte do processador gasto ao exportar com S-Log3 | 55 % | 32 % |

Sem contar a gravação, que com placa não gasta processador. A procura de planos e os fotogramas lêem da cópia leve (720p), que pesa pouco. O som não chega a ler a imagem.
Para transcrever, o som sai da cópia leve se já estiver feita (23/12/2026): numa NAS, tirá-lo do original era ler o vídeo inteiro outra vez pela rede.

## O que se faz
- **Ler pela placa** (`corte/placa.rs`): na cópia leve, na cópia para o Drive e na exportação. `cuda` nas NVIDIA e `d3d11va` em todas.
  Os filtros ficam no processador. Uma vez por formato (codec, bits, medidas), experimenta-se um pedaço de cada modo: a placa só fica se
  poupar processador, não demorar muito mais e der **exactamente** os mesmos fotogramas (comparados bit a bit). Se falhar a meio de um
  trabalho, repete-se sem ela. Muitas placas não lêem o 4:2:2 de 10 bits da Sony: aí lê o processador.
- **Gravar pela placa dedicada primeiro**, mesmo que haja uma integrada. Um controlador da NVIDIA antigo é dito em palavras.
- **Uma tarefa pesada de cada vez** (`corte/pesado.rs`); a exportação passa à frente, as cópias para o Drive só correm sem mais nada.
  Todos os ffmpeg e o whisper correm abaixo da prioridade normal do Windows.
- **No topo do Montar** vê-se o que o computador está a fazer, ou «À espera da IA». Os fotogramas de cada grupo tiram-se enquanto a IA vê o anterior.
- **«Este computador»**, no Montar, em «Passo a passo e definições»: o ensaio que mede tudo isto e se copia em texto. `HN_PLACA=0` desliga a leitura pela placa.

## O que fica de fora, e porquê
- **Transcrição local na placa:** o whisper.cpp para Windows que usamos é o de processador. Com Vulkan ou CUDA eram precisas DLL a mais no
  instalador (e, com Vulkan, compilá-lo nós). Não se fez: a transcrição normal é pelo Hub.
- **Filtros e motor da imagem na placa:** por decidir depois das medidas no computador do Diogo.

## Reduzir antes de converter o S-Log3: medido, e não se troca
Hoje a exportação converte em 4K e reduz depois. Ao contrário, os filtros gastam metade do processador, mas a imagem muda: o que brilha
fica mais escuro ao reduzir em log. Medido com um fotograma 4K desenhado (pele com textura, vernizes com reflexo e brilhantes de 3
pontos, cabelos finos), diferença em 255, blocos de 16×16. Limite combinado: 2 em média e 8 no pior bloco.

| | média | pior bloco | processador dos filtros (40 fotogramas) |
|---|---|---|---|
| Reduzir antes: pele | 0,5 | 5,6 | |
| Reduzir antes: verniz com reflexo e brilhantes | 1,1 | **13,7** | 1,8 s em vez de 3,3 s |
| Reduzir antes: cabelos finos | **3,6** | 6,2 | |
| Reduzir primeiro só até 1,5 vezes o final (deitado) | 1,1 | **8,4** | 6,3 s: pior do que hoje |
| Cortar antes o que não se vê (bruto deitado para vídeo ao alto) | 0,8 | **11,1** | 1,4 s |

Os brilhantes perdem força: [antes e depois](medidas/slog3-ordem.png). Na última linha a cor é a mesma; a diferença vem de a imagem ficar
deslocada até um décimo de ponto (hoje o ffmpeg arredonda a largura). Só ajuda em brutos deitados. **Por decidir**, com fotogramas reais.

## Medido no computador do Diogo (23/12/2026)
RTX 2060 Max-Q com Intel UHD, 8 núcleos lógicos, bruto da Sony em H.264 4:2:2 de 10 bits, 4K, numa NAS por Wi-Fi.
- **Ler:** nenhuma das duas placas lê este formato. O processador lê 22 fotogramas/s; a cópia leve faz 12.
- **Gravar:** a NVIDIA grava 132 fotogramas/s, e já é ela que grava.
- **O processador não estava cheio no ensaio:** 4,6 de 8 núcleos só a ler, 3,4 na cópia leve. Aqui, com um ficheiro parecido num disco, enche-os
  quase todos (3,7 de 4), e reduzir com a tabela de cor só junta 7 a 12 %. O mais provável é estar à espera da rede: o Wi-Fi recebia
  109 Mbps e um vídeo destes costuma ter 100 a 200. **Por provar.**
- Por isso, «Este computador» passou a medir a que velocidade o vídeo chega, e cada cópia leve diz quem leu e a quantos Mbps.

## 🔴 Só se prova num computador com placa
Se a placa lê brutos em HEVC 4:2:0 de 10 bits, quanto se ganha, se a dedicada é a escolhida num portátil e a prioridade no Windows. O Actions não tem placa.
