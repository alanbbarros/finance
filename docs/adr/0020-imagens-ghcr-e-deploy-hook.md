# 0020. Imagens no GHCR e deploy por deploy hook do Render

- **Status:** Aceito
- **Data:** 2026-12-08
- **Substitui:** [0005](0005-ci-cd-github-actions-wif.md), [0006](0006-artifact-registry.md)

## Contexto
Sem GCP, não há Artifact Registry nem Workload Identity Federation. O Render
roda uma imagem pronta de um registro externo e oferece um **deploy hook**:
uma URL secreta que, chamada, faz o deploy.

## Decisão
- **GitHub Actions** continua sendo o CI (PR) e o CD (release).
- Imagem publicada no **GitHub Container Registry (GHCR)**, pública, como o
  repositório (ADR 0014). Não contém segredos: a configuração vem do
  ambiente (ADR 0021).
- Tags imutáveis pelo SHA do commit; releases também recebem a tag SemVer.
  O GHCR não cobra armazenamento de pacote público; ainda assim, uma limpeza
  periódica apaga imagens sem tag SemVer com mais de 90 dias.
- Deploy: o workflow de release chama o **deploy hook** do Render passando a
  imagem com a tag da release. A URL do hook é um secret do environment
  `production` do GitHub, que exige aprovação manual.
- O workflow só publica imagem a partir da `main` e de tags, com permissões
  mínimas no `GITHUB_TOKEN` (`packages: write` só no job que publica).

## Consequências
- O deploy hook é uma **credencial de longa duração**, ao contrário da
  federação OIDC do ADR 0005. Quem tiver a URL só consegue disparar deploy
  (não lê nem altera configuração). Se vazar: gerar um hook novo no Render
  e trocar o secret.
- Rollback = chamar o hook com a tag anterior, ou usar o rollback do painel
  do Render.
- Conferir na Fase 5 se o plano Free aceita serviço a partir de imagem e
  deploy hook com imagem específica; se não aceitar, o Render faz o build do
  `Dockerfile` a partir da tag de release (plano B).

## Alternativas consideradas
- **API key do Render no GitHub:** dá acesso à conta inteira. O hook faz uma
  coisa só.
- **Auto-deploy do Render a cada push:** deploy sem aprovação e sem passar
  pela release.
- **Docker Hub:** limites de pull e mais uma conta para gerenciar.

## Como replicar no SaaS
Em nuvem com IAM (GCP, AWS, Azure), voltar à federação OIDC do ADR 0005: sem
segredo permanente. Em PaaS sem OIDC, o deploy hook com escopo mínimo e
aprovação manual no environment é o padrão.

## Revisões (2026-12-09)
- O rollback por imagem anterior depende de migrations compatíveis com essa
  versão, e o plano B (build no Render) troca "imagem idêntica" por "mesmo
  commit + smoke test no publicado". Ambos no ADR
  [0026](0026-migrations-compativeis-e-rollback.md).
- O release-please com `GITHUB_TOKEN` não dispara outro workflow a partir da
  tag ou da release que ele cria. A Fase 4 troca pelo token de um GitHub App
  (PR #38); o deploy deve escutar a release criada por esse token ou ser
  encadeado no mesmo workflow pelo output `release_created`.
