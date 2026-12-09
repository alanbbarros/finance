# 0001. Registrar decisões em ADRs

- **Status:** Aceito
- **Data:** 2026-12-08

## Contexto
O Finance vai para produção e serve de laboratório para o próximo SaaS. As
decisões de infraestrutura precisam ser replicáveis e justificadas, não só
implementadas.

## Decisão
Registrar cada decisão de arquitetura em um arquivo Markdown em `docs/adr/`,
numerado e imutável (formato de Michael Nygard, com uma seção extra
"Como replicar no SaaS"). Mudanças de rumo geram um ADR novo que substitui o
anterior.

## Consequências
- Toda decisão relevante entra por PR junto com o código que a implementa.
- Custo baixo: um arquivo curto por decisão.

## Alternativas consideradas
- Wiki do GitHub: fica fora do PR e do histórico do código.
- Só o README: mistura "como usar" com "por que é assim".

## Como replicar no SaaS
Copiar a pasta e o template no primeiro commit do repositório novo.
