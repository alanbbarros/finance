# 0004. Três ambientes: local, staging e produção

- **Status:** Substituído por [0019](0019-ambientes-local-e-producao.md)
- **Data:** 2026-12-08

## Contexto
Hoje só existe o ambiente local. Uma mudança precisa ser testada num
ambiente igual ao de produção antes de chegar aos dados reais.

## Decisão
| Ambiente | Onde | Banco | Deploy |
|----------|------|-------|--------|
| local | docker compose | Postgres em container, seed fictício | manual |
| staging | Cloud Run | Neon (staging) | automático a cada merge na `main` |
| produção | Cloud Run | Neon (produção) | release + aprovação manual |

Mesma imagem promovida de staging para produção; só a configuração muda
(variáveis de ambiente, 12-factor).

## Consequências
- Cada ambiente tem seu próprio OAuth client, segredos e banco.
- Staging nunca recebe dados reais.

## Alternativas consideradas
- **Só produção:** cada deploy vira um teste em produção.
- **Ambientes efêmeros por PR:** ótimo num time, excessivo para um usuário.

## Como replicar no SaaS
Mesmo desenho. Ambientes por PR passam a valer a pena com mais pessoas
revisando.
