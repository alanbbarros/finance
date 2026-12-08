-- Regra caixa x fatura: tipo do lancamento distingue eventos de caixa gerados
-- pelo sistema (pagamento de fatura, acerto) de lancamentos comuns.
alter table transactions
    add column type varchar(32) not null default 'regular',
    add column third_party boolean not null default false;

-- Dividas: consignado (desconto em folha, sem evento de caixa) e
-- acerto (paga via Pix mensal ao pai, nao individualmente).
alter table debts
    add column payroll_deducted boolean not null default false,
    add column settlement boolean not null default false;

-- Acerto mensal com o pai.
create table settlements (
    id              uuid           primary key,
    month_key       varchar(7)     not null unique,
    settled_on      date           not null,
    total_amount    numeric(12, 2) not null,
    transaction_id  uuid references transactions(id) on delete set null,
    created_at      timestamp      not null default now()
);

create table settlement_items (
    id                  uuid           primary key,
    settlement_id       uuid           not null references settlements(id) on delete cascade,
    kind                varchar(32)    not null,
    label               varchar(220)   not null,
    amount              numeric(12, 2) not null,
    debt_installment_id uuid references debt_installments(id) on delete set null,
    transaction_id      uuid references transactions(id) on delete set null,
    sort                integer        not null default 0
);

create index idx_settlement_items_settlement on settlement_items(settlement_id);
create index idx_settlement_items_transaction on settlement_items(transaction_id);

-- Categoria padrao usada pelos pagamentos de fatura gerados pelo sistema.
insert into categories (id, slug, label, kind, tone, sort_order)
select gen_random_uuid(), 'cartao', 'Cartão de crédito', 'expense', 'card', 10
where not exists (select 1 from categories where slug = 'cartao');
