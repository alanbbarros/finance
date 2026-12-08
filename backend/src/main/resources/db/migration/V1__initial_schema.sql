create table cards (
    id            uuid           primary key,
    name          varchar(120)   not null,
    color         varchar(40)    not null,
    last4         varchar(4)     not null,
    brand         varchar(16),
    credit_limit  numeric(14, 2),
    invoice_due   integer        not null,
    close_day     integer        not null,
    last_paid_close_date date
);

create table card_installments (
    id        uuid           primary key,
    card_id   uuid           not null references cards(id) on delete cascade,
    label     varchar(160)   not null,
    remaining integer        not null,
    monthly   numeric(12, 2) not null,
    sort      integer        not null default 0
);

create index idx_card_installments_card on card_installments(card_id);

create table categories (
    id          uuid           primary key,
    slug        varchar(64)    not null unique,
    label       varchar(80)    not null,
    kind        varchar(16)    not null,
    tone        varchar(32)    not null,
    archived    boolean        not null default false,
    sort_order  integer        not null default 0,
    created_at  timestamp      not null default now()
);

insert into categories (id, slug, label, kind, tone, sort_order) values
    (gen_random_uuid(), 'salary',      'Salário',      'income',  'positive', 0),
    (gen_random_uuid(), 'mercado',     'Mercado',      'expense', 'food',     1),
    (gen_random_uuid(), 'alimentacao', 'Alimentação',  'expense', 'food',     2),
    (gen_random_uuid(), 'transporte',  'Transporte',   'expense', 'transport',3),
    (gen_random_uuid(), 'moradia',     'Moradia',      'expense', 'home',     4),
    (gen_random_uuid(), 'contas',      'Contas',       'expense', 'home',     5),
    (gen_random_uuid(), 'saude',       'Saúde',        'expense', 'health',   6),
    (gen_random_uuid(), 'lazer',       'Lazer',        'expense', 'leisure',  7),
    (gen_random_uuid(), 'emprestimo',  'Empréstimo',   'expense', 'debt',     8),
    (gen_random_uuid(), 'familia',     'Família',      'expense', 'debt',     9);

create table recurring_transactions (
    id            uuid           primary key,
    label         varchar(200)   not null,
    amount        numeric(12, 2) not null,
    category      varchar(64)    not null,
    day_of_month  integer        not null,
    card_id       uuid references cards(id) on delete set null,
    start_date    date           not null,
    end_date      date,
    active        boolean        not null default true,
    created_at    timestamp      not null default now()
);

create index idx_recurring_active on recurring_transactions(active) where active;

create table transactions (
    id        uuid           primary key,
    date      date           not null,
    amount    numeric(12, 2) not null,
    category  varchar(64)    not null,
    label     varchar(200)   not null,
    status    varchar(20)    not null,
    card_id   uuid                       references cards(id) on delete set null,
    recurring_id uuid                    references recurring_transactions(id) on delete set null
);

create index idx_transactions_date on transactions(date);
create index idx_transactions_card on transactions(card_id);
create index idx_transactions_recurring on transactions(recurring_id);

create table debts (
    id                 uuid           primary key,
    label              varchar(160)   not null,
    creditor           varchar(160)   not null,
    total_amount       numeric(12, 2) not null,
    total_installments integer        not null,
    paid_installments  integer        not null default 0,
    monthly_amount     numeric(12, 2) not null,
    next_due_date      date           not null,
    category           varchar(64)    not null,
    priority           boolean        not null default false,
    card_id            uuid references cards(id) on delete set null
);

create table debt_installments (
    id              uuid           primary key,
    debt_id         uuid           not null references debts(id) on delete cascade,
    sequence_no     integer        not null,
    due_date        date           not null,
    planned_amount  numeric(12, 2) not null,
    paid_amount     numeric(12, 2),
    status          varchar(16)    not null default 'pending',
    paid_at         date,
    transaction_id  uuid references transactions(id) on delete set null,
    unique (debt_id, sequence_no)
);

create index idx_debt_installments_debt on debt_installments(debt_id);

create table budget_plans (
    month_key  varchar(7)  primary key,
    updated_at timestamp   not null default now()
);

create table budget_receitas (
    id         uuid           primary key,
    month_key  varchar(7)     not null references budget_plans(month_key) on delete cascade,
    label      varchar(160)   not null,
    amount     numeric(12, 2) not null,
    day        integer        not null,
    recurrent  boolean        not null default false,
    sort       integer        not null default 0
);

create index idx_budget_receitas_month on budget_receitas(month_key);

create table budget_fixos (
    id         uuid           primary key,
    month_key  varchar(7)     not null references budget_plans(month_key) on delete cascade,
    label      varchar(160)   not null,
    amount     numeric(12, 2) not null,
    day        integer        not null,
    category   varchar(64)    not null,
    sort       integer        not null default 0
);

create index idx_budget_fixos_month on budget_fixos(month_key);

create table budget_categorias (
    id         uuid           primary key,
    month_key  varchar(7)     not null references budget_plans(month_key) on delete cascade,
    slug       varchar(64)    not null,
    label      varchar(160)   not null,
    amount     numeric(12, 2) not null,
    color      varchar(80)    not null,
    icon       varchar(40)    not null,
    sort       integer        not null default 0
);

create index idx_budget_categorias_month on budget_categorias(month_key);

create table budget_metas (
    id            uuid           primary key,
    month_key     varchar(7)     not null references budget_plans(month_key) on delete cascade,
    label         varchar(160)   not null,
    contribuicao  numeric(12, 2) not null,
    target        numeric(12, 2) not null,
    current_value numeric(12, 2) not null default 0,
    sort          integer        not null default 0
);

create index idx_budget_metas_month on budget_metas(month_key);
