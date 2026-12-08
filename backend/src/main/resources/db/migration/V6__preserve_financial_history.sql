alter table transactions add column debt_payment boolean not null default false;

update transactions t
set debt_payment = true
where t.type = 'regular'
  and exists (select 1 from debt_installments d where d.transaction_id = t.id);

alter table transactions drop constraint transactions_card_id_fkey,
    add constraint transactions_card_id_fkey foreign key (card_id) references cards(id);
alter table recurring_transactions drop constraint recurring_transactions_card_id_fkey,
    add constraint recurring_transactions_card_id_fkey foreign key (card_id) references cards(id);
alter table debts drop constraint debts_card_id_fkey,
    add constraint debts_card_id_fkey foreign key (card_id) references cards(id);

create table card_paid_invoices (
    card_id uuid not null references cards(id),
    close_date date not null,
    total numeric(12, 2) not null,
    primary key (card_id, close_date)
);

alter table card_installments add column first_close_date date,
    add column installment_count integer;

-- Older purchases have no purchase date. Schedule only the outstanding
-- installments, starting with the first open cycle at migration time.
with anchor as (
    select id, close_day, date_trunc('month', greatest(current_date, last_paid_close_date))::date as month_start,
        greatest(current_date, last_paid_close_date) as reference_date
    from cards
), candidate as (
    select id, close_day, reference_date, month_start,
        least(month_start + (close_day - 1), (month_start + interval '1 month - 1 day')::date) as close_date
    from anchor
), installment_start as (
    select id, close_day,
        case when close_date <= reference_date then (month_start + interval '1 month')::date
             else month_start end as month_start
    from candidate
)
update card_installments i
set first_close_date = least(s.month_start + (s.close_day - 1), (s.month_start + interval '1 month - 1 day')::date),
    installment_count = i.remaining
from installment_start s
where s.id = i.card_id;

alter table card_installments alter column first_close_date set not null,
    alter column installment_count set not null;
