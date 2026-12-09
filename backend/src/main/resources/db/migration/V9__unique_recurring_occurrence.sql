-- Uma recorrência gera no máximo um lançamento por dia (ADR 0022). A rotina
-- diária já confere antes de inserir, mas a subida do app e o cron podem rodar
-- juntos; a constraint garante a regra no banco, que é quem vê as duas.
--
-- Antes, trata duplicatas que já existam, sem perder dinheiro registrado.
-- Em cada grupo (recurring_id, date) fica o lançamento mais "real": primeiro
-- o já realizado (status <> 'scheduled'), depois o que é referenciado por
-- dívida/acerto, depois o menor id. Dos que sobram:
--   - agendado e sem referência: apagado (era só uma previsão repetida);
--   - os demais: continuam existindo, mas soltos da recorrência
--     (recurring_id = null), para nenhum pagamento sumir.

create temporary table recurring_duplicates as
select id, status, referenced
from (
    select t.id,
           t.status,
           r.referenced,
           row_number() over (
               partition by t.recurring_id, t.date
               order by (t.status = 'scheduled'), r.referenced desc, t.id
           ) as position
    from transactions t
    cross join lateral (
        select exists (select 1 from debt_installments d where d.transaction_id = t.id)
            or exists (select 1 from settlements s where s.transaction_id = t.id)
            or exists (select 1 from settlement_items i where i.transaction_id = t.id) as referenced
    ) r
    where t.recurring_id is not null
) ranked
where position > 1;

delete from transactions
where id in (select id from recurring_duplicates where status = 'scheduled' and not referenced);

update transactions
set recurring_id = null
where id in (select id from recurring_duplicates);

drop table recurring_duplicates;

alter table transactions
    add constraint uq_transactions_recurring_date unique (recurring_id, date);

-- O índice único começa por recurring_id e já atende as buscas por recorrência.
drop index idx_transactions_recurring;
