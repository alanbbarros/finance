# 0002. Hospedagem no Cloud Run, um container só

- **Status:** Substituído por [0017](0017-hospedagem-render.md)
- **Data:** 2026-12-08

## Contexto
O app é Spring Boot (API) + Angular (SPA) e roda hoje em três containers
locais (Postgres, API, nginx). A meta de custo é R$ 0, com uso esporádico por
um único usuário no Brasil.

## Decisão
- Google Cloud Run na região `southamerica-east1` (São Paulo).
- Escala de **0 a 1** instância: sem tráfego, nada roda e nada é cobrado.
- **Um único container**: o Spring Boot serve o build do Angular. Front e API
  ficam na mesma origem, o que simplifica cookies, CSRF e elimina CORS em
  produção. O nginx fica apenas no ambiente de dev, se for útil.

## Consequências
- Cold start: a primeira requisição após um período ocioso sobe a JVM. Será
  mitigado com ajuste da JVM e, se valer a pena, CDS/AOT (Fase 2).
- `max 1` limita o custo e evita concorrência entre instâncias nas rotinas
  diárias, mas não há redundância. Aceitável para uso pessoal.
- O Cloud Run exige cartão no projeto GCP e cobra o que passar da cota
  gratuita: por isso o alerta de orçamento (Fase 5).
- Os limites gratuitos precisam ser conferidos na fonte oficial antes de criar
  os recursos (foram levantados em dez/2026 em fontes de terceiros).

## Alternativas consideradas
- **Render:** o Postgres gratuito expira em 30 dias. Descartado.
- **Oracle Cloud Always Free:** VM gratuita generosa, mas exige operar o
  servidor (SO, patches, TLS). Fica como **plano B**.
- **Dois serviços (front em CDN + API):** melhor para escala, mas cria
  cross-origin, CORS e cookies `SameSite=None`. Complexidade sem ganho aqui.

## Como replicar no SaaS
O mesmo modelo funciona no início. Com tráfego real: `min-instances=1` em
produção (sem cold start, com custo), `max` maior e rotinas que tolerem várias
instâncias (lock ou fila).
