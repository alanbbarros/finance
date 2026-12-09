# 0026. Migrations compatíveis com a versão anterior e rollback verificável

- **Status:** Aceito
- **Data:** 2026-12-09
- **Complementa:** [0019](0019-ambientes-local-e-producao.md) e
  [0020](0020-imagens-ghcr-e-deploy-hook.md) (rollback e plano B)

## Contexto
Os ADRs 0019 e 0020 tratam o rollback como "voltar para a imagem
anterior". Mas o banco não volta junto: o Neon continua com as migrations
da versão nova. O Flyway deixa a imagem antiga subir (migrations
desconhecidas e já aplicadas são ignoradas, padrão `*:future`), então o
problema não aparece na subida, e sim na primeira gravação. Exemplo do
próprio projeto: a V5 tornou `debts.original_amount` obrigatório e sem
valor padrão; uma versão anterior que cadastrasse dívida sem essa coluna
receberia erro do Postgres.

O ADR 0020 também tem um plano B: se o Render Free não aceitar deploy de
imagem pronta, ele faz o build do `Dockerfile` a partir da tag. Isso gera
outra imagem, e o ADR 0019 exige publicar exatamente a que passou no smoke
test.

## Decisão
- **Expand/contract.** Toda migration é compatível com a versão anterior do
  app por pelo menos uma release:
  - *expand* (release N): só acrescenta (coluna nula ou com default, tabela
    nova, índice); o app novo passa a usar;
  - *contract* (release N+1 ou depois): remove ou aperta (`NOT NULL` sem
    default, drop, rename), quando nenhuma versão em uso depende do formato
    antigo.
- **Ensaio de rollback** junto com o ensaio de migration no branch do Neon
  (ADR 0018), em toda release que muda o schema: aplicar as migrations novas,
  subir a **imagem anterior** contra esse banco e fazer uma gravação real
  (criar e apagar um lançamento). Se falhar, a migration não está pronta.
- **Exceção declarada antes.** Se uma mudança não puder ser compatível, a
  release descreve antes do deploy como voltar (restauração do Neon ou do
  backup, e o que acontece com o que foi gravado depois), e o dono aprova.
- **Plano B com verificação equivalente.** Se o deploy for por build no
  Render, a imagem testada no CI deixa de ser a publicada. Então:
  - o E2E com seed fictício continua rodando no CI sobre o mesmo commit;
  - depois do deploy, um **smoke test só de leitura** roda contra o serviço
    publicado: liveness, readiness, a página inicial carrega e a versão
    exposta é a da tag;
  - se o smoke test falhar, rollback para o deploy anterior.

## Consequências
- Rollback de imagem passa a ser seguro por construção, não por sorte.
- Mudanças que apertam o schema custam duas releases.
- O ensaio de migration fica um pouco maior (subir a imagem anterior).
- No plano B, a garantia "é exatamente a imagem testada" vira "é o mesmo
  commit, e o publicado passou num smoke test". Mais fraca, mas verificada.

## Alternativas consideradas
- **Testar o rollback só quando precisar:** é exatamente quando não há
  tempo para descobrir que ele quebra.
- **Down migrations (desfazer o schema):** o Flyway Community não tem, e
  desfazer schema com dados novos costuma perder dado.
- **Remover a exigência de imagem idêntica no plano B:** deixaria a release
  publicada sem nenhuma verificação.

## Como replicar no SaaS
Igual, e mais importante: com várias instâncias, versão nova e antiga rodam
ao mesmo tempo durante o deploy, então expand/contract deixa de ser só para
rollback.
