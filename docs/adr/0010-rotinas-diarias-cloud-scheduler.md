# 0010. Rotinas diárias disparadas pelo Cloud Scheduler

- **Status:** Substituído por [0022](0022-rotinas-diarias-no-proprio-app.md)
- **Data:** 2026-12-08

## Contexto
`RecurringMaterializationService` e `PayrollDebtService` rodam por
`@Scheduled` de madrugada. Com escala a zero, o container estará desligado
nesse horário, e o `@Scheduled` nunca dispararia.

## Decisão
- Produção e staging: o **Cloud Scheduler** chama `POST /internal/jobs/daily`
  com um **token OIDC do Google**. O Spring valida a assinatura, a
  `audience` (URL do serviço) e o e-mail da service account do Scheduler.
- `@Scheduled` fica só no profile `dev`.
- O catch-up no `ApplicationReadyEvent` continua como rede de segurança.
- As rotinas precisam ser **idempotentes**: nova migration com
  `UNIQUE (recurring_id, date)` em `transactions`, após verificar e tratar
  duplicatas existentes.

## Consequências
- O Scheduler acorda o container (cold start) uma vez por dia: custo
  desprezível.
- Uma chamada repetida (retry do Scheduler + catch-up) não duplica
  lançamentos, graças à constraint.

## Alternativas consideradas
- **Cloud Run Jobs:** roda um container separado até terminar. Melhor para
  lotes longos (minutos a horas), mas exigiria um segundo ponto de entrada,
  subir uma JVM inteira e duplicar a configuração de banco e segredos. Nossas
  rotinas levam segundos: o endpoint reaproveita o serviço que já existe.
- **`min-instances=1` para manter o `@Scheduled`:** custo fixo e ainda frágil
  (o container pode reiniciar no horário).

## Como replicar no SaaS
Mesmo padrão para rotinas curtas. Para rotinas longas ou por tenant, migrar
para Cloud Run Jobs ou uma fila (Cloud Tasks / Pub/Sub).
