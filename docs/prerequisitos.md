# Pré-requisitos

O que precisa existir antes de cada fase, e como conferir.

## Ferramentas locais

| Ferramenta | Versão mínima | Verificar | Situação em 2026-12-08 |
|------------|---------------|-----------|------------------------|
| Git | 2.40+ | `git --version` | ok |
| GitHub CLI | 2.60+ | `gh --version` e `gh auth status` | ok (2.90) |
| Docker Desktop | 27+ | `docker version` (cliente **e** servidor) | ok (29.4) |
| Java (Temurin) | 21 | `java -version` | ok (21.0.10) |
| Maven | 3.9 | `mvn -version` | ok (3.9.15) |
| Node.js | 22 ou 24 LTS | `node --version` | **atualizar**: 20.19 saiu de suporte em abr/2026 |
| Google Cloud CLI | atual | `gcloud --version` | **instalar** (Fase 5) |
| gitleaks | opcional | roda via Docker: `docker run --rm -v ${PWD}:/repo ghcr.io/gitleaks/gitleaks:latest git /repo` | ok via Docker |

Instalação no Windows (winget):

```powershell
winget install --id Google.CloudSDK -e
winget install --id OpenJS.NodeJS.LTS -e
```

Depois de instalar o gcloud: `gcloud init` (login no navegador) e
`gcloud auth application-default login` só quando um script pedir.

## Contas (criadas pelo dono, nunca por automação)

| Conta | Para quê | Fase em que é usada | Observações |
|-------|----------|---------------------|-------------|
| GitHub | código, CI/CD | já existe | ver ADR 0014 sobre o plano Free |
| Google Cloud | Cloud Run, Artifact Registry, Secret Manager, Scheduler | 5 | exige cartão; crie a conta de faturamento, **ainda sem projeto** |
| Google Auth Platform (no mesmo GCP) | OAuth clients | 3 e 5 | criado dentro do projeto na Fase 5 |
| Neon | Postgres staging e produção | 5 | sem cartão no plano gratuito |
| Sentry | erros do back e do front | 8 | plano Developer (gratuito) |
| Cloudflare | R2 para backup | 8 | o R2 pode pedir forma de pagamento para ativar; conferir |
| UptimeRobot ou Better Stack | monitor de disponibilidade | 7 | escolher um |

Regras: ative **2FA** em todas; use o mesmo e-mail; guarde códigos de
recuperação num gerenciador de senhas; **nunca** cole senha, chave ou token
em chat, issue ou commit.
