# 0016. Custo zero sem cartão de crédito cadastrado

- **Status:** Aceito
- **Data:** 2026-12-08

## Contexto
O plano original (ADRs 0002, 0005, 0006, 0007 e 0010) usava o Google Cloud.
Ao criar a conta de faturamento, o Google exigiu um **pré-pagamento** (cerca
de R$ 170) que só volta quando a conta de faturamento é encerrada. Na
prática, seria um gasto permanente para um app que deveria custar zero.

Os outros provedores "pague pelo uso" (Azure, AWS) não pedem pré-pagamento,
mas exigem cartão cadastrado. Com cartão, um erro de configuração ou um pico
inesperado vira cobrança.

## Decisão
- **Nenhum serviço do Finance terá cartão de crédito cadastrado.** Só entram
  provedores com plano gratuito que funciona sem cartão.
- Se um provedor pedir cartão no cadastro (alguns pedem por antifraude),
  **parar** e reavaliar; não cadastrar "só para validar".
- Teto de gasto aceitável no futuro: até R$ 20/mês, e só por decisão
  explícita registrada em ADR novo.
- Em troca, aceitamos limitações de máquina e de região (ADR 0017) e
  compensamos com ajustes de software.

| Função | Provedor | Plano |
|--------|----------|-------|
| Hospedagem do container | Render | Free (ADR 0017) |
| Banco | Neon | Free (ADR 0018) |
| Imagens | GitHub Container Registry | grátis para repositório público (ADR 0020) |
| CI/CD | GitHub Actions | grátis para repositório público |
| Login | Google OAuth (projeto GCP **sem** faturamento) | gratuito (ADR 0008) |
| Backup | Backblaze B2 | 10 GB grátis (ADR 0024) |
| Erros | Sentry | Developer (ADR 0023) |
| Disponibilidade e keep-alive | UptimeRobot | Free (ADR 0023) |
| Alerta de rotina que não rodou | Healthchecks.io | Hobbyist (ADR 0024) |

## Consequências
- Risco de cobrança inesperada: zero. O pior caso é um serviço suspenso até
  o mês seguinte por estourar a cota, por isso os limites de cada cota viram
  regras de configuração (ADRs 0017 e 0018).
- Ficamos sem as ferramentas de nuvem "grande" (IAM, federação de identidade,
  Secret Manager). O aprendizado delas fica para quando o SaaS tiver receita.
- Planos gratuitos mudam sem aviso: conferir os limites na fonte oficial
  antes de criar cada recurso e reconferir uma vez por ano.

## Alternativas consideradas
- **Google Cloud com pré-pagamento:** R$ 170 presos de forma permanente.
- **Azure Container Apps:** região Brasil, cota generosa e escala a zero, mas
  exige cartão e cobra o que passar da cota.
- **Oracle Cloud Always Free:** VM generosa em São Paulo, mas pede cartão para
  verificação e exige operar o servidor.
- **Koyeb Free:** mesmas limitações do Render, só nos EUA ou Europa, e
  relatos de exigência de cartão desde 2026.

## Como replicar no SaaS
Começar igual enquanto não houver receita. Ao ter clientes, o primeiro gasto
que vale a pena é máquina paga sem hibernação (ex.: Render Starter) e banco
sem suspensão; aí o cartão entra com alerta de gasto configurado no mesmo dia.
