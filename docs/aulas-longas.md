# Aulas longas (30 a 90 minutos): o que parte

Medido a 22/12/2026, antes de haver um modo longo. Contas com fala inventada (140 palavras por minuto, um bruto só) e com um
vídeo livre; **nenhum pedido pago**, e nada disto correu com uma aula a sério. Repete-se com
`cargo test --lib mede_uma_aula -- --ignored --nocapture`.

| | 10 min | 30 min | 60 min | 90 min |
|---|---|---|---|---|
| Ver com a IA (estimado) | 0,17 $ | 0,51 $ | 0,80 $ | 0,85 $ |
| Montar (estimado) | 0,17 $ | 0,40 $ | 0,75 $ | 1,10 $ |
| Pedaços a arrumar | 140 | 419 | 837 | 1256 |
| Legendas | 350 | 1050 | 2100 | 3150 |
| Projecto gravado | 0,1 MB | 0,3 MB | 0,6 MB | 0,9 MB |

Falta somar a leitura do texto e a transcrição. O limite do Hub é de 5 $ por dia para todos.

## O que parte, por ordem
1. **Exportar.** Os cortes vão todos na linha de comando do ffmpeg: cerca de 570 letras por corte. O Windows aceita 32 767, ou seja, à volta de
   57 cortes. Não é só das aulas: um vídeo curto com muitas pausas também lá chega. Contado, ainda não visto a falhar num Windows.
   Saída provável: passar o grafo por ficheiro.
2. **Ler o texto (legendas e repetições).** Vai um bruto inteiro num pedido, e a resposta tem no máximo 16 000 unidades. Uma hora pede 2100 inícios
   de legenda, mais as correcções e o que o modelo pensa: perto do limite. Saída: partir o texto em blocos de uns 15 minutos.
3. **Ver.** O número de planos por bruto pára perto de 45. Numa hora dá um plano por cada 80 s: perdem-se mudanças de quadro ou de diapositivo.
4. **Transcrever pelo Hub.** Vai o som inteiro num pedido, com 390 s de espera. Em ruído (o pior caso) são 2,3 MB por minuto. Não se sabe que
   tamanho o Hub aceita.
5. **Medir a imagem.** 3 minutos de vídeo demoraram 143 s na versão de testes, que é lenta. Falta medir na versão final.

## O que aguenta
Partir em pedaços (0,3 s para 90 minutos) e o tamanho do projecto. O visor e a memória com uma aula inteira **não foram medidos**.
