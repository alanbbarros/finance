# 0007. Segredos no Secret Manager e GitHub Environments

- **Status:** Substituído por [0021](0021-segredos-render-e-github-environments.md)
- **Data:** 2026-12-08

## Contexto
O app precisa de senhas de banco, client secret do OAuth, DSN do Sentry,
chaves do R2 e a chave de criptografia do backup.

## Decisão
- Segredos de **runtime** (lidos pelo app no Cloud Run): Secret Manager,
  montados como variáveis de ambiente na revisão.
- Segredos de **pipeline** (lidos só pelo GitHub Actions, ex.: chaves do R2
  para o backup): secrets de GitHub Environment.
- Nada sensível no repositório. `.env` é local e ignorado; `.env.example`
  documenta os nomes com valores fictícios.
- Quem cria e cola os valores é o dono da conta, direto no cofre.

## Consequências
- Cada service account recebe acesso apenas aos segredos de que precisa.
- Rotação: trocar a versão do segredo e fazer novo deploy.
- Environments com secrets próprios são gratuitos porque o repositório é
  público (ADR 0014).

## Alternativas consideradas
- **Variáveis de ambiente em texto no serviço:** aparecem no console e nos
  logs de deploy.
- **Arquivo criptografado no repositório (SOPS):** bom, mas adiciona
  gerenciamento de chaves desnecessário aqui.

## Como replicar no SaaS
Igual, com rotação periódica documentada e alerta de acesso a segredos.
