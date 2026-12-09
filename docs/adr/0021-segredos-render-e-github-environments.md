# 0021. Segredos no Render e em GitHub Environments

- **Status:** Aceito
- **Data:** 2026-12-08
- **Substitui:** [0007](0007-gestao-de-segredos.md)

## Contexto
O app precisa da senha do banco, do client secret do OAuth, do DSN do
Sentry e da URL de ping do Healthchecks.io. O pipeline precisa do deploy
hook, das chaves do Backblaze B2 e da chave pública de criptografia do
backup. Sem GCP, não há Secret Manager.

## Decisão
- Segredos de **runtime**: variáveis de ambiente do serviço no Render,
  agrupadas num **Environment Group** `finance-prod`. Só o dono da conta
  tem acesso ao painel.
- Segredos de **pipeline**: secrets do environment `production` no GitHub
  (aprovação manual) ou do environment `backup`.
- A **chave privada** que decifra o backup fica só no gerenciador de senhas
  do dono, nunca no GitHub nem no Render (ADR 0024).
- Nada sensível no repositório: `.env` local e ignorado; `.env.example`
  documenta os nomes com valores fictícios.
- Quem cria e cola os valores é o dono, direto no painel de cada serviço.

## Consequências
- Sem controle de acesso por segredo (o Secret Manager tinha): no Render,
  quem acessa a conta vê tudo. Conta protegida com 2FA.
- Rotação: trocar o valor no Environment Group e reiniciar o serviço.
- O app nunca loga variáveis de ambiente; o Actuator não expõe `env` nem
  `configprops`.

## Alternativas consideradas
- **Arquivo criptografado no repositório (SOPS):** adiciona gestão de chave
  sem ganho para um usuário só.
- **Secret files do Render:** úteis para certificados; aqui só há valores
  curtos.

## Como replicar no SaaS
Em PaaS, igual, com 2FA obrigatório para todo o time. Em nuvem com IAM,
voltar a um cofre com permissão por segredo e log de acesso (ADR 0007).
