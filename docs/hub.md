# Ligação ao Hub (F3)

Código: `src-tauri/src/hub/` (Rust) e `src/ecras/inicio/hub.ts` (tipos e chamadas do ecrã).

**Nada novo foi criado no Hub.** O editor usa o que o Hub já tem, com a sessão de quem entrou e as regras do
servidor (RLS e funções `security definer`). Nenhuma chave de serviço nem credencial do Drive entra no editor.

| O editor… | Usa no Hub |
|---|---|
| Entrar | Supabase Auth, e-mail e palavra-passe (o mesmo do ecrã de entrada do Hub). A chave de renovação fica no cofre do sistema (Gestor de Credenciais do Windows). |
| A fila | `marketing_as_minhas_pecas()` (as peças em nome de quem entrou, por prazo) + `marketing_creatives` (marca, destino, redes, pasta) + `linha_editorial_conteudos.roteiro` + última `marketing_creative_comments` |
| «Em edição» | o cronómetro da peça (`marketing_creative_time_entries`), o mesmo do botão ▶ do Hub — o Hub conta o tempo de edição |
| «Para aprovar» | `marketing_entregar_a_minha_peca` (só a peça em nome de quem entrega, só de «por fazer» ou «alterações pedidas») |
| «Aprovado» / «Alterações pedidas» e a nota | lidos da peça; a aprovação continua no Hub (`marketing_aprovar`, `marketing_pedir_ajuste`) |
| Pasta da peça no Drive | `drive_folder_id`; sem pasta, cria-a como o Hub (`Criativos/<título> — <id[..6]>`) com `google-drive-find-or-create-folder` e grava-a na peça |
| Subir ficheiros | `google-drive-upload` em modo streaming. Brutos → `Brutos/`; projecto e vídeo final → pasta da peça. O vídeo final passa a ser o vídeo da peça pela regra do Hub (vídeo troca vídeo) |

Comandos (`invoke`): `hub_entrar`, `hub_retomar_sessao`, `hub_sair`, `hub_quem_entrou`, `hub_fila`,
`hub_estado_da_peca`, `hub_comecar_edicao`, `hub_parar_edicao`, `hub_entregar`, `hub_pasta_da_peca`,
`hub_subir_para_a_peca`. Evento `hub://subida` com o progresso.

Outro Supabase (ex.: testes): compilar com `HN_HUB_URL` e `HN_HUB_CHAVE_PUBLICA`.

## Limites conhecidos (não verificados com ficheiros reais)
- As notas de «alterações pedidas» são só texto: o Hub não guarda o tempo do vídeo a que se referem.
- Ficheiros muito grandes passam por uma função do servidor do Hub, que tem tempo máximo por pedido. Não se mediu
  até que tamanho a subida aguenta.
