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
| [0002](0002-hospedagem-cloud-run.md) | Hospedagem no Cloud Run, um container só | Substituído por 0017 |
| [0003](0003-banco-neon-postgres.md) | Banco Neon Postgres, um banco por ambiente | Substituído por 0018 |
| [0004](0004-ambientes.md) | Três ambientes: local, staging e produção | Substituído por 0019 |
| [0005](0005-ci-cd-github-actions-wif.md) | CI/CD no GitHub Actions com Workload Identity Federation | Substituído por 0020 |
| [0006](0006-artifact-registry.md) | Imagens no Artifact Registry com limpeza automática | Substituído por 0020 |
| [0007](0007-gestao-de-segredos.md) | Segredos no Secret Manager e GitHub Environments | Substituído por 0021 |
| [0008](0008-autenticacao-google-oidc-bff.md) | Login com Google OIDC no padrão BFF | Aceito |
| [0009](0009-fuso-horario.md) | Fuso horário fixo America/Sao_Paulo | Aceito |
| [0010](0010-rotinas-diarias-cloud-scheduler.md) | Rotinas diárias disparadas pelo Cloud Scheduler | Substituído por 0022 |
| [0011](0011-observabilidade.md) | Logs JSON, Actuator, Sentry e monitor externo | Substituído por 0023 |
| [0012](0012-backup-r2.md) | Backup diário criptografado no Cloudflare R2 | Substituído por 0024 |
| [0013](0013-versionamento-e-releases.md) | Conventional Commits, SemVer e release-please | Aceito |
| [0014](0014-visibilidade-do-repositorio.md) | Repositório público, começando de uma foto limpa | Aceito |
| [0015](0015-qualidade-local-e-hooks.md) | Formatadores, lint e hooks com lefthook | Aceito |
| [0016](0016-custo-zero-sem-cartao.md) | Custo zero sem cartão de crédito cadastrado | Aceito |
| [0017](0017-hospedagem-render.md) | Hospedagem no Render Free, um container sempre acordado | Aceito |
| [0018](0018-banco-neon-sem-conexao-ociosa.md) | Banco Neon na Virgínia, só produção, sem conexões ociosas | Aceito |
| [0019](0019-ambientes-local-e-producao.md) | Ambientes: local, sandbox e produção, sem staging | Aceito |
| [0020](0020-imagens-ghcr-e-deploy-hook.md) | Imagens no GHCR e deploy por deploy hook do Render | Aceito |
| [0021](0021-segredos-render-e-github-environments.md) | Segredos no Render e em GitHub Environments | Aceito |
| [0022](0022-rotinas-diarias-no-proprio-app.md) | Rotinas diárias no próprio app, com recuperação na subida | Aceito (recorrências: ver 0025) |
| [0023](0023-observabilidade-e-keep-alive.md) | Logs JSON, Actuator, Sentry, keep-alive e alerta de rotina | Aceito |
| [0024](0024-backup-backblaze-b2.md) | Backup diário criptografado no Backblaze B2 | Aceito |
| [0025](0025-recorrencias-por-competencia.md) | Recorrências identificadas pela competência, com exceções preservadas | Proposto |
| [0026](0026-migrations-compativeis-e-rollback.md) | Migrations compatíveis com a versão anterior e rollback verificável | Aceito |
| [0027](0027-ambiente-local-fechado.md) | Ambiente local fechado: portas no loopback e hook que bloqueia | Aceito |
| [0028](0028-captura-com-caixa-de-entrada.md) | Captura automática por um serviço único, com eventos brutos e lançamentos "a revisar" | Proposto |
| [0029](0029-token-pessoal-de-api.md) | Token pessoal de API para integrações sem navegador | Proposto |
| [0030](0030-apple-pay-pelo-atalhos.md) | Apple Pay capturado pelo gatilho "Transação" do app Atalhos | Proposto |
| [0031](0031-whatsapp-cloud-api.md) | WhatsApp pela Cloud API oficial, só respondendo e dentro da franquia gratuita | Proposto |
| [0032](0032-bot-nucleo-independente-do-canal.md) | Bot com núcleo independente do canal: regras primeiro, IA depois | Proposto |
