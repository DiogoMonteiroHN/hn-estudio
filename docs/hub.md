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
| Subir ficheiros | `google-drive-upload` em modo streaming. Brutos → `Brutos/`; projecto, vídeo final e capa → pasta da peça. O vídeo final passa a ser o vídeo da peça pela regra do Hub (vídeo troca vídeo) |

Comandos (`invoke`): `hub_entrar`, `hub_retomar_sessao`, `hub_sair`, `hub_quem_entrou`, `hub_fila`,
`hub_estado_da_peca`, `hub_comecar_edicao`, `hub_parar_edicao`, `hub_entregar`, `hub_pasta_da_peca`,
`hub_subir_para_a_peca`, `hub_testar_subida`. Evento `hub://subida` com o progresso.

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
- **Se não aguentar (proposta, nada construído — seria a 1.ª coisa nova no Hub, decisão do Diogo):** uma função do
  Hub que só abre a sessão de subida do Google (o mesmo passo 1 da `google-drive-upload`, com o token que já lá
  está) e devolve o endereço; o editor envia o ficheiro directo ao Google por partes de 8–64 MB, retomando a parte
  que falhar. Nenhuma credencial do Drive passa para o editor (o endereço só serve para aquele ficheiro). Sem limite
  de tempo do Hub e sem gastar a função em ficheiros grandes.
- As notas de «alterações pedidas» são só texto: o Hub não guarda o tempo do vídeo a que se referem.

## O que falta no Hub (não construído — decisão do Diogo)
- **A capa de um reels não chega às redes** — proposta abaixo («Capa do reels nas redes»).
- **Editar o texto da publicação a partir do editor:** o editor só lê. Escrever pede `linha_editorial_pode_escrever()`
  (a mesma régua do calendário do Hub) e o Davi tem-na (marketing can_edit, medido a 21/12/2026). Não se fez porque o texto se escreve no calendário do Hub; se o Diogo quiser editar no editor, é só escrever na mesma tabela, sem nada novo no Hub.

## Proposta: capa do reels nas redes (22/12/2026 — por aprovar pelo Diogo e pelo Bruno; nada construído)

**Como é hoje (lido no código do Hub):** a «capa» de uma peça é o ficheiro da arte (`marketing_creatives.drive_file_id`);
num reels é o vídeo. `_shared/zernioProgramar.ts` (`montarPedidoProgramado`) manda ao Zernio só `mediaItems` com o
vídeo; sem capa, o Instagram usa o 1.º fotograma do vídeo. Não há na peça nenhum campo para uma imagem de capa à parte:
`drive_thumbnail_url` existe mas está vazio nas 350 peças e o Hub volta a pô-lo a `null` a cada ficheiro carregado
(`CreativeDetailDialog`), por isso não serve para isto sem mexer nesse ecrã.

**O que o Zernio aceita (docs.zernio.com, lido a 22/12/2026; não testado com um post real):**
| Rede | Capa por imagem | Capa por fotograma do vídeo |
|---|---|---|
| Instagram Reels | `platformSpecificData.instagramThumbnail` (URL, JPG/PNG, 1080×1920; também `reelCover`) — não se muda depois de publicado | `platformSpecificData.thumbOffset` (ms) |
| Facebook Reels | `mediaItems[].thumbnail` (JPG/PNG, até 10 MB) | — |
| TikTok | `platformSpecificData.videoCoverImageUrl` (só lido num resumo da página, não confirmado) | `videoCoverTimestampMs` (idem) |

**Opções, pela regra 15:**
- **(a) Sem mexer no Hub:** o editor exporta o vídeo com o fotograma da capa como 1.º fotograma (o Instagram usa-o por
  omissão). Contra: a capa com título aparece um instante no início do vídeo; o TikTok usa o fotograma de 1 s, não o 1.º;
  o Facebook escolhe o seu. Serve como remendo, não como solução.
- **(b) O mínimo no Hub (recomendado):**
  1. Uma coluna nova na peça, `capa_drive_file_id` (o ficheiro da capa na pasta da peça). É a única coisa nova na base.
  2. O editor, ao subir a capa (já sobe, tipo `capa`), grava esse id na peça — o Davi tem permissão de escrita.
  3. Em `zernioProgramar.ts` e no «Publicar já» (`zernio-publicar`): num reels com capa, a capa vai pelo mesmo caminho que
     o vídeo já vai para o Zernio e entra como `instagramThumbnail` no Instagram, `mediaItems[0].thumbnail` no Facebook
     e `videoCoverImageUrl` no TikTok. Sem capa, fica tudo como hoje. Testes em `zernioProgramar.test.ts`.
  4. Antes de pôr a correr: 1 post de teste numa conta de testes para confirmar os nomes dos campos (a página do
     Zernio não carregou inteira).
  Quem: a coluna e as funções são do Hub ⇒ OK do Bruno; deploy pedido ao agente do Lovable sem alterar código, como
  manda o CLAUDE.md do Hub. Sem ecrã novo no Hub (a janela da peça pode mostrar a capa mais tarde, se o Bruno quiser).
- **(c) Algo maior** (capa escolhida também no Hub, várias capas por conta): não faz falta para o que o Davi precisa.
