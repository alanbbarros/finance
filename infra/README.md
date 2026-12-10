# infra/

Scripts que criam e configuram a infraestrutura. Regras:

- **Idempotentes:** rodar de novo não duplica nem quebra nada.
- **Versionados:** a configuração real é a que está aqui, não a que alguém
  clicou no console.
- **Sem segredos:** valores sensíveis vão direto para os cofres (Environment
  Group do Render, GitHub Environments, ADR 0021), nunca para este
  diretório. Os scripts leem do ambiente ou perguntam sem eco.
- **Rodados pelo dono:** nenhum script daqui roda no CI nem cria recurso por
  conta própria. Os que aceitam `DRY_RUN=1` mostram o que fariam sem chamar a
  API.

Guia passo a passo, com a ordem e como conferir cada etapa:
[docs/deploy.md](../docs/deploy.md).

| Script | O que faz |
| --- | --- |
| `github/setup-repo.sh <dono/repo>` | Merge só por squash, permissões do Actions, Dependabot, secret scanning, environments `release` e `production` (este com você como revisor obrigatório, só para a `main` e as tags `v*`), o ruleset que protege a `main` (com os checks obrigatórios do CI) e o rótulo `e2e` |
| `neon/setup.sh [--env]` | Projeto Neon de produção: `aws-us-east-1`, Postgres 17, banco `finance`, role `finance_app`, compute fixo de 0,25 CU. `--env` imprime os `export` da conexão para o script do Render, sem mostrar a senha |
| `neon/migrate-local-to-neon.sh` | Go-live: copia os dados do Postgres local para o Neon (`pg_dump` → `pg_restore` numa transação, contagens comparadas). Só com o banco de destino vazio e depois de você digitar o host; o dump temporário é apagado no fim |
| `render/setup.sh` | Environment Group `finance-prod` e web service `finance` (Free, Virginia, imagem do GHCR, health check no liveness), ligados, e um deploy. Pede `RENDER_API_KEY` e `IMAGE_TAG` |
