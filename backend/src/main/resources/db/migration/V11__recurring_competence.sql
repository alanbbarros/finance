-- Ocorrência de recorrência identificada pela competência (ADR 0025): o mês a
-- que ela pertence, separado da data efetiva. Antes a chave era a data, então
-- mover ou excluir uma ocorrência deixava a data livre e a rotina do dia
-- seguinte criava outra no lugar.
--
-- Só acrescenta (ADR 0026): a versão anterior do app grava lançamentos sem
-- competência, e a rotina trata esses pela data.
ALTER TABLE transactions
    ADD COLUMN recurring_competence varchar(7),
    ADD COLUMN recurring_customized boolean NOT NULL DEFAULT false;

-- Meses que o dono excluiu de propósito: a rotina não gera de novo.
CREATE TABLE recurring_skips (
    recurring_id uuid       NOT NULL REFERENCES recurring_transactions (id) ON DELETE CASCADE,
    competence   varchar(7) NOT NULL,
    PRIMARY KEY (recurring_id, competence)
);

-- Legado: a competência é o mês da data. Se a falha antiga deixou mais de um
-- lançamento da regra no mesmo mês, fica com ela o mais próximo do dia da
-- regra; os outros continuam existindo, sem competência. Nada é apagado.
WITH ranked AS (
    SELECT t.id,
           to_char(t.date, 'YYYY-MM') AS competence,
           row_number() OVER (
               PARTITION BY t.recurring_id, to_char(t.date, 'YYYY-MM')
               ORDER BY abs(extract(day FROM t.date) - r.day_of_month), (t.status = 'scheduled'), t.id
           ) AS position
    FROM transactions t
    JOIN recurring_transactions r ON r.id = t.recurring_id
)
UPDATE transactions t
SET recurring_competence = ranked.competence
FROM ranked
WHERE ranked.id = t.id
  AND ranked.position = 1;

-- Agendado diferente da regra foi editado à mão: editar a regra o preserva.
-- Do dia 28 em diante a rotina antecipa fim de semana, então o dia diferente
-- não prova edição.
UPDATE transactions t
SET recurring_customized = true
FROM recurring_transactions r
WHERE r.id = t.recurring_id
  AND t.status = 'scheduled'
  AND (t.amount <> r.amount
       OR t.category <> r.category
       OR t.card_id IS DISTINCT FROM r.card_id
       OR t.third_party
       OR (r.day_of_month < 28 AND extract(day FROM t.date) <> r.day_of_month));

-- A competência passa a garantir "uma por mês". A unicidade por data sai para
-- que mover uma ocorrência para o dia de outra não dê erro. O índice novo
-- começa por recurring_id e atende as buscas por recorrência.
ALTER TABLE transactions
    ADD CONSTRAINT uq_transactions_recurring_competence UNIQUE (recurring_id, recurring_competence),
    DROP CONSTRAINT uq_transactions_recurring_date;
