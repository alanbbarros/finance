alter table recurring_transactions
    add column current_installment integer,
    add column total_installments integer;
