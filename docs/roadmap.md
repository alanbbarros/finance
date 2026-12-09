# Roadmap: Finance em produção

Fases até o Finance estar no ar. Este arquivo é atualizado por quem executa
cada etapa, no mesmo PR da etapa.

Legenda: ✅ feita · 🔄 em andamento · ⬜ não iniciada

| Fase | Status |
| --- | --- |
| 0. Preparação | ✅ |
| 1. Base do repositório | ✅ |
| 2. App pronto para produção | 🔄 |
| 3. Autenticação | ⬜ |
| 4. CI (em paralelo à 2 e à 3) | 🔄 |
| 5. Infraestrutura | ⬜ |
| 6. CD e releases | ⬜ |
| 7. Go-live | ⬜ |
| 8. Operação | ⬜ |
| 9. Playbook para o SaaS | ⬜ |

## 0. Preparação ✅

- [x] ADRs da fase 0 e pré-requisitos (#1)

## 1. Base do repositório ✅

- [x] Formatadores, linters, hooks do Git e configurações do repositório (#2)
- [x] Testes de integração, sandbox em 1 comando e smoke test com Playwright (#3)
- [x] Hospedagem no Render Free sem cartão, ADRs 0016–0024 (#18)

## 2. App pronto para produção 🔄

- [ ] Perfil de produção, logs em JSON e liveness sem banco (#33, PR aberto)
- [ ] Fuso America/Sao_Paulo com relógio injetado (#39, PR aberto)
- [ ] Spring servindo o Angular
- [ ] Node 22/24
- [ ] Unique `recurring_id` + data
- [ ] JVM ajustada para 512 MB / 0,1 CPU
- [ ] Hikari com `minimumIdle=0`
- [ ] Limpeza diária do Spring Session

## 3. Autenticação ⬜

- [ ] Login Google (OIDC) no padrão BFF

## 4. CI 🔄

- [ ] Workflow de PR (#34, PR aberto)
- [ ] CodeQL e Trivy (#35, PR aberto)
- [ ] Dependabot agrupado (#36, PR aberto)
- [ ] Checks obrigatórios na main (#37, PR aberto)
- [ ] release-please com GitHub App (#38, PR aberto)
- [ ] Fechar os PRs soltos do Dependabot

## 5. Infraestrutura ⬜

- [ ] Render, Neon e GHCR (contas criadas por você, com guia)

## 6. CD e releases ⬜

- [ ] Deploy automático a partir das releases

## 7. Go-live ⬜

- [ ] Primeiro deploy em produção
- [ ] Migração dos dados reais (só com OK)

## 8. Operação ⬜

- [ ] Sentry
- [ ] UptimeRobot
- [ ] Healthchecks.io
- [ ] Backup no Backblaze B2 com teste de restauração

## 9. Playbook para o SaaS ⬜

- [ ] Roteiro para repetir tudo isso num SaaS real

## Como atualizar

- No PR de cada etapa, marque `[x]` na linha dela e cite o número do PR:
  a marcação entra junto com o merge.
- Se a etapa não estiver na lista, acrescente a linha.
- Quando a fase começar, mude o status para 🔄; quando todas as etapas
  estiverem feitas e verificadas, mude para ✅ e registre o aprendizado em
  [learning-log.md](learning-log.md).
