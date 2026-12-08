-- Prioridade dos envelopes de orcamento: essencial | flexivel | superfluo.
-- Permite que o plano diferencie gasto inegociavel de "respiro consciente"
-- quando o mes comeca no vermelho.
alter table budget_categorias
    add column priority varchar(16) not null default 'flexivel';
