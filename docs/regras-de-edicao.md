# Regras de edição do primeiro corte (F1)

Como o editor corta por omissão. Todos os números estão em `Afinacao` (`src-tauri/src/corte/sugerir.rs`) e no estilo
das legendas, e podem afinar-se.

| Regra | Comportamento | Onde |
|---|---|---|
| Pausas | Sai toda a pausa acima de **0,25 s**; fica um respiro de **~0,2 s** entre frases (0,1 s de cada lado). Cortes de menos de 80 ms (2 imagens) não se fazem. | `pausa_minima_ms` 250, `margem_ms` 100, `corte_minimo_ms` 80 |
| Planos curtos | Um pedaço que fique com menos de **1 s** cola-se ao vizinho (o corte entre os dois desfaz-se). | `plano_minimo_ms` 1000 |
| Takes | Fica a **última tentativa completa** de cada frase; saem as de antes e as incompletas de depois. Com o Claude e sem ele. | `takes_repetidos`, pedido ao Claude |
| Ordem | **Primeiro o corte**, que o Davi aceita ou recusa; legendas e exportação só com todas as sugestões decididas. As legendas fazem-se sempre do corte actual — refazem-se sozinhas se o corte mudar. | `exportar::verificar`, cartão Legendas |
| Legendas | Blocos de **2 a 4 palavras** inteiras, a aparecer com a fala; **25 % acima do fundo** (abaixo do rosto, acima dos botões das redes — zona não medida nos guias oficiais). Verificação palavra a palavra: nada acrescentado, nenhuma palavra dita sem legenda; as correcções do Claude são mostradas (antes → depois). | `legendas.rs` |
| Fecho | A última palavra acaba inteira e ficam **~0,5 s** com a pessoa em cena. | `fecho_ms` 500 |
| Cor | S-Log3 → Rec.709 **só técnico** (fórmulas da Sony + ombro nas altas luzes). Nenhum filtro de estilo por omissão: a cor da unha tem de ser a real. | `cor.rs` |
| Exportação | MP4, H.264, **30 fps** (do destino), som AAC 48 kHz, −14 LUFS / −1 dBTP. | `exportar.rs` |
| Voz e música | A voz fica sempre acima da música. As duas põem-se ao mesmo volume antes de misturar; a música fica 10 dB abaixo e desce mais ~12 dB enquanto se fala (afinável, nunca acima da voz). | `musica.rs` |

⚠️ Afinado sem brutos reais do Davi: as margens (sobretudo os 0,1 s de cada lado de um corte) confirmam-se com o
primeiro bruto verdadeiro.
