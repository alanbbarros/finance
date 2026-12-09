# 0023. Logs JSON, Actuator, Sentry, keep-alive e alerta de rotina

- **Status:** Aceito
- **Data:** 2026-12-08
- **Substitui:** [0011](0011-observabilidade.md)

## Contexto
Em produção não existe console aberto. No Render Free, os logs ficam no
painel por tempo curto, e o monitor externo passou a ter um segundo papel:
manter o container acordado (ADR 0017).

## Decisão
- **Logs estruturados em JSON** (formato estruturado nativo do Spring Boot,
  ECS), lidos no painel do Render. Nada de dados financeiros nos logs.
- **Actuator** com probes separadas:
  - `liveness`: não consulta o banco. É o alvo do UptimeRobot e do health
    check do Render;
  - `readiness`: inclui o banco, usada só no smoke test do CI e
    manualmente.
- **UptimeRobot** (Free) chamando o liveness **a cada 5 min**: mantém o
  container acordado e avisa por e-mail se ele cair.
- **Healthchecks.io** (Free) como "dead man's switch": as rotinas diárias
  (ADR 0022) e o backup (ADR 0024) avisam quando terminam; se o aviso não
  chegar no prazo, o dono recebe um e-mail.
- **Sentry** (Developer, gratuito) no backend e no frontend, com
  `beforeSend` filtrando valores financeiros e dados pessoais.

## Consequências
- Se o UptimeRobot parar, o app volta a hibernar: o efeito é lentidão, não
  perda de dado, e o próprio UptimeRobot avisa se o app não responder.
- Logs antigos se perdem rápido; investigação de erro depende do Sentry.
- Healthchecks.io cobre a falha mais silenciosa: a rotina que simplesmente
  não roda.

## Alternativas consideradas
- **Better Stack:** equivalente ao UptimeRobot; ficamos com um só.
- **Stack própria (Grafana/Prometheus):** operação demais para o tamanho.
- **Encaminhar logs para um serviço externo:** útil no SaaS; aqui o Sentry
  cobre os erros.

## Como replicar no SaaS
Igual, mais retenção de logs num serviço externo, métricas de negócio,
alertas por SLO e correlação por requisição/tenant. Com instância paga, o
monitor volta a ser só monitor.
