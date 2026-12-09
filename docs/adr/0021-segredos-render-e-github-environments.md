# 0021. Segredos no Render e em GitHub Environments

- **Status:** Aceito
- **Data:** 2026-12-08
- **Substitui:** [0007](0007-gestao-de-segredos.md)

## Contexto
O app precisa da senha do banco, do client secret do OAuth, do DSN do
Sentry e da URL de ping do Healthchecks.io. O pipeline precisa do deploy
hook; o backup (ADR 0024) precisa de uma **credencial só de leitura do
banco** para o `pg_dump`, das chaves do Backblaze B2 e da chave pública de
criptografia. Sem GCP, não há Secret Manager.

## Decisão
- Segredos de **runtime**: variáveis de ambiente do serviço no Render,
  agrupadas num **Environment Group** `finance-prod`. Só o dono da conta
  tem acesso ao painel.
- Segredos de **pipeline**: secrets do environment `production` no GitHub
  (aprovação manual) ou do environment `backup`.
- O environment `backup` guarda a URL de conexão de um **role próprio do
  Neon, só leitura** (`finance_backup`, com `SELECT` nas tabelas e
  sequências e nada mais). O role do app nunca sai do Render.
- A **chave privada** que decifra o backup fica só no gerenciador de senhas
  do dono, nunca no GitHub nem no Render (ADR 0024).
- Nada sensível no repositório: `.env` local e ignorado; `.env.example`
  documenta os nomes com valores fictícios.
- Quem cria e cola os valores é o dono, direto no painel de cada serviço.

## Consequências
- Sem controle de acesso por segredo (o Secret Manager tinha): no Render,
  quem acessa a conta vê tudo. Conta protegida com 2FA.
- Rotação sem queda. No Render, **Restart** reaproveita a configuração do
  deploy em execução, e trocar a senha do mesmo role no Postgres já recusa a
  senha antiga em conexões novas. Por isso, para a senha do banco:
  1. criar um **segundo role** com as mesmas permissões (ou um segundo
     usuário, se o provedor oferecer);
  2. trocar o valor no Environment Group e fazer um **deploy** (não restart);
  3. confirmar que o serviço novo abriu conexão com o role novo (readiness
     ok, log de subida sem erro);
  4. só então revogar o role antigo.
  Para os outros segredos, o mesmo princípio: gerar o novo, fazer deploy,
  confirmar o uso e só depois revogar o antigo.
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

## Errata (2026-12-09)
- A rotação dizia "trocar o valor e reiniciar". O restart do Render não
  aplica a configuração nova, e revogar a senha antiga antes do deploy
  derrubaria o acesso ao banco. O procedimento acima substitui o original.
- O inventário não tinha a credencial que o backup usa para ler o banco.
  Sem ela, o runner consegue cifrar e enviar, mas não gerar o dump.
