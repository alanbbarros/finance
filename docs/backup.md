# Backup do banco de produção

Decisão: [ADR 0024](adr/0024-backup-backblaze-b2.md). Resumo: todo dia às
03:15 (Brasília) o workflow [`backup`](../.github/workflows/backup.yml) faz o
`pg_dump` do Neon com um role só leitura, criptografa com `age` e envia ao
Backblaze B2. No fim avisa o Healthchecks.io; se o aviso não chegar, você
recebe e-mail.

| Peça | Onde fica |
| --- | --- |
| Role só leitura `finance_backup` | Neon, criado por [`infra/backup/backup-role.sql`](../infra/backup/backup-role.sql) |
| Chave **pública** `age` | Variável `AGE_RECIPIENT` do environment `backup` |
| Chave **privada** `age` | Só no seu gerenciador de senhas. Perdeu = perdeu todos os backups |
| Bucket privado + chave só de escrita | Backblaze B2 |
| URL de ping | Healthchecks.io → segredo `HEALTHCHECKS_BACKUP_URL` |

O workflow fica desligado até a variável do repositório `BACKUP_ENABLED`
valer `true`: sem isso, o cron falharia todo dia antes da infraestrutura
existir.

## Configuração (uma vez, depois do Neon da Fase 5)

Nunca cole segredo no chat nem em arquivo do repositório. Os comandos
`gh secret set` abaixo pedem o valor no terminal.

1. **Par de chaves `age`** (no Windows: `winget install FiloSottile.age`):
   ```powershell
   age-keygen -o finance-backup-key.txt
   ```
   O comando mostra a chave pública (`age1...`). Copie o **conteúdo inteiro**
   do arquivo para o gerenciador de senhas e apague o arquivo.
2. **Role `finance_backup` no Neon.** Gere uma senha forte no gerenciador de
   senhas e rode com a URL do role que roda as migrations do app, o dono das
   tabelas (console do Neon → *Connect*):
   ```bash
   FINANCE_BACKUP_PASSWORD='<senha>' FINANCE_APP_ROLE='<role das migrations>' \
     psql "<URL do role das migrations>" -v ON_ERROR_STOP=1 -f infra/backup/backup-role.sql
   ```
   A conferência no fim deve listar só `SELECT`. Monte a URL do backup com o
   host **direto** (sem `-pooler`: o pooler em modo transação atrapalha o
   `pg_dump`): `postgresql://finance_backup:<senha>@<host>/<banco>?sslmode=require`.
3. **Backblaze B2** (cadastro sem cartão; se pedir cartão, pare: ADR 0016):
   - *Buckets → Create a Bucket*: nome único (ex.: `finance-backup-<algo>`),
     **Private**, criptografia **Enable** (SSE-B2). Anote o *Endpoint*
     (`s3.<região>.backblazeb2.com`).
   - No bucket, *Lifecycle Settings → Use custom lifecycle rules*: prefixo
     `finance/`, *days till hide* **30**, *days till delete* **1**.
   - *Application Keys → Add a New Application Key*: acesso **só a esse
     bucket**, tipo **Write Only**. Anote o *keyID* e a *applicationKey* (a
     chave só aparece uma vez).
4. **Healthchecks.io**: *Add Check* com nome `finance-backup`, *Period* 1 dia,
   *Grace* **12 horas**, e-mail como integração. Copie a *ping URL*. O cron do
   GitHub atrasa: agendado para 03:15, o backup tem rodado entre 9h e 14h de
   Brasília, e um dia pode cair 27 horas depois do anterior. Com 2 horas de
   folga o alerta dispararia à toa.
5. **Environment `backup` no GitHub** (*Settings → Environments → New
   environment*), com *Deployment branches* = **Selected branches → `main`**.
   Depois, na raiz do repo:
   ```powershell
   gh secret set BACKUP_DATABASE_URL --env backup
   gh secret set B2_KEY_ID --env backup
   gh secret set B2_APPLICATION_KEY --env backup
   gh secret set HEALTHCHECKS_BACKUP_URL --env backup
   gh variable set AGE_RECIPIENT --env backup --body "age1..."
   gh variable set B2_BUCKET --env backup --body "<nome do bucket>"
   gh variable set B2_S3_ENDPOINT --env backup --body "https://s3.<região>.backblazeb2.com"
   gh variable set BACKUP_ENABLED --body true
   ```
6. **Primeira execução**: *Actions → backup → Run workflow*. Confira o arquivo
   `finance/AAAA/MM/...dump.age` no bucket e o check verde no Healthchecks.io.
7. **Teste de restauração** (abaixo), já no primeiro backup.

## Teste de restauração (a cada trimestre)

1. Baixe o backup mais recente no painel do B2 (*Browse Files*).
2. Salve a chave privada do gerenciador de senhas num arquivo temporário fora
   do repositório.
3. Rode (Git Bash ou WSL, com Docker ligado):
   ```bash
   infra/backup/restore-test.sh ~/Downloads/finance-....dump.age /caminho/da/chave.txt
   ```
   O script restaura num Postgres 17 descartável, mostra a última migration e
   as contagens por tabela, e apaga tudo no fim.
4. Apague o arquivo da chave e o backup baixado. Registre abaixo.

| Data | Backup testado | Resultado |
| --- | --- | --- |
| | | |

## Restaurar em produção (incidente)

Só com o app parado e depois de conferir o arquivo com o teste acima:
descriptografe com `age --decrypt`, crie um branch do Neon para guardar o
estado atual e rode `pg_restore --clean --if-exists --no-owner` com a URL do
dono. O procedimento completo de rollback está no runbook.
