# Roadmap: Finance em produção

Fases até o Finance estar no ar. Este arquivo é atualizado por quem executa
cada etapa, no mesmo PR da etapa.

Legenda: ✅ feita · 🔄 em andamento · ⬜ não iniciada

| Fase | Status |
| --- | --- |
| 0. Preparação | ✅ |
| 1. Base do repositório | ✅ |
| 2. App pronto para produção | ✅ |
| 3. Autenticação | ✅ |
| 4. CI (em paralelo à 2 e à 3) | 🔄 |
| 5. Infraestrutura | ✅ |
| 6. CD e releases | 🔄 |
| 7. Go-live | ✅ |
| 8. Operação | 🔄 |
| 9. Playbook para o SaaS | ⬜ |
| 10. Captura automática (depois do go-live) | 🔄 |

## 0. Preparação ✅

- [x] ADRs da fase 0 e pré-requisitos (#1)

## 1. Base do repositório ✅

- [x] Formatadores, linters, hooks do Git e configurações do repositório (#2)
- [x] Testes de integração, sandbox em 1 comando e smoke test com Playwright (#3)
- [x] Hospedagem no Render Free sem cartão, ADRs 0016–0024 (#18)

## 2. App pronto para produção ✅

- [x] Perfil de produção, logs em JSON e liveness sem banco (#33)
- [x] Hikari com `minimumIdle=0` (#33)
- [x] Fuso America/Sao_Paulo com relógio injetado (#39)
- [x] Unique `recurring_id` + data (#41)
- [x] Spring servindo o Angular numa imagem única, Node 24 (#46)
- [x] JVM ajustada para 512 MB / 0,1 CPU: subida 151 s → 55 s (#46)
- [x] Learning log da fase (#43)
- A limpeza diária do Spring Session foi para a Fase 3, junto com o login

## 3. Autenticação ✅

- [x] Login Google (OIDC) no padrão BFF e sessão no Postgres, com CSRF (#60)
- [x] Limpeza diária do Spring Session, às 00:20 e na subida (ADR 0018/0022, #70)
- [x] Ambiente local fechado: portas no loopback e hook de segredos que bloqueia (ADR 0027, #57)
- [x] OAuth client de dev no Google Cloud e `.env` preenchido (você)
- [x] Teste do login real com o Google, no ambiente de dev (você)

## 4. CI 🔄

- [x] Workflow de PR (#34)
- [x] CodeQL e Trivy (#35)
- [x] Dependabot agrupado (#47)
- [x] Checks obrigatórios na main (#48)
- [x] release-please com GitHub App (#49): validado com a release v0.2.0,
  criada pelo bot do App
- [x] commitlint aceita título longo do Dependabot (#65)
- [x] Trivy verde: Spring Boot 4.2.0 (#51)
- [ ] Fechar os PRs soltos do Dependabot

## 5. Infraestrutura ✅

- [x] Scripts do Neon e do Render e guia passo a passo (`docs/deploy.md`, #67)
- [x] Contas no Neon e no Render, sem cartão (você)
- [x] Projeto Neon: `infra/neon/setup.sh` (você)
- [x] Primeira imagem no GHCR e pacote público (você, 0.3.0)
- [x] Serviço no Render: `infra/render/setup.sh` (você, com a 0.3.0)
- [x] OAuth client de produção no Google (você)

## 6. CD e releases 🔄

- [x] Workflow `deploy`: imagem no GHCR com scan do Trivy, aprovação no
  environment `production`, deploy hook do Render, espera da versão e smoke;
  rollback por `workflow_dispatch` (`docs/runbook.md`, #69)
- [x] Versão da release em `/api/actuator/info` (#69)
- [x] Espera certa também num redeploy da mesma versão: id da instância no
  `/api/actuator/info` (#75)
- [x] Environment `production`: rodar `infra/github/setup-repo.sh` e
  cadastrar `RENDER_DEPLOY_HOOK_URL` e `PRODUCTION_URL` (você, `docs/deploy.md`)
- [x] Trivy da imagem verde: Spring Boot 4.2.0 (#51)
- [x] Smoke E2E contra a imagem da release antes do push (#81)
- [x] Primeira release publicada e implantada por este workflow (0.3.0)

## 7. Go-live ✅

- [x] Checklist do go-live e script de migração local → Neon, que exige
  confirmação digitada e banco vazio (`docs/runbook.md#go-live`, #71)
- [x] Migração dos dados reais (você, só com OK, antes do primeiro deploy)
- [x] Primeiro deploy em produção (você, 0.3.0)
- [x] CD testado de ponta a ponta com o `workflow_dispatch` (você)

## 8. Operação 🔄

- [x] Sentry no backend, com filtro de valores e dados pessoais (#68)
- [x] Sentry no frontend (#82)
- [ ] Projeto no Sentry e SENTRY_DSN no Render
- [ ] UptimeRobot
- [x] Aviso ao Healthchecks.io nas rotinas diárias do app (#80)
- [ ] Healthchecks.io: ping key no Render (você)
- [x] Workflow de backup diário criptografado e script de teste de restauração (#66)
- [x] Backup ligado no Backblaze B2, diário desde 19/12/2026 (você)
- [ ] Primeiro teste de restauração ([backup.md](backup.md))

## 9. Playbook para o SaaS ⬜

- [ ] Roteiro para repetir tudo isso num SaaS real

## 10. Captura automática (depois do go-live) 🔄

Plano em [plano-captura-automatica.md](plano-captura-automatica.md), decisões
nos ADRs 0028–0032 (propostos).

- [x] Plano e ADRs propostos (#79)
- [ ] Perguntas em aberto respondidas (§11 do plano) e ADRs aceitos (você)
- [ ] 0. Validar a Meta sem cartão, com o app de dev e o número de teste
  (você, opcional)
- [ ] A. Base da captura: `TransactionService`, eventos brutos,
  deduplicação, casamento com agendados, regras de comerciante, "A revisar"
  no app
  - [x] Data da compra parcelada: `POST /cards/{id}/purchases` aceita a data
    e calcula a fatura da 1ª parcela por ela (#77)
- [ ] B. Apple Pay: token pessoal, endpoint, tela de Integrações, atalho do
  iPhone
- [ ] C. WhatsApp v1: apps e número na Meta (você), webhook assinado,
  vínculo por BSUID, bot por regras
- [ ] D. Bot como interface: consultas, revisão e confirmação de
  recebimentos e pagamentos pelo WhatsApp
  - [x] Projeção da Visão no backend: "Livre até o próximo salário" e a
    projeção de 30/60/90 dias em `GET /api/projection` (#78)
  - [x] Entrada atrasada não marcada conta como "a receber" na projeção,
    com "A confirmar" (Recebi/Paguei) na Visão (#83)
- [ ] E. IA (com ADR de custo)
- [ ] F. Conciliação com a fatura (opcional)

## Como atualizar

- No PR de cada etapa, marque `[x]` na linha dela e cite o número do PR:
  a marcação entra junto com o merge.
- Se a etapa não estiver na lista, acrescente a linha.
- Quando a fase começar, mude o status para 🔄; quando todas as etapas
  estiverem feitas e verificadas, mude para ✅ e registre o aprendizado em
  [learning-log.md](learning-log.md).
