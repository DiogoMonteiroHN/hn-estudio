# HN Estúdio — regras deste repositório

Editor de vídeo dos criativos da HN Hit Nails (filmados pelo Davi), ligado ao Hub.
O plano, as decisões e o porquê vivem na memória do repo `bruno-88/claude`:
`editor-de-video-proprio-plano-21dez2026.md`. Ler antes de mexer.

## 🔴 Este repositório é PÚBLICO
- **Nunca** chaves, senhas, tokens, URLs internas do Hub com segredo, nem `.env` no código. As chaves vão para os
  segredos do GitHub Actions ou para ficheiros locais fora do git.
- **Nunca** dados da empresa: nomes de clientes, brutos, vídeos, exemplos reais.

## O que se constrói agora — fase 1 (decidida a 21/12/2026)
1. Primeiro corte automático: pausas e takes falhados, legendas animadas da marca, exportação no formato do destino.
2. Lista de planos com claquete QR (vista do editor no telemóvel do Davi).
3. Projecto guardado com a peça (pasta da peça no Drive; sobem os brutos da linha do tempo, completos e comprimidos;
   originais no disco externo) e estado lido do Hub (aprovado / alterações pedidas).
4. Capa a partir de um fotograma.
Fora da fase 1: luz por camadas, cor por nós completa, plugins VST3/AU/CLAP e OpenFX, Atmos.

## Fase 2 — a IA faz, o Davi decide (aprovada pelo Diogo a 22/12/2026)
O desenho aprovado e quem faz o quê estão em `docs/fase-2.md`. Ler antes de mexer.

## Regras de trabalho
- **Windows primeiro** (o Diogo usa Windows); o Mac vem depois.
- **Só se acrescenta o editor ao workflow:** planeador, peças, Hoje, aprovação e publicação continuam no Hub, como o
  Bruno os fez. O editor lê e escreve na peça; não refaz o que o Hub já faz.
- **Render:** numa máquina dedicada se houver; senão no próprio computador.
- **Câmaras:** Sony em S-Log3 → Rec.709.
- **Testes:** o GitHub Actions compila o instalador Windows a cada push para `main` (artefacto `hn-estudio-windows`);
  o Diogo instala e testa. Nada é dado como feito sem ele o ter testado.
- Português de Portugal no ecrã e no código.
