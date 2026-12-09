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
