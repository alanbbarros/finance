# 0009. Fuso horário fixo America/Sao_Paulo

- **Status:** Aceito (o item do Cloud Scheduler foi substituído pelo ADR [0022](0022-rotinas-diarias-no-proprio-app.md): o fuso vai no próprio `@Scheduled`)
- **Data:** 2026-12-08

## Contexto
O código usa `LocalDate.now()` e `@Scheduled(cron)` sem fuso explícito.
Localmente a máquina está em São Paulo; o Cloud Run roda em UTC. Entre 21h e
meia-noite o "hoje" do servidor seria o dia seguinte, e recorrências e baixas
de consignado sairiam com a data errada.

## Decisão
- Fixar `America/Sao_Paulo` na JVM (`-Duser.timezone`) e no container (`TZ`).
- Injetar um `java.time.Clock` nos serviços, para testar a virada do dia sem
  depender do relógio da máquina.
- Conferir que o Hibernate/JDBC grava `date` sem deslocamento
  (`hibernate.jdbc.time_zone`).
- Cron do Cloud Scheduler também configurado com fuso `America/Sao_Paulo`.

## Consequências
- Testes cobrindo 23h59 e 00h01 passam a ser possíveis e obrigatórios.

## Alternativas consideradas
- **Tudo em UTC e converter na borda:** o certo para um SaaS com usuários em
  vários fusos, mas exige revisar todo o domínio. Excesso para um usuário só.

## Como replicar no SaaS
No SaaS: armazenar instantes em UTC (`timestamptz`), guardar o fuso de cada
usuário/tenant e calcular "hoje" a partir dele. Usar `Clock` desde o início.
