# 0022. Rotinas diárias no próprio app, com recuperação na subida

- **Status:** Aceito
- **Data:** 2026-12-08
- **Substitui:** [0010](0010-rotinas-diarias-cloud-scheduler.md)

## Contexto
`RecurringMaterializationService` e `PayrollDebtService` rodam por
`@Scheduled` de madrugada e também no `ApplicationReadyEvent`. O ADR 0010
trocava o `@Scheduled` pelo Cloud Scheduler porque o Cloud Run desligava o
container. Agora o container fica sempre acordado (ADR 0017), mas o Render
pode reiniciá-lo a qualquer momento.

## Decisão
- Manter o **`@Scheduled`** em todos os perfis, com fuso
  `America/Sao_Paulo` explícito no cron (ADR 0009).
- Manter a **recuperação na subida** (`ApplicationReadyEvent`): se o container
  estava fora do ar no horário, a rotina roda quando ele voltar.
- Rotinas **idempotentes**: migration com `UNIQUE (recurring_id, date)` em
  `transactions`, depois de verificar e tratar duplicatas existentes.
- No fim de cada execução bem-sucedida, o app avisa o **Healthchecks.io**
  (ADR 0023). Se o aviso não chegar no dia, o dono recebe um e-mail.

## Consequências
- Nenhum serviço externo de agendamento, nenhum endpoint interno exposto.
- Se o keep-alive falhar e o container estiver hibernando de madrugada, a
  rotina atrasa até o próximo acesso, mas não se perde.
- Uma execução repetida (reinício + recuperação) não duplica lançamentos,
  graças à constraint.
- As rotinas tocam no banco uma vez por dia, compatível com o ADR 0018.

## Alternativas consideradas
- **GitHub Actions com cron chamando um endpoint interno:** precisaria de
  autenticação própria para o endpoint, e o GitHub desativa workflows
  agendados de repositório público após 60 dias sem commits.
- **Cron Job do Render:** não existe no plano Free.

## Como replicar no SaaS
Com mais de uma instância, `@Scheduled` roda em todas: usar lock distribuído
(ShedLock) ou mover as rotinas para um job ou fila. Rotinas por tenant
sempre em fila.

## Errata (2026-12-09)
"Atrasa, mas não se perde" vale para a baixa do consignado, que procura todas
as parcelas vencidas. Para as recorrências não valia: a rotina só gera de
hoje até hoje + 90 dias, então uma parada de mais de 90 dias deixa
ocorrências para trás; e a chave `(recurring_id, date)` recria ocorrências
excluídas ou movidas. A correção (identidade pela competência, exceções
preservadas e recuperação a partir do último ponto processado) está no ADR
[0025](0025-recorrencias-por-competencia.md), proposto; quando ele for
aceito, substitui esta parte.
