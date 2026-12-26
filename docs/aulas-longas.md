# Aulas longas (30 a 90 minutos)

Decisão do Diogo (22/12/2026): o editor também monta aulas completas. Aqui ficam as medições, o que mudou e o que falta.

## Medições (22/12/2026)
Bruto gerado de 90 minutos: 1080p a 25 imagens, 5,8 GB, com 675 pausas e 10 800 palavras. Linux, 4 núcleos, sem placa gráfica,
ffmpeg 9.1 (o do instalador), às vezes com outros trabalhos ao mesmo tempo. **Nada disto foi medido com um bruto Sony nem no
computador do Diogo.** Para repetir: `src-tauri/src/corte/ensaio_longo.rs`.

| Etapa | Medido |
| --- | --- |
| Tirar o som para transcrever | 9 s, 190 MB |
| Achar as pausas | 16 s |
| Sugerir, montar e legendar 675 cortes | menos de 0,1 s; o projecto fica com 1 MB |
| Cópia leve para o visor | 764 s (12,7 min), 1,1 GB |
| Exportar 72 min com 675 cortes, em 1080p | 55 min no total, 4,4 GB, até 1,6 GB de memória. Cancelada aos 5 min, retomou daí |

**O som acompanha a imagem até ao fim:** nessa exportação, comparada com o bruto em oito cortes do primeiro ao último (o 675.º), o desvio
é sempre o mesmo, cerca de uma imagem: não cresce com o tempo. As duas pistas têm a mesma duração, 4320 s.

Exportar 60 s de vídeo, com os cortes espalhados por 10 minutos de bruto:

| Cortes | Num ffmpeg só | Em blocos |
| --- | --- | --- |
| 5 | 42 s | (nessa altura não ia em blocos) |
| 50 | 78 s | 55 s |
| 150 | mais de 180 s (parado aí) | 66 s |

O ecrã com 675 cortes (tempo em que fica preso, no navegador, com o lado Rust simulado):

| | Antes | Agora |
| --- | --- | --- |
| Abrir | 666 ms | 210 ms |
| Clicar num pedaço | 118 ms | 0 |
| Dividir | 401 ms | 65 ms |
| Separador Texto | 165 ms, 12 400 elementos | 0, 1 500 elementos |

## O que partia
- **Exportar com mais de uns 66 cortes, no Windows.** As instruções passavam das 32 767 letras da linha de comando. Também acontecia
  num vídeo curto com muitos cortes. Calculado, não visto a falhar.
- **O tempo crescia com o número de cortes**, porque cada um relia o bruto desde o princípio.
- **A linha do tempo não se lia** com centenas de cortes.

## Como ficou
- **Exportar em blocos** (`corte/blocos.rs`): todos os vídeos, em blocos de 5 segundos (de 2 minutos, se passar de 5) que saltam para o
  sítio certo do bruto. A imagem vai primeiro e o som no fim, de uma vez, por isso não há juntas. O teste `em_blocos_sai_o_mesmo_video`
  compara com um ffmpeg só, imagem a imagem.
- **Exportar só o que mudou** (`corte/receita.rs`): cada bloco e o som guardam-se com um nome feito do que se entregou a quem os fez (o
  comando do ffmpeg, os efeitos, as legendas, o ficheiro lido). O mesmo nome é o mesmo resultado, e aproveita-se. Prova-o o teste
  `nunca_sai_um_plano_velho`: 22 mudanças, e o vídeo é igual ao bit ao feito do zero. O que o ffmpeg leu com queixas usa-se, mas não se guarda.
  Guarda-se 7 dias; numa aula, só até o vídeo estar feito, que são vários GB.
  Refaz tudo: o primeiro efeito ou transição do vídeo, uma versão nova do editor, outra medida. Tirar um plano do princípio refaz daí para a frente.
- **Espaço em disco** (`corte/espaco.rs`): diz-se no Entregar, e uma exportação que não cabe não começa.
- **Navegar** (`src/ecras/aula/`), só a partir de 10 minutos de vídeo: vista geral, capítulos (os da IA, em `ia.capitulos`, ou marcados à
  mão), procurar no que se diz e cortar pelo texto. A linha do tempo abre com 90 s à vista e só desenha o que se vê.
- **O visor não espera pela cópia inteira** (`corte/copias.rs`, `corte/visorTempo.ts`): num bruto com mais de 4 minutos, o ffmpeg vai deixando
  bocados de 30 s ao lado da cópia, numa só passagem, e o visor toca os que já há. A percentagem e até onde se vê ficam à vista.
- **Destino «Aula»**: 16:9, sem limite de duração. A entrega para a Academy **não está ligada**: falta decidir.

## O que falta
- Saltar para um sítio ainda por copiar espera que a cópia lá chegue: ela faz-se do princípio para o fim.
- Medir com brutos Sony 4K, com placa gráfica e no computador do Diogo.

## Várias câmaras da mesma aula
Uma faixa só: a linha do tempo está presa ao som de uma câmara (ou de um gravador à parte) e cada plano diz que câmara se vê. Trocar de
câmara nunca muda o som nem o tempo. Os campos estão em `docs/projecto.md`, «gravacoes».

- **Acertar** (`camaras/som.rs`): compara-se o som dos vídeos com mais de um minuto, neste computador e sem gastar nada. Serve com microfones
  diferentes, câmaras que começam em alturas diferentes, que param e recomeçam, e relógios que se desviam. Sem som, ou com dúvida, não
  adivinha: usa a hora do ficheiro, avisa, e acerta-se à mão no separador Plano.
- **Propor e confirmar** (`camaras/propor.rs`, `ecras/camaras/MesmaAula.tsx`): pergunta «São da mesma aula?» antes de analisar. Até haver
  resposta não se analisa, para não pagar a mesma aula mais do que uma vez. Depois só se ouve, lê e corta o microfone.
- **Relógio:** corrige-se na velocidade da imagem de cada plano, nunca no som.
- **Cor:** ajusta-se um plano e passa-se a cor a toda a câmara, no separador Cor. Igualar sozinho as câmaras não existe.
- **Vários ficheiros seguidos** (não ao mesmo tempo) importam-se todos, cada um é transcrito, e a linha do tempo põe-nos pela ordem da claquete
  ou, sem ela, pela de importação. Dá para trocar a ordem à mão.

**Medido com câmaras simuladas** (`camaras/ensaio.rs` e `som_testes.rs`), nunca com uma aula a sério:

| Ensaio | Resultado |
| --- | --- |
| Acertar 90 min, relógio desviado 60 partes por milhão | erro abaixo de 1 ms, em 2,5 s |
| Vídeo exportado, câmaras a 25 e 30 imagens, relógio desviado 1000 partes por milhão | pior desvio 33 ms (uma imagem são 33 ms) |
| O som com e sem trocas de câmara | igual, byte a byte |

## A IA numa aula (22/12/2026)
**Tudo estimado; nenhuma aula correu com a IA a sério.** Fala inventada a 140 palavras por minuto, com as contas acertadas pelos
primeiros pedidos reais (um vídeo de 74 s).

| Uma aula de 60 min | Antes | Agora |
| --- | --- | --- |
| Ouvir | 0,22 $ | 0,22 $ |
| Ler o que se diz | 1,08 $ | 0,22 $ |
| Ver | 0,80 $ | até 0,55 $ |
| Montar | 0,73 $, num pedido onde a resposta não cabia | 0,50 $, em 6 partes |
| **Total** | **2,83 $** | **até 1,49 $** |

- **Ver** (`ia/planos.rs`): num bruto a partir de 10 minutos, um plano em que se vê o mesmo que num anterior não vai à IA e fica com a
  descrição desse. Compara-se canto a canto, para uma frase nova no quadro contar. Se quem ensina mudar muito de sítio, poupa-se menos.
- **Ler** (`corte/compacto.rs`): texto corrido, com o número de oito em oito palavras. A IA diz também a palavra, e é por ela que se
  acerta o sítio; uma repetição só se tira se o que sai se ouvir mesmo ao lado. Os termos técnicos mal ouvidos corrigem-se em todo o
  lado de uma vez. As legendas partem-se por regras.
- **Montar** (`ia/aula.rs`): partes de até 160 pedaços, cortadas na maior pausa, com o contexto dos dois lados e um resumo do que vem
  antes. A ordem nunca muda, e uma fala encostada à fronteira nunca sai.
- Cada parte guarda-se logo que chega: se cair a meio, continua daí sem pagar outra vez.
- **Legendas por regras contra as da IA:** falta comparar num texto que a IA já tenha lido (`compara_legendas`, em `corte/legendas.rs`).
