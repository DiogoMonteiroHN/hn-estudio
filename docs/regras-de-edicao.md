# Regras de edição do primeiro corte (F1)

Como o editor corta por omissão. Todos os números estão em `Afinacao` (`src-tauri/src/corte/sugerir.rs`) e no estilo
das legendas, e podem afinar-se.

| Regra | Comportamento | Onde |
|---|---|---|
| Pausas | Sai toda a pausa acima de **0,25 s**; fica um respiro de **~0,2 s** entre frases (0,1 s de cada lado). Cortes de menos de 80 ms (2 imagens) não se fazem. | `pausa_minima_ms` 250, `margem_ms` 100, `corte_minimo_ms` 80 |
| Sem fala | Um bruto sem palavras (ou sem faixa de som) entra inteiro: não se propõem pausas. Com o Scribe, um «silêncio» que tenha uma palavra lá dentro não se corta. | `pausas_do_som` |
| Planos curtos | Um pedaço que fique com menos de **1 s** cola-se ao vizinho (o corte entre os dois desfaz-se). Só se desfazem cortes de pausa, nunca de take. | `plano_minimo_ms` 1000 |
| Takes | Fica a **última tentativa completa** de cada frase; saem as de antes e as incompletas de depois. Com o Claude e sem ele. | `takes_repetidos`, pedido ao Claude |
| Montagem da IA | Escolhe os planos, a ordem e o que se encurta, dentro da duração do destino. Só corta entre frases; nunca encurta um plano com fala. Um silêncio de 2 s ou mais em que se vê trabalho pode ficar. Só usa o que a IA deu como bom; o fraco entra se não houver 30 s de bom. Depois vê de perto os planos sem fala que escolheu e encurta, troca ou tira os que não servem. Sem IA, tira pausas, repetições, preto e planos sem fala quase todos desfocados. Cada escolha explica-se e desfaz-se. | `ia/montar.rs`, `ia/conferir.rs` |
| Vídeo de produto | 12 a 16 s, um plano por cenário, abre na textura e acaba na gama. Até 8 planos, **com durações diferentes**: os do meio 1,2 a 1,5 s, um deles (o da frase, passada a metade) até 3 s, o primeiro vez e meia e a gama do fim o dobro (medido em 50 anúncios, 24/12/2026). Com poucos planos o vídeo sai mais curto, não mais lento. O cartão da marca, 2,4 s. | `ia/publicidade.rs`, `acabarOVideo.ts` |
| Ordem | **Primeiro o corte**, que o Davi aceita ou recusa; legendas e exportação só com todas as sugestões decididas. As legendas fazem-se sempre do corte actual — refazem-se sozinhas se o corte mudar. | `exportar::verificar`, cartão Legendas |
| Legendas | Blocos de **2 a 4 palavras** inteiras, a aparecer com a fala; **25 % acima do fundo** (abaixo do rosto, acima dos botões das redes — zona não medida nos guias oficiais). Verificação palavra a palavra: nada acrescentado, nenhuma palavra dita sem legenda; as correcções do Claude são mostradas (antes → depois). | `legendas.rs` |
| Fecho | A última palavra acaba inteira e ficam **~0,5 s** com a pessoa em cena. | `fecho_ms` 500 |
| Cor | S-Log3 → Rec.709 **só técnico** (fórmulas da Sony + ombro nas altas luzes). Nenhum filtro de estilo por omissão: a cor da unha tem de ser a real. HLG, S-Log2, PQ e curvas desconhecidas são recusadas, porque ainda não há conversão. O ecrã Cor deixa ajustar cada plano à mão (exposição, contraste, temperatura, tinta, saturação); por omissão nada muda. Os visuais prontos e a cor profissional (rodas, curvas, mudar só uma cor, acabamento) são também escolha dele, e o ecrã avisa quando podem mudar a cor do verniz. | `cor.rs`, `imagem/` |
| Exportação | MP4, H.264, **30 fps** (do destino), som AAC 48 kHz, −14 LUFS / −1 dBTP, com o mesmo ganho do princípio ao fim (as pausas não sobem e descem). Nunca grava por cima de um bruto nem da música; escreve em `.parte.mp4` e só no fim muda o nome. | `exportar.rs` |
| Voz e música | A voz fica sempre acima da música. As duas põem-se ao mesmo volume antes de misturar; a música fica 10 dB abaixo e desce mais ~12 dB enquanto se fala (afinável, nunca acima da voz). Peça sem fala: a música é o som principal e o som da câmara não sobe. | `musica.rs` |
| Som próprio | Só nos vídeos com a luz de publicidade, que não têm transições: a luz a acender, a gama a entrar e o logótipo. Nunca um som em cada corte, nunca por cima de fala, e sempre pelo volume da música. A música acaba numa batida, no logótipo, e depois fica o silêncio. | `ritmo/momentos.rs` |
| Onde a música começa | Num vídeo de publicidade, para ela entrar com força quando aparece a gama; se não der, no logótipo. Os planos não mudam e os cortes ficam nas batidas. Se um corte mudar o sítio da gama, a música volta a acertar-se. O que o Davi escolheu fica. | `ritmo/entrada.rs` |
| Limpar e realçar | Desligado até o Davi o pedir. O ruído mede-se em cada bruto; a voz mantém o volume que tinha e não se atrasa em relação à imagem. O visor e a exportação usam o mesmo som tratado. Os originais não se tocam. | `som.rs` |

⚠️ Afinado sem brutos reais do Davi: as margens (sobretudo os 0,1 s de cada lado de um corte) confirmam-se com o
primeiro bruto verdadeiro.
