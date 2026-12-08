-- Perfil do salário (contracheque): documento único, editado inteiro pela tela de Lançamentos.
CREATE TABLE salary_profile (
    id          SMALLINT PRIMARY KEY CHECK (id = 1),
    data        JSONB NOT NULL,
    updated_at  TIMESTAMP NOT NULL DEFAULT now()
);

-- As entradas geradas a partir do perfil usam a categoria de renda "salary".
INSERT INTO categories (id, slug, label, kind, tone, sort_order)
SELECT gen_random_uuid(), 'salary', 'Salário', 'income', 'positive', 0
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE slug = 'salary');
