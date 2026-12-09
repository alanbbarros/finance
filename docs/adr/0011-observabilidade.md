# 0011. Logs JSON, Actuator, Sentry e monitor externo

- **Status:** Substituído por [0023](0023-observabilidade-e-keep-alive.md)
- **Data:** 2026-12-08

## Contexto
Em produção não existe console aberto. É preciso saber que o app caiu antes
de precisar dele, e conseguir investigar um erro depois que aconteceu.

## Decisão
- **Logs estruturados em JSON** (formato do Cloud Logging, com `severity`),
  usando o suporte nativo do Spring Boot.
- **Actuator** health com probes de liveness/readiness.
- **Sentry** (plano gratuito) no backend e no frontend, sem dados pessoais
  nos eventos.
- **Monitor de disponibilidade** externo gratuito (UptimeRobot ou Better
  Stack) chamando o health.

## Consequências
- O monitor externo acorda o container periodicamente: definir o intervalo
  para não consumir a cota gratuita do Cloud Run nem do Neon.
- Os eventos do Sentry precisam de filtro (`beforeSend`) para não carregar
  valores financeiros.

## Alternativas consideradas
- **Cloud Monitoring uptime checks:** funcionam, mas o monitor externo
  também detecta falha do próprio GCP.
- **Stack própria (Grafana/Prometheus):** operação demais para o tamanho.

## Como replicar no SaaS
Igual, mais métricas de negócio, alertas por SLO e correlação de logs por
requisição/tenant.
