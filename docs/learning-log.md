# Learning log

Ao fim de cada fase: o que aprendi, armadilhas e como replicar no SaaS.

## Fase 0: preparação (2026-12-08)
- ADRs: registram o **porquê**; o código já registra o quê. Um por decisão,
  imutáveis, substituídos por novos quando a decisão muda.
- Varredura de segredos (gitleaks via Docker) no histórico inteiro, não só
  no estado atual: um segredo apagado num commit continua no histórico.
- Armadilha 1: o `.gitignore` não tinha a pasta de extratos importados, e
  arquivos reais entraram no histórico. Ignorar depois não apaga o que já foi
  commitado.
- Armadilha 2: dados pessoais também apareciam em lugares inesperados, como
  fixtures de teste com valores reais de contracheque e comentários de código.
  Varra o histórico por **conteúdo** (valores, nomes), não só por nome de
  arquivo.
- Armadilha 3: o GitHub guarda as refs de PR (`refs/pull/N/head`) para sempre.
  Reescrever o histórico não limpa essas refs; só um repositório novo limpa.
- Armadilha 4: no plano Free, repositório privado não tem proteção de branch,
  Environments nem CodeQL. Conferir o plano **antes** de desenhar o CI/CD.
- Decisão: publicar uma foto limpa do código, e não o histórico reescrito.
  Reescrever só remove o que a varredura achou; a foto publica só o que foi
  revisado.
- Para o SaaS: `.gitignore` com pastas de dados no primeiro commit, gitleaks
  no pre-commit e no CI desde o dia 1, fixtures sempre fictícios e orçamento
  do plano do GitHub.

## Fase 1: base do repositório (2026-12-08)
- Formatação automática no primeiro dia: aplicar depois gera um commit
  gigante. Com merge por squash, o PR inteiro vira um commit só; por isso a
  formatação veio num PR próprio, cujo commit entra no
  `.git-blame-ignore-revs`.
- Lint em código existente: corrigir o que é seguro, rebaixar o resto a
  aviso com **catraca** (`--max-warnings`), e nunca deixar o número subir.
- Armadilha: Testcontainers 1.20 não conversa com Docker Engine 29; a
  versão gerenciada pelo Spring Boot 4 (2.x) resolve. Prefira sempre a versão
  do BOM a fixar versão na mão.
- Armadilha: o lefthook casa o `glob` antes de aplicar `root`. Teste o hook
  com um erro de propósito: um hook que nunca falha não protege nada.
- Unitário (`mvn test`) separado de integração (`*IT`, `mvn verify`): feedback
  rápido no dia a dia, Postgres real antes do merge.
- Ambiente de exemplo isolado (projeto Docker, volume e portas próprios): os
  dados reais do dev nunca se misturam com o seed fictício nem com o E2E.
- Tipo do commit importa: ferramenta de dev é `chore`/`build`, não `feat`,
  senão vira "novidade" no changelog e sobe a versão.

## Mudança de rota: custo zero sem cartão (2026-12-08)
- Armadilha: "plano gratuito" não quer dizer "sem custo de entrada". O
  Google Cloud pediu pré-pagamento (~R$ 170) para pessoa física, que só volta
  ao encerrar a conta de faturamento. Conferir o **cadastro**, não só a
  tabela de preços, antes de fechar o ADR.
- Regra nova (ADR 0016): nenhum serviço com cartão. Sem cartão, o pior caso
  de um erro é o serviço suspenso, nunca uma fatura.
- Limite gratuito é por conta, não por serviço: as 750 h do Render são do
  workspace. Isso decidiu sozinho que não haveria staging.
- Banco serverless só desliga sem conexões: pool do Hikari com
  `minimumIdle=0` e nenhuma tarefa periódica no banco (cuidado com a limpeza
  do Spring Session, que roda a cada minuto por padrão). Senão o "app sempre
  acordado" esgota a cota do Neon em semanas.
- O que se perde ao sair de uma nuvem com IAM: federação OIDC (sem segredo
  permanente) e cofre com permissão por segredo. Em PaaS, o deploy hook com
  escopo mínimo e aprovação manual é a alternativa.
- Para o SaaS: decidir o fornecedor só depois de criar a conta de teste e
  ver o que o cadastro exige.

## Fase 4: CI (2026-12-09)
- O check obrigatório é o **nome do job**. Renomear um job ou pôr `paths:`
  num workflow obrigatório trava todo merge em "Expected"; por isso o
  `setup-repo.sh` confere que os workflows existem antes de exigir os checks.
- O que o `GITHUB_TOKEN` cria não dispara workflows. Com checks obrigatórios,
  o PR de release do release-please ficaria preso; o token de um GitHub App
  (1 hora, um repositório) resolve sem PAT.
- Ação fixada por **SHA**, não por tag: tags do `trivy-action` foram
  reapontadas para código malicioso em 2026. O Dependabot atualiza o SHA.
- Armadilha: o Dependabot não aceita âncoras YAML no `dependabot.yml`; o
  próprio PR mostra o erro num check de validação.
- Armadilha: prefixo `build(deps)` em dependência de runtime faz a correção
  de segurança ficar parada na `main` (release-please não gera versão). Runtime
  usa `fix(deps)`; dev-dependency, `build(deps-dev)`.
- Scanner novo num repositório antigo acha dívida antiga (CVEs no Angular e no
  driver do Postgres, container como root). Ele entra como check obrigatório
  só depois da limpeza, senão todo PR paga por um problema que não causou.
- O smoke E2E com build Docker leva ~4 min contra ~1,5 min do resto: ficou
  opcional (rótulo `e2e`) até rodar contra a imagem publicada (Fase 6).
- Para o SaaS: CI, CodeQL, Dependabot agrupado e checks obrigatórios no
  primeiro PR, quando ainda não há dívida para limpar.
