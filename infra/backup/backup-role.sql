-- Role só leitura `finance_backup`, usado pelo pg_dump do workflow de backup
-- (ADR 0021 e 0024). Idempotente: rodar de novo só reaplica permissões e troca
-- a senha.
--
-- Crie o role por SQL, NÃO pelo console do Neon: role criado no console entra
-- no `neon_superuser` e poderia escrever.
--
-- Uso (psql 15+; nada disso vai para o repo):
--   FINANCE_BACKUP_PASSWORD='<senha gerada>' FINANCE_APP_ROLE='<role das migrations>' \
--     psql "<URL do role das migrations>" -v ON_ERROR_STOP=1 -f infra/backup/backup-role.sql
--
-- Rode com a URL do role que roda as migrations (FINANCE_APP_ROLE, dono das
-- tabelas): só o dono concede SELECT nelas, e ALTER DEFAULT PRIVILEGES FOR
-- ROLE exige ser esse role. Se ele não puder criar roles (CREATEROLE), crie
-- só o `finance_backup` com o role do console do Neon e rode o script de
-- novo com o das migrations.

\getenv backup_password FINANCE_BACKUP_PASSWORD
\getenv app_role FINANCE_APP_ROLE

\if :{?backup_password}
\else
  \warn 'Defina FINANCE_BACKUP_PASSWORD.'
  \quit
\endif
\if :{?app_role}
\else
  \warn 'Defina FINANCE_APP_ROLE.'
  \quit
\endif

SELECT 'CREATE ROLE finance_backup LOGIN'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'finance_backup')
\gexec

-- Senha passada por format(%L) para não aparecer no log do servidor como
-- parâmetro solto; NOINHERIT evita herdar permissões de outros roles.
SELECT format('ALTER ROLE finance_backup LOGIN NOINHERIT PASSWORD %L', :'backup_password')
\gexec

-- Mesmo que alguém dê permissão a mais, toda transação dele é só leitura.
ALTER ROLE finance_backup SET default_transaction_read_only = on;

SELECT format('GRANT CONNECT ON DATABASE %I TO finance_backup', current_database())
\gexec

GRANT USAGE ON SCHEMA public TO finance_backup;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO finance_backup;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO finance_backup;

SELECT format(
  'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT ON TABLES TO finance_backup',
  :'app_role')
\gexec
SELECT format(
  'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT ON SEQUENCES TO finance_backup',
  :'app_role')
\gexec

-- Conferência: deve listar só SELECT.
SELECT table_name, string_agg(privilege_type, ', ') AS privilegios
FROM information_schema.role_table_grants
WHERE grantee = 'finance_backup'
GROUP BY table_name
ORDER BY table_name;
