# Ligação ao Hub (F3)

Código: `src-tauri/src/hub/` (Rust) e `src/ecras/inicio/hub.ts` (tipos e chamadas do ecrã).

**Nada novo foi criado no Hub.** O editor usa o que o Hub já tem, com a sessão de quem entrou e as regras do
servidor (RLS e funções `security definer`). Nenhuma chave de serviço nem credencial do Drive entra no editor.

| O editor… | Usa no Hub |
|---|---|
| Entrar | Supabase Auth, e-mail e palavra-passe (o mesmo do ecrã de entrada do Hub). A chave de renovação fica no cofre do sistema (Gestor de Credenciais do Windows). |
| A fila | `marketing_as_minhas_pecas()` (as peças em nome de quem entrou, por prazo) + `marketing_creatives` (marca, destino, redes, pasta) + `linha_editorial_conteudos.roteiro` + última `marketing_creative_comments` |
| Marca da peça | `marketing_creatives.marca`; vazia → a marca das contas onde sai (`linha_editorial_contas.marca`). Contas de marcas diferentes → o Davi escolhe no editor (fica só no computador, não muda a peça). |
| Texto da publicação e hashtags | `linha_editorial_publicacoes.legenda` (uma por conta, ligada à peça pelo conteúdo do calendário), só das contas que quem entrou pode ver. O Hub não guarda hashtags à parte: o editor tira-as do texto. Só leitura. |
| Tempo de edição | soma do cronómetro da peça (`marketing_creative_time_entries`, todas as pessoas, com o que está a correr). É o mesmo que o relatório de tempo do Hub mostra — não se escreve nada à parte. |
| «Em edição» | o cronómetro da peça (`marketing_creative_time_entries`), o mesmo do botão ▶ do Hub — o Hub conta o tempo de edição |
| «Para aprovar» | `marketing_entregar_a_minha_peca` (só a peça em nome de quem entrega, só de «por fazer» ou «alterações pedidas») |
| «Aprovado» / «Alterações pedidas» e a nota | lidos da peça; a aprovação continua no Hub (`marketing_aprovar`, `marketing_pedir_ajuste`) |
| Pasta da peça no Drive | `drive_folder_id`; sem pasta, cria-a como o Hub (`Criativos/<título> — <id[..6]>`) com `google-drive-find-or-create-folder` e grava-a na peça |
| Subir ficheiros | `google-drive-upload` em modo streaming. Brutos → `Brutos/`; projecto, vídeo final e capa → pasta da peça. O vídeo final passa a ser o vídeo da peça pela regra do Hub (vídeo troca vídeo; a imagem da Foto só passa a ser a da peça se lá não estiver um vídeo) |
| Marcas e logótipos (Vetor) | `marketing_marcas` e os logótipos não retirados de cada uma; só leitura. O Hub só os dá a quem tem acesso ao módulo de Marketing. |
| Pedidos de placa (Vetor) | `grafica_pedidos` (tipo «placa») + a tarefa em `personal_tasks`, com as regras do Hub: vê-os quem vê a tarefa. O nome e o escalão saem do texto que o próprio Hub escreve na tarefa. Só leitura: acabar o pedido continua no Hub. A função `placas_o_estado()` não se usa: só responde a quem gere as placas, e quem as desenha pode não ter esse acesso. |

Comandos (`invoke`): `hub_entrar`, `hub_retomar_sessao`, `hub_sair`, `hub_quem_entrou`, `hub_fila`,
`hub_estado_da_peca`, `hub_comecar_edicao`, `hub_parar_edicao`, `hub_entregar`, `hub_pasta_da_peca`,
`hub_subir_para_a_peca`, `hub_testar_subida`, `hub_marcas`, `hub_placas`. Evento `hub://subida` com o progresso.

Outro Supabase (ex.: testes): compilar com `HN_HUB_URL` e `HN_HUB_CHAVE_PUBLICA`.

## Sessão e falhas de rede
- A sessão renova-se sozinha antes de expirar. Só se esquece quando o Hub **recusa** a renovação (ex.: palavra-passe
  mudada). Sem rede, ou com o Hub em baixo (5xx), a chave fica no cofre e o editor tenta outra vez: ao abrir, de 30 em
  30 s; com a sessão aberta, no pedido seguinte.
- Leituras que caem sem resposta tentam mais uma vez ao fim de 2 s. Escritas nunca se repetem sozinhas.
- Mensagens: sem internet, Hub lento, Hub em baixo (502–504), erro interno (5xx), corte por tempo (546).

## Limite das subidas (por medir — botão «Testar a subida» no cartão «No Hub»)
- Cada pedido a uma função do servidor do Hub tem tempo máximo (documentação do Supabase, «Edge Functions → Limits»:
  **150 s** no plano gratuito, **400 s** nos pagos; e 2 s de processador por pedido). O Hub é do Lovable Cloud e não
  se sabe que plano tem. O tamanho que cabe = velocidade de subida × esse tempo. Exemplo: 20 Mbit/s ≈ 2,5 MB/s →
  ~300 MB (150 s) ou ~800 MB (400 s), com 20% de folga.
- «Testar a subida» sobe ficheiros de teste gerados (10, 100, 300, 600, 1000 MB, bytes sem significado) para
  `HN Estúdio — testes de subida/` no Drive do Marketing, manda cada um para o lixo e mostra tempo e velocidade.
- **Ficheiros maiores: aos bocados, directos para o Google** (`src-tauri/src/hub/grande.rs`, função `marketing-subida-grande` do Hub).
  O Hub abre a subida e, no fim, confere tamanho e conteúdo (MD5); os bytes não passam por ele. Bocados de 16 MB; cair a rede ou
  fechar o editor não perde o que já subiu (até uma semana). O endereço da subida vale como uma chave: vive no cofre do sistema e
  apaga-se no fim ou ao cancelar (`hub_subida_cancelar`). Nunca sobe a dobrar nem mexe no que lá está.
- Os pequenos continuam pela `google-drive-upload`. Num Hub sem a função nova, os grandes recusam-se antes de começar, como dantes.
- 🔴 **Por provar:** a função está no Hub desde 22/12/2026, mas só correu contra um Drive a fingir.
- **O que não cabe diz-se antes de começar**: o espaço livre no Drive ou, sem a função nova, `drive::limite_da_subida`: 375 MB (150 s a 20 Mbit/s), ou mais se uma subida desta
  sessão mostrou uma ligação mais rápida. «Testar a subida» não tem este travão, para poder medir. O cartão «Brutos no Hub» deixa
  de fora, sem os comprimir, os brutos que nunca caberiam (conta 20 MB por minuto, por baixo).
- As notas de «alterações pedidas» são só texto: o Hub não guarda o tempo do vídeo a que se referem.

## O que falta no Hub (não construído — decisão do Diogo)
- **A capa de um reels:** o Hub já a envia; falta o teste e ligar o editor («Capa do reels nas redes», abaixo).
- **Editar o texto da publicação a partir do editor:** o editor só lê. Escrever pede `linha_editorial_pode_escrever()`
  (a mesma régua do calendário do Hub) e o Davi tem-na (marketing can_edit, medido a 21/12/2026). Não se fez porque o texto se escreve no calendário do Hub; se o Diogo quiser editar no editor, é só escrever na mesma tabela, sem nada novo no Hub.

## O projecto guardado com a peça (22/12/2026)
Decisão do Diogo: projecto, versões e brutos são **só para a equipa**; o vídeo final e a capa ficam legíveis por link, porque
saem para as redes.
- **Subir:** `google-drive-upload` com `x-acesso: equipa`. Só `aberto_com_link: false` na resposta conta como fechado; com
  `true`, `null` ou sem o campo, o ficheiro vai para o lixo, diz-se porquê e não sobe mais nenhum até reabrir o editor.
- **Descarregar:** `marketing-ficheiro-da-peca?peca=…&ficheiro=…` (Hub `a0e1c04`), com a sessão de quem entrou; só dá ficheiros da
  pasta da peça ou de uma subpasta directa. Os brutos vêm em pedaços de 32 MB para um `.parcial`: se a rede cair, continua dali,
  e o nome final só aparece com o tamanho certo.

Código: `src-tauri/src/hub/guardado.rs`, `brutos.rs`, `src/ecras/inicio/guardado.ts` e `BrutosNoHub.tsx`. O resto usa o que o
Hub já tem: `google-drive-list`, `google-drive-find-or-create-folder` e `google-drive-delete` (sempre para o lixo).

| Na pasta da peça | O que é |
|---|---|
| `Projecto/projecto · r42 · <quem> · <chave>.hnestudio` | o projecto; vale o que chegou por último. A chave identifica a gravação: compara-se sem descarregar |
| `Versões/v2 · <quem>.hnestudio` | o projecto que fez o vídeo entregue «<título> v2.mp4» |

- **Quando sobe:** 1 min depois da última mudança (5 min no máximo, a editar sem parar), ao sair do Corte, e ao abrir o
  editor se ficou algo por enviar. Sem rede tenta outra vez aos 1, 2 e 5 min. Um projecto ainda sem brutos não sobe.
- **Dois projectos diferentes: nunca se escolhe sozinho.** Se o do Hub já não é a base do deste computador, nada sobe e o
  Corte mostra os dois com data e quem gravou. O que perde fica: o deste computador numa cópia ao lado, o do Hub na pasta.
- **Não toca na peça:** os projectos vivem em subpastas, que o Hub não lê para escolher a arte, e nada se escreve em
  `marketing_creatives` (só a pasta da peça, se ela ainda não a tiver). Só o vídeo de uma versão passa a arte, pela regra
  do Hub; uma peça aprovada ou publicada recusa a versão antes de subir seja o que for.
- **Versões:** `guardarProjectoDaExportacao` ao acabar de exportar; `subirVersao` sobe esse projecto e o vídeo; se o vídeo
  falhar, a versão desfaz-se. `abrirVersao` abre uma cópia com outro id: só passa a ser o projecto da peça se se escolher.
- **Limite:** `google-drive-list` dá no máximo 100 ficheiros por pasta. Cada computador manda para o lixo o que ele próprio
  lá tinha posto, por isso a pasta «Projecto» fica com um ficheiro, mais os que perderam uma escolha.
- Testes: `guardado/testes.rs`, contra um Hub simulado (nunca o verdadeiro).

## Capa do reels nas redes (22/12/2026 — aprovada pelo Diogo e pelo Bruno; Hub pronto, falta 1 post de teste)

A peça tem uma coluna própria para a imagem de capa, `marketing_creatives.capa_drive_file_id` (JPG/PNG na pasta da peça).
Não é a arte: `drive_file_id` num reels continua a ser o vídeo. Sem capa, tudo sai como antes.

**O que o Hub faz (já no ar, inerte enquanto nenhuma peça tiver capa):** num reels com vídeo, `zernio-programar`
(programados e «Publicar já») manda a capa para o Zernio pelo mesmo caminho do vídeo. Uma capa que não chega é uma falha
à vista: depois de publicado, a capa já não se muda. A aprovação confere que o ficheiro ainda existe no Drive.

| Rede | Campo na API v2 do Zernio (a que o Hub usa; especificação lida a 22/12/2026) |
|---|---|
| Instagram | `platformOptions.thumbnailUrl` |
| Facebook | `mediaItems[].thumbnail` |
| TikTok | **não vai:** colaria a capa como 1.º fotograma do vídeo, diferente da pré-visualização que se declara ter visto |

- Trocar a capa de um post já programado volta a programá-lo (entra em `redes_sociais_assinatura`).
- Numa peça aprovada, a capa não se troca sem «Retirar a aprovação», como o vídeo.
- Os rascunhos de `zernio-publicar` vão sem capa.
- Quem aprova não vê a capa na janela da peça, só o ficheiro na pasta: mostrá-la seria mexer no aspecto do Hub (Bruno).

**Falta, por esta ordem:** (1) um post de teste para confirmar que a capa aparece; (2) o editor passar a gravar o id ao
subir a capa (`tipo: capa`) — código escrito, só se liga depois do teste.

## Envato no editor (à mostra desde 23/12/2026, a pedido do Diogo)
- **Só quem estiver em `editor_envato_pessoas`, no Hub, a pode ligar e ver** (decisão do Diogo, 22/12/2026: a conta é usada por uma pessoa só).
  O Hub decide; o editor só esconde. Liga-se em **Hoje**. O Hub (função `editor-envato`) guarda a autorização e fala com a Envato; o editor nunca a vê.
- **Dois interruptores:** `VITE_ENVATO=1` ao compilar (os instaladores trazem-no, em `windows.yml`) e, no Hub, `editor_envato_config.ligada`.
- A volta do navegador chega a `127.0.0.1` (portas 47811 a 47813, `src-tauri/src/hub/envato.rs`) e o editor entrega-a ao Hub com a
  sessão de quem começou: assim, um link começado por outra pessoa não liga a conta de ninguém à dela.
- **Onde se usa** (`src/ecras/envato/`): em Som, música, efeitos e voz; em Plano, imagem e vídeo de ambiente. Procura-se por palavras ou pelo
  que se propõe para o objectivo do vídeo (`termos.ts`). Ouve-se com o vídeo a tocar sem mudar o projecto (`experimentar.ts`).
- **Amostras:** só a do item em que se carrega, nunca a lista toda (os termos proíbem descargas em massa).
- **Licenciar e gerar:** com confirmação, um de cada vez, e nunca se repetem sozinhos. Descarregar é outro passo e pode repetir-se. O que
  já se pediu e ainda não está no vídeo fica neste computador (`pendentes.ts`), mesmo fechando o editor.
- **Gerar:** vê-se o custo (ou que a Envato não o disse), confirma-se, espera-se, vê-se ou ouve-se, e só então entra. Unhas, produto,
  resultado, cor e pessoas nunca se geram em imagem nem vídeo: recusa o editor e recusa o Hub. É uma lista de palavras: trava o engano.
- **O que entra** leva origem, licença, certificado (na pasta «Certificados») e «feito com IA»: música em `ritmo`, efeitos e vozes em
  `sons`, vídeos e imagens em `ritmo.fontes`. Uma imagem entra como plano parado. Os ficheiros ficam em «Documentos/HN Estúdio/Envato»;
  de um ZIP tira-se o ficheiro que serve, e o ZIP fica lá.
- **Para a IA que monta** propor ambiente: `pedirAmbiente()` em `src/ecras/envato/pedido.ts`. Preenche o cartão; não gasta nem põe nada.
- **As ferramentas verdadeiras** conhecem-se desde 23/12/2026 (80, guardadas ao ligar a primeira conta). O preço pede-se à própria ferramenta de gerar
  com `dry_run`; gerar devolve um trabalho, por que se pergunta de 10 em 10 s; o ficheiro pede-se à parte. O que se licencia vem quase sempre num
  **ZIP**, e o editor tira de lá sozinho o ficheiro que serve.
- 🔴 **Por provar com a conta verdadeira:** a Envato não declara os campos das respostas. Uma que o Hub não perceba deixa a forma dela (nomes dos
  campos, sem conteúdo) em `editor_envato_config.ferramentas`, com o nome «resposta de …»: é com isso que se acerta `_shared/editorEnvato.ts`.

### O que falta, por esta ordem
1. ~~Ligar a primeira conta~~ e 2. ~~acertar as ferramentas~~: feito a 23/12/2026.
3. A mesma pessoa faz os ensaios, no computador dela: um item de cada tipo e uma geração barata. Conferir preço dito, créditos gastos, licença,
   certificado e o vídeo exportado.
4. Resposta **escrita** da Envato, antes de usar o que vier dela num vídeo publicado: aceita uma aplicação nossa, e a licença cobre anúncios pagos?

Pôr alguém na lista: `insert into public.editor_envato_pessoas (user_id) values ('<id>');` (o id é o do Hub; não se escreve neste repositório).
Para desligar tudo de repente: `editor_envato_config.ligada = false`. Para tirar alguém: primeiro essa pessoa
desliga a conta em «O meu trabalho» (fora da lista deixa de ver o cartão), e só depois se apaga a linha dela.

## Módulo Marcas (29/12/2026)

Só lê. A lista vem de `marketing_marcas_resumo`; a ficha, de `marketing_marcas`, `marketing_marca_cores`,
`marketing_marca_ficheiros` e `marketing_marca_voz_campos`. Sem acesso ao Marketing o Hub devolve zero linhas, sem erro: por isso,
quando a lista vem vazia, pergunta-se `has_module_permission` para não dizer «não há» a quem não pode ver.

- Comandos: `hub_marcas_lista`, `hub_marcas_ficha`, `hub_marcas_amostra`, `hub_marcas_descarregar` e `hub_marcas_parar`
  (`src-tauri/src/hub/marcas.rs`). O ramo do Vetor tem um `hub_marcas`, só com código e nome; são comandos diferentes. O Vídeo, a
  capa e as legendas continuam em `hub/marca.rs`.
- Os ficheiros vêm do Drive pela ligação partilhada, sem a conta da pessoa. Nos grandes, o Drive responde com uma página
  «descarregar mesmo assim», que se segue.
- Cada ficheiro escreve-se primeiro em `.<lote>-<n>.hn-parcial`, na pasta escolhida, e só no fim ganha o nome. O registo do que
  vai a meio está em `marcas-a-meio`, na pasta de cache da aplicação, e limpa-se da próxima vez que se abrem as Marcas.

## Módulo Biblioteca (30/12/2026)

Só lê. A pasta de onde se parte vem de `department_drive_status`; cada pasta lista-se com a função `google-drive-list`, com a conta de
quem entrou, e é ela que decide quem pode. Pedem-se pastas e ficheiros em separado.

- Comandos: `hub_biblioteca_pasta`, `hub_biblioteca_percorrer`, `hub_biblioteca_amostra`, `hub_biblioteca_descarregar`,
  `hub_biblioteca_copiar` e `hub_biblioteca_parar` (`src-tauri/src/hub/biblioteca.rs`).
- Só se pede ao Hub uma pasta que tenha vindo de uma lista abaixo da do Marketing. A pasta «Criativos» da raiz não se mostra, como no Hub; mais abaixo, uma com esse nome mostra-se (o Hub esconde-a em todos os níveis).
- A descarga é a mesma das Marcas (`src-tauri/src/hub/descargas.rs`): pela ligação partilhada, sem a conta da pessoa.
- Uma pasta inteira percorre-se até 500 subpastas; as que ficarem de fora dizem-se.
- Para passar dos 100 por lista, `google-drive-list` teria de aceitar e devolver a página seguinte (`pageToken`). Se a partilha por
  ligação se fechar, a Biblioteca e as Marcas deixam de descarregar até haver uma função que o faça com a sessão da pessoa.
