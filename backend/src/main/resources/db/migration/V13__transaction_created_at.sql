-- Quando o lançamento foi cadastrado. Sem isso, a ordem entre lançamentos do
-- mesmo dia vinha do id, que é aleatório.
--
-- Só acrescenta (ADR 0026): a versão anterior do app não grava a coluna e fica
-- com o default. O que já existe recebe a hora desta migration, porque a hora
-- real nunca foi guardada; entre esses, o desempate continua sendo o id.
ALTER TABLE transactions
    ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
