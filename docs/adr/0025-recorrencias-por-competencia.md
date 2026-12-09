# 0025. Recorrências identificadas pela competência, com exceções preservadas

- **Status:** Proposto (passa a Aceito no PR que implementa)
- **Data:** 2026-12-09
- **Substitui em parte:** [0022](0022-rotinas-diarias-no-proprio-app.md)
  (a idempotência por `UNIQUE (recurring_id, date)` e a promessa de que a
  rotina atrasada "não se perde")

## Contexto
`RecurringMaterializationService` gera, todo dia, os lançamentos de cada
regra ativa de **hoje até hoje + 90 dias**, e pula as datas em que já existe
lançamento da regra. A revisão dos ADRs achou três falhas nesse desenho:

- **Exclusão desfeita:** excluir uma ocorrência futura deixa a data livre, e
  a rotina do dia seguinte (ou a subida do app) a recria.
- **Duplicata ao mover:** mover o aluguel do dia 10 para o 12 deixa o dia 10
  livre, e a rotina cria outro lançamento no dia 10.
- **Lacuna longa:** com o app parado mais de 90 dias, as ocorrências entre o
  fim da última janela e o dia da volta nunca são geradas.

E dois casos que qualquer correção precisa responder:

- Maio foi pulado e depois a regra muda do dia 10 para o 12: maio continua
  pulado? Hoje, editar a regra apaga e regenera todos os agendados futuros.
- Na migração, uma ocorrência que não existe pode ser "nunca gerada" ou
  "excluída de propósito": o banco não guarda a diferença.

As regras são mensais (`dayOfMonth`), então cada ocorrência corresponde a
um mês: a **competência**.

## Decisão
- **Identidade da ocorrência = (regra, competência).** Cada lançamento gerado
  por uma regra guarda a competência (o mês a que pertence), separada da
  `date` efetiva. A constraint passa a ser
  `UNIQUE (recurring_id, recurring_competence)`.
- **Mover não libera a competência.** Mudar a data, o valor ou o cartão de uma
  ocorrência a marca como **exceção** (editada pelo usuário); ela continua
  ocupando a competência.
- **Excluir vira pular.** Excluir um lançamento ligado a uma regra não apaga a
  linha: ela passa a `skipped`, fica **fora dos totais, saldos e projeções**,
  e pode ser restaurada.
- **Editar a regra preserva as exceções.** A regeneração dos futuros apaga e
  recria só os agendados que o usuário nunca tocou. Pulados e editados ficam:
  maio pulado continua pulado mesmo que o vencimento da série mude.
- **Recuperação a partir do que já foi processado.** Cada regra guarda até
  onde a rotina já gerou (`materialized_through`). Cada execução gera do dia
  seguinte a esse marco até hoje + 90 dias. Ocorrências que ficaram no
  passado durante a lacuna entram como agendadas e vencidas, para o dono
  **conferir e confirmar**; nada é dado como pago sozinho.
- **Marco inicial do legado.** A migration preenche a competência dos
  lançamentos que já existem e define `materialized_through` = data da
  migração. O passado não é reconstruído: ausência antes do marco é tratada
  como decisão do dono.
- A migration de deduplicação do PR #41 (V9) é reescrita para deduplicar por
  `(recurring_id, competência)` antes do merge; a constraint por data não
  chega a existir em produção.

## Consequências
- O "não se perde" do ADR 0022 passa a valer também para as recorrências,
  inclusive depois de mais de 90 dias parado.
- Telas e totais precisam ignorar `skipped` (e mostrar como restaurar).
- Na transição, uma ocorrência futura que já tinha sido excluída de propósito
  dentro da janela de 90 dias pode voltar **uma última vez**, como acontece
  hoje; depois disso, excluir vira pular e não volta mais.
- Uma coluna e um status a mais em `transactions`, um marco em
  `recurring_transactions`.

## Alternativas consideradas
- **Data original da ocorrência (`occurrence_date`) em vez da competência:**
  resolve mover uma ocorrência, mas a chave muda quando o vencimento da série
  muda, e o pulo de maio se perderia.
- **Desvincular da regra ao mover ou excluir:** deixa a data livre e a
  rotina recria o lançamento.
- **Tabela separada de exceções:** mais uma tabela para consultar em toda
  tela; manter a linha com status resolve com o que já existe.
- **Reconstruir automaticamente todo o passado:** não distingue "faltou" de
  "excluído de propósito" no legado.

## Como replicar no SaaS
Igual, por tenant. Regras com outra periodicidade (semanal, anual) usam a
mesma ideia com a sua própria competência (semana ISO, ano).
