# 0003. Banco Neon Postgres, um banco por ambiente

- **Status:** Substituído por [0018](0018-banco-neon-sem-conexao-ociosa.md)
- **Data:** 2026-12-08

## Contexto
O app usa Postgres com Flyway. Precisamos de um Postgres gerenciado gratuito,
perto do Cloud Run (São Paulo) e que não expire.

## Decisão
- Neon Postgres na região de São Paulo.
- Bancos **separados** para staging e produção (credenciais diferentes), de
  modo que um erro em staging nunca toque os dados reais.
- Flyway continua sendo a única forma de alterar o schema.

## Consequências
- O Neon suspende o compute ocioso: a primeira consulta após um tempo parado
  tem latência extra, somada ao cold start do Cloud Run.
- Limites de armazenamento e horas de compute do plano gratuito precisam ser
  confirmados na fonte oficial antes da criação.
- A conexão exige TLS (`sslmode=require`).

## Alternativas consideradas
- **Cloud SQL:** não tem plano gratuito.
- **Supabase:** pausa projetos inativos no plano gratuito; o Neon atende
  melhor o padrão "uso esporádico".
- **Postgres na mesma VM (Oracle):** volta a exigir operar o servidor.

## Como replicar no SaaS
Mesmo modelo de um banco por ambiente. Com clientes pagantes: plano pago
(sem suspensão, backups com retenção maior) e pool de conexões dimensionado.
