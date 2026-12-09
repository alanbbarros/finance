# 0024. Backup diário criptografado no Backblaze B2

- **Status:** Aceito
- **Data:** 2026-12-08
- **Substitui:** [0012](0012-backup-r2.md)

## Contexto
O Neon tem restauração a um ponto no tempo, mas com janela curta no Free e
dentro do mesmo fornecedor. O ADR 0012 escolheu o Cloudflare R2, mas o R2
pode pedir forma de pagamento para ativar, o que viola o ADR 0016. O
Backblaze B2 dá 10 GB grátis e anuncia cadastro sem cartão.

## Decisão
- `pg_dump` diário via GitHub Actions (cron), **criptografado com `age`
  usando só a chave pública** antes de sair do runner, enviado a um bucket
  privado no **Backblaze B2**.
- O `pg_dump` conecta com o role **só leitura** `finance_backup` (ADR 0021),
  cuja URL fica no environment `backup` do GitHub. O role do app, que
  escreve, nunca sai do Render.
- Chave do B2 restrita a esse bucket, só com permissão de escrita e
  listagem, guardada no environment `backup` do GitHub.
- Retenção por regra de ciclo de vida do bucket (ex.: 30 diários).
- No fim, o workflow avisa o Healthchecks.io (ADR 0023). Isso também cobre
  a desativação automática de workflows agendados em repositório público
  após 60 dias sem commits.
- **Teste de restauração documentado** num banco descartável, repetido a cada
  trimestre. Backup que nunca foi restaurado não conta como backup.

## Consequências
- A chave privada fica só no gerenciador de senhas do dono. Perder essa chave
  é perder todos os backups.
- O B2 cobra saída acima de 3x o armazenado no mês; restaurar alguns MB
  fica dentro disso.
- Se o B2 pedir cartão no cadastro, parar e reavaliar (candidato: R2, se
  ativar sem cartão).

## Alternativas consideradas
- **Cloudflare R2:** relatos de exigência de forma de pagamento.
- **Artifacts do GitHub Actions:** retenção máxima de 90 dias e, em
  repositório público, visíveis para qualquer usuário logado.
- **Google Drive via rclone:** o refresh token de um app OAuth em modo
  "Testing" expira em 7 dias.
- **Só o Neon:** um fornecedor só é um ponto único de falha.

## Como replicar no SaaS
Igual, com restauração testada de forma agendada e retenção alinhada à LGPD.

## Errata (2026-12-09)
O texto original não dizia com qual credencial o runner lê o Neon. Agora
diz: um role dedicado, só leitura, no environment `backup`.
