# 0019. Ambientes: local, sandbox e produção, sem staging

- **Status:** Aceito
- **Data:** 2026-12-08
- **Substitui:** [0004](0004-ambientes.md)

## Contexto
O ADR 0004 previa staging e produção na nuvem. No Render Free as 750 horas
são do workspace (ADR 0017): produção sempre acordada consome 744 h, e um
staging ligado poderia suspender a produção no fim do mês.

## Decisão
| Ambiente | Onde | Banco | Deploy |
|----------|------|-------|--------|
| local (dev) | docker compose | Postgres local com os dados do dono | manual |
| sandbox | docker compose isolado (`npm run sandbox`) | Postgres com seed fictício | manual / CI |
| produção | Render Free | Neon (produção) | release + aprovação manual |

O que substitui o staging:
- **No CI, a imagem que vai para produção sobe com o seed fictício** e roda o
  smoke test E2E (Playwright), com os mesmos limites de 0,1 CPU e 512 MB.
  O que vai para produção é exatamente essa imagem (12-factor: só a
  configuração muda).
- **Migrations ensaiadas num branch do Neon** criado a partir da produção
  antes da release que muda o schema (ADR 0018).
- **Rollback** pelo Render (voltar para o deploy anterior) ou fazendo deploy
  da tag anterior da imagem (ADR 0020).

## Consequências
- Não há onde testar a integração real com o Google OAuth fora da produção.
  O login é validado localmente com o OAuth client de dev.
- Cada release precisa de aprovação manual no environment `production` do
  GitHub.

## Alternativas consideradas
- **Staging no mesmo workspace, hibernando:** as horas de uso dele saem da
  mesma cota da produção. Arriscado e sem ganho real para um usuário só.
- **Segundo workspace só para staging:** contorna o limite da cota, mas fica
  numa zona cinzenta dos termos do plano gratuito. Descartado.

## Como replicar no SaaS
Com instância paga, o staging volta como no ADR 0004 (mesma imagem
promovida, banco próprio). O smoke test com a imagem final no CI continua
valendo mesmo com staging.

## Revisões (2026-12-09)
- **Rollback:** voltar a imagem não volta o banco. A condição para o
  rollback ser seguro (migrations expand/contract e ensaio com a imagem
  anterior) e o critério de verificação do plano B estão no ADR
  [0026](0026-migrations-compativeis-e-rollback.md).
- **Ambiente local:** o compose publicava as portas em todas as interfaces,
  com os dados reais do dono. Desde o ADR
  [0027](0027-ambiente-local-fechado.md) elas ficam no loopback
  (`127.0.0.1`); a rede local só com `BIND_ADDRESS` no `.env`.
