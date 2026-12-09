# 0018. Banco Neon na Virgínia, só produção, sem conexões ociosas

- **Status:** Aceito
- **Data:** 2026-12-08
- **Substitui:** [0003](0003-banco-neon-postgres.md)

## Contexto
O Neon continua sendo o Postgres gerenciado gratuito, sem cartão e sem prazo
de expiração (o Postgres grátis do Render expira em 30 dias). O que muda:

- O app agora roda na Virgínia (ADR 0017), então o banco em São Paulo
  somaria ~120 ms a **cada consulta**.
- O plano Free dá **100 CU-horas de compute por projeto por mês** e suspende
  o compute após 5 min **sem conexões ativas**.
- Com o app sempre acordado, qualquer conexão aberta mantém o Neon ligado
  24h. Ligado o mês todo com o compute mínimo (0,25 CU), daria cerca de
  186 CU-h e estouraria a cota.

## Decisão
- Projeto Neon na região **AWS us-east-1 (N. Virginia)**, junto do app.
- **Um banco só, o de produção.** Não há staging (ADR 0019).
- Ensaios de migration usam um **branch do Neon** criado a partir da
  produção, com tempo de vida curto, apagado após o teste. Ele fica dentro do
  Neon e nunca é usado fora do ensaio.
- O app **não pode segurar conexões ociosas**:
  - Hikari com `minimumIdle=0` e `idleTimeout` curto (ex.: 60 s), para o pool
    esvaziar quando ninguém usa o app;
  - nenhuma tarefa periódica que toque no banco mais de uma vez por dia. Em
    especial, a limpeza de sessões do Spring Session JDBC (que por padrão
    roda **a cada minuto**) passa para uma vez por dia;
  - o health de liveness chamado pelo keep-alive não consulta o banco.
- Flyway continua sendo a única forma de alterar o schema. Conexão com TLS
  (`sslmode=require`).

## Consequências
- O primeiro acesso depois de 5 min parado espera o Neon acordar (menos de
  um segundo, segundo o Neon). Bem menor que o cold start do container.
- Uma regressão que volte a segurar conexões não quebra nada na hora, mas
  esgota a cota em semanas. Por isso: teste de configuração no backend e
  conferir o consumo de CU-h no painel do Neon na primeira semana.
- Storage limitado no Free (conferir o valor atual no painel; o dado do
  Finance tem poucos MB).

## Alternativas consideradas
- **Neon em São Paulo:** mais perto do usuário, mas cada consulta faria
  Virgínia ↔ São Paulo. Num app com várias consultas por tela, pior que
  ter o app inteiro longe.
- **Supabase:** pausa o projeto inteiro após dias sem uso no Free.
- **Postgres grátis do Render:** expira em 30 dias.
- **Projeto Neon separado para staging:** sem staging, não há o que ligar
  nele (ADR 0019).

## Como replicar no SaaS
Banco por ambiente quando houver staging pago. Num plano pago a suspensão
pode ser desligada, mas pool com `minimumIdle` baixo continua sendo uma boa
prática em bancos serverless.
