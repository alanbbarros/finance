CREATE TABLE cash_balance_reference (
    id              SMALLINT PRIMARY KEY CHECK (id = 1),
    reference_date  DATE NOT NULL,
    amount          NUMERIC(11, 2) NOT NULL
);
