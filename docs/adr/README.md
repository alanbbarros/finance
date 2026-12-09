# Architecture Decision Records (ADRs)

Um ADR registra **uma** decisão de arquitetura: o contexto, o que foi decidido e
as consequências. Ele não é apagado quando a decisão muda: um ADR novo
"substitui" o antigo, e o histórico do porquê fica preservado.

Por que isso importa num SaaS: daqui a seis meses (ou para a próxima pessoa do
time) a pergunta não é "o que fizemos?" (o código responde), e sim "por que
fizemos assim e o que descartamos?".

Para criar um novo: copie `0000-template.md` para o próximo número livre.

| Nº | Decisão | Status |
|----|---------|--------|
| [0001](0001-registrar-decisoes-em-adr.md) | Registrar decisões em ADRs | Aceito |
| [0002](0002-hospedagem-cloud-run.md) | Hospedagem no Cloud Run, um container só | Aceito |
| [0003](0003-banco-neon-postgres.md) | Banco Neon Postgres, um banco por ambiente | Aceito |
| [0004](0004-ambientes.md) | Três ambientes: local, staging e produção | Aceito |
| [0005](0005-ci-cd-github-actions-wif.md) | CI/CD no GitHub Actions com Workload Identity Federation | Aceito |
| [0006](0006-artifact-registry.md) | Imagens no Artifact Registry com limpeza automática | Aceito |
| [0007](0007-gestao-de-segredos.md) | Segredos no Secret Manager e GitHub Environments | Aceito |
| [0008](0008-autenticacao-google-oidc-bff.md) | Login com Google OIDC no padrão BFF | Aceito |
| [0009](0009-fuso-horario.md) | Fuso horário fixo America/Sao_Paulo | Aceito |
| [0010](0010-rotinas-diarias-cloud-scheduler.md) | Rotinas diárias disparadas pelo Cloud Scheduler | Aceito |
| [0011](0011-observabilidade.md) | Logs JSON, Actuator, Sentry e monitor externo | Aceito |
| [0012](0012-backup-r2.md) | Backup diário criptografado no Cloudflare R2 | Aceito |
| [0013](0013-versionamento-e-releases.md) | Conventional Commits, SemVer e release-please | Aceito |
| [0014](0014-visibilidade-do-repositorio.md) | Repositório público, começando de uma foto limpa | Aceito |
| [0015](0015-qualidade-local-e-hooks.md) | Formatadores, lint e hooks com lefthook | Aceito |
