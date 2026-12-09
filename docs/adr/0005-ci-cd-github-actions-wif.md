# 0005. CI/CD no GitHub Actions com Workload Identity Federation

- **Status:** Substituído por [0020](0020-imagens-ghcr-e-deploy-hook.md)
- **Data:** 2026-12-08

## Contexto
O código está no GitHub. O pipeline precisa publicar imagens e fazer deploy no
GCP sem guardar credenciais de longa duração.

## Decisão
- GitHub Actions para CI (PR) e CD (merge e release).
- Autenticação GitHub → GCP por **Workload Identity Federation (WIF)**: o
  workflow troca o token OIDC emitido pelo GitHub por uma credencial GCP de
  curta duração. **Nunca** usar chave JSON de service account.
- O pool de WIF aceita apenas tokens deste repositório (condição em
  `assertion.repository`) e, para produção, apenas do environment
  `production`.

## Consequências
- Não existe chave para vazar nem para rotacionar.
- Configuração inicial mais trabalhosa (pool, provider, binding), feita por
  script em `infra/`.

## Alternativas consideradas
- **Chave JSON em secret do GitHub:** simples, mas é uma credencial
  permanente; se vazar, dá acesso até alguém revogar.
- **Cloud Build:** acopla o CI ao GCP; o GitHub Actions já roda os testes.

## Como replicar no SaaS
Igual. A condição de WIF por repositório e por environment é o que impede que
outro repositório ou uma branch qualquer faça deploy em produção.
