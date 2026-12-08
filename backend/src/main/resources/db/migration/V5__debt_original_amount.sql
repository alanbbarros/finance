alter table debts
    add column original_amount numeric(12, 2);

-- Emprestimos ja cadastrados nao tinham o principal separado do custo
-- contratado. O total existente e a aproximacao mais segura para a migracao.
update debts
set original_amount = total_amount
where original_amount is null;

alter table debts
    alter column original_amount set not null;
