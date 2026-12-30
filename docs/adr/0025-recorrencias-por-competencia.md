# 0025. Recorrências identificadas pela competência, com exceções preservadas

- **Status:** Aceito (implementado na V11; a recuperação de lacuna ficou de fora)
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
- **Excluir vira pular.** Excluir um lançamento ligado a uma regra apaga a
  linha e registra o mês em `recurring_skips` (regra, competência); a rotina
  não gera de novo um mês pulado. Ver a revisão de 2026-12-28, no fim.
- **Editar a regra preserva as exceções.** A regeneração dos futuros apaga e
  recria só os agendados que o usuário nunca tocou. Pulados e editados ficam:
  maio pulado continua pulado mesmo que o vencimento da série mude.
- **Recuperação a partir do que já foi processado** (não implementada). Cada regra guarda até
  onde a rotina já gerou (`materialized_through`). Cada execução gera do dia
  seguinte a esse marco até hoje + 90 dias. Ocorrências que ficaram no
  passado durante a lacuna entram como agendadas e vencidas, para o dono
  **conferir e confirmar**; nada é dado como pago sozinho.
- **Legado.** A V11 preenche a competência dos lançamentos que já existem.
  Se a falha antiga deixou dois no mesmo mês, o mais próximo do dia da regra
  fica com a competência e o outro continua, sem ela; nada é apagado. O
  passado não é reconstruído.
- A V9 (unicidade por data) já estava em produção; a V11 troca a constraint.

## Consequências
- Parado por mais de 90 dias, o app ainda deixa ocorrências para trás (ver a
  errata do ADR 0022).
- Confirmar uma conta antes do vencimento traz a data para hoje sem que a
  rotina crie outra no vencimento.
- Ainda não há tela para desfazer um mês pulado: quem excluiu por engano
  cadastra um lançamento avulso.
- Na transição, uma ocorrência futura que já tinha sido excluída de propósito
  dentro da janela de 90 dias pode voltar **uma última vez**, como acontece
  hoje; depois disso, excluir vira pular e não volta mais.
- Duas colunas a mais em `transactions` e a tabela `recurring_skips`.

## Alternativas consideradas
- **Data original da ocorrência (`occurrence_date`) em vez da competência:**
  resolve mover uma ocorrência, mas a chave muda quando o vencimento da série
  muda, e o pulo de maio se perderia.
- **Desvincular da regra ao mover ou excluir:** deixa a data livre e a
  rotina recria o lançamento.
- **Manter a linha com status `skipped`** (a proposta original): toda consulta
  de saldo, fatura, acerto e projeção teria que lembrar de excluí-la.
- **Reconstruir automaticamente todo o passado:** não distingue "faltou" de
  "excluído de propósito" no legado.

## Revisão na implementação (2026-12-28)
Duas mudanças em relação à proposta, com o motivo:

- **Pular numa tabela própria, não num status.** Só a rotina precisa saber do
  mês pulado, então só ela consulta a tabela; com o status, esquecer o filtro
  numa consulta somaria dinheiro que não existe. E o rollback (ADR 0026)
  continua seguro: a versão anterior ignora a tabela, mas somaria uma linha
  com um status que não conhece.
- **`materialized_through` ficou de fora.** A lacuna só aparece com o app mais
  de 90 dias parado, e o Healthchecks avisa no primeiro dia.

## Como replicar no SaaS
Igual, por tenant. Regras com outra periodicidade (semanal, anual) usam a
mesma ideia com a sua própria competência (semana ISO, ano).
