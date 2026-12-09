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
| Node.js | 22.13+ ou 24 LTS (Angular e ESLint exigem 22.13 na série 22) | `node --version` | **atualizar**: 20.19 saiu de suporte em abr/2026 |
| age | 1.2+ | `age --version` | **instalar** (Fase 8, criptografia do backup) |
| jq | 1.7+ | `jq --version` | **instalar** (Fase 5, scripts de `infra/`) |
| gitleaks | 8.19+, ou o Docker rodando (o hook usa a imagem) | `gitleaks version` ou `docker info`; sem nenhum dos dois o hook bloqueia o commit (ADR 0027) | ok via Docker |

Instalação no Windows (winget):

```powershell
winget install --id FiloSottile.age -e
winget install --id OpenJS.NodeJS.LTS -e
winget install --id jqlang.jq -e
```

O CLI do Neon (`neonctl`) não precisa ser instalado: os scripts o rodam com
`npx`, na versão fixada.

Não é preciso instalar o Google Cloud CLI: o projeto GCP só guarda o OAuth
client e é configurado pelo console (ADR 0016).

## Contas (criadas pelo dono, nunca por automação)

| Conta | Para quê | Fase em que é usada | Observações |
|-------|----------|---------------------|-------------|
| GitHub | código, CI/CD, imagens (GHCR) | já existe | ver ADR 0014 sobre o plano Free |
| Google Cloud (projeto **sem** faturamento) | OAuth clients (Google Auth Platform) | 3 e 5 | não criar conta de faturamento nem cadastrar cartão (ADR 0016) |
| Render | hospedagem do container | 5 | plano Free; se pedir cartão, **parar** e avisar |
| Neon | Postgres de produção (região AWS us-east-1) | 5 | sem cartão no plano gratuito |
| UptimeRobot | keep-alive e monitor de disponibilidade | 7 | plano Free, intervalo de 5 min |
| Healthchecks.io | alerta de rotina diária e backup que não rodaram | 7 | plano Hobbyist (gratuito) |
| Sentry | erros do back e do front | 8 | plano Developer (gratuito) |
| Backblaze B2 | backup criptografado | 8 | 10 GB grátis; se pedir cartão, **parar** e avisar |

Regra de custo (ADR 0016): **nenhuma** conta recebe cartão de crédito. Se um
cadastro pedir cartão, pare ali e reavalie antes de seguir.

Regras: ative **2FA** em todas; use o mesmo e-mail; guarde códigos de
recuperação num gerenciador de senhas; **nunca** cole senha, chave ou token
em chat, issue ou commit.
