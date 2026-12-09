# 0012. Backup diário criptografado no Cloudflare R2

- **Status:** Substituído por [0024](0024-backup-backblaze-b2.md)
- **Data:** 2026-12-08

## Contexto
O Neon tem restauração a um ponto no tempo, mas com janela curta no plano
gratuito e dentro do mesmo fornecedor. Dados financeiros pedem uma cópia
independente.

## Decisão
- `pg_dump` diário via GitHub Actions (cron), criptografado antes de sair do
  runner, enviado ao Cloudflare R2 (plano gratuito, sem custo de saída).
- Retenção por regra de ciclo de vida no bucket.
- **Teste de restauração documentado** num banco descartável. Backup que
  nunca foi restaurado não conta como backup.

## Consequências
- A chave de criptografia precisa ficar guardada fora do GitHub também
  (gerenciador de senhas), senão perder o GitHub é perder o backup.

## Alternativas consideradas
- **Só o Neon:** um fornecedor só é um ponto único de falha.
- **Cloud Storage do GCP:** concentra tudo no mesmo fornecedor e cobra saída.

## Como replicar no SaaS
Igual, com restauração testada periodicamente (agendada) e retenção
alinhada à LGPD.
