-- Quanto de cada pagamento de fatura eram parcelas. A compra à vista no cartão
-- tem lançamento no dia em que foi feita; a parcelada não tem, e só aparece
-- dentro do pagamento da fatura. Para somar a lista sem contar a compra à vista
-- duas vezes nem perder a parcela, é preciso separar as duas partes.
--
-- Só acrescenta (ADR 0026): a versão anterior do app não grava a coluna.
ALTER TABLE transactions
    ADD COLUMN invoice_installments numeric(12, 2);

-- Legado: o pagamento não guarda a fatura que quitou. Ela é achada pelo nome do
-- cartão no rótulo e pelo valor. Se o cartão mudou de nome, fica nulo.
WITH paid AS (
    SELECT DISTINCT ON (t.id) t.id, p.card_id, p.close_date, p.total
    FROM transactions t
    JOIN cards c ON t.label = 'Pagamento fatura ' || c.name
    JOIN card_paid_invoices p ON p.card_id = c.id
        AND p.total = -t.amount
        AND p.close_date <= t.date
    WHERE t.type = 'invoice_payment'
    ORDER BY t.id, p.close_date DESC, p.card_id
), parts AS (
    SELECT paid.id, paid.total, coalesce(sum(i.monthly), 0) AS installments
    FROM paid
    LEFT JOIN card_installments i ON i.card_id = paid.card_id
        AND date_trunc('month', paid.close_date) >= date_trunc('month', i.first_close_date)
        AND date_trunc('month', paid.close_date)
            < date_trunc('month', i.first_close_date) + make_interval(months => i.installment_count)
    GROUP BY paid.id, paid.total
)
UPDATE transactions t
SET invoice_installments = least(parts.installments, parts.total)
FROM parts
WHERE parts.id = t.id;
