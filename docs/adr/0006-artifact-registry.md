# 0006. Imagens no Artifact Registry com limpeza automática

- **Status:** Substituído por [0020](0020-imagens-ghcr-e-deploy-hook.md)
- **Data:** 2026-12-08

## Contexto
O Cloud Run implanta imagens de container. Cada merge gera uma imagem nova, e
o armazenamento gratuito do Artifact Registry é limitado.

## Decisão
- Repositório Docker no Artifact Registry em `southamerica-east1`.
- Tags imutáveis pelo SHA do commit; releases também recebem a tag SemVer.
- **Política de limpeza**: manter as N versões mais recentes (incluindo as
  usadas pelas revisões atuais de staging e produção, para o rollback) e
  apagar o resto.

## Consequências
- O rollback só alcança as imagens mantidas pela política.
- O limite gratuito de armazenamento deve ser confirmado antes da criação.

## Alternativas consideradas
- **GHCR (GitHub):** o Cloud Run não puxa de registros externos sem proxy.
- **Docker Hub:** limites de pull e outro fornecedor para gerenciar.

## Como replicar no SaaS
Igual; ajustar N conforme a frequência de deploy e a janela de rollback.
