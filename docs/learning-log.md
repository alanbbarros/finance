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
  formatação precisa de um PR **só dela** para o commit entrar no
  `.git-blame-ignore-revs`. Armadilha (corrigida em 2026-12-09): o PR #2
  misturou formatação com scripts novos; ignorado pelo blame, ele escondia de
  onde vinha a regra de lint. Commit misto não entra no arquivo.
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
- Banco serverless só desliga sem **atividade**: o que o mantém ligado são
  consultas periódicas (inclusive validação e keepalive do pool), não uma
  conexão ociosa. Pool do Hikari com `minimumIdle=0` e nenhuma tarefa
  periódica no banco (cuidado com a limpeza do Spring Session, que roda a
  cada minuto por padrão). Senão o "app sempre acordado" esgota a cota do
  Neon em semanas. (Corrigido em 2026-12-09; ver errata do ADR 0018.)
- O que se perde ao sair de uma nuvem com IAM: federação OIDC (sem segredo
  permanente) e cofre com permissão por segredo. Em PaaS, o deploy hook com
  escopo mínimo e aprovação manual é a alternativa.
- Para o SaaS: decidir o fornecedor só depois de criar a conta de teste e
  ver o que o cadastro exige.

## Fase 2: perfil de produção e health checks (2026-12-09)
- Perfil `prod` só com o que muda entre ambientes. A URL do banco não tem
  valor padrão ali: sem a variável, o app não sobe. É melhor falhar na
  subida do que conectar no lugar errado.
- Liveness e readiness são perguntas diferentes. Liveness ("o processo está
  vivo?") é chamada a cada 5 min e não pode tocar no banco. Readiness ("consigo
  atender?") inclui o banco e é usada no smoke test. Um teste de integração
  garante que o `db` nunca entra no liveness.
- Logs em JSON (ECS, nativo do Spring Boot 4) só em produção: no dev, o texto
  é mais fácil de ler; no painel do Render, o JSON dá para filtrar por campo.
- Atrás de proxy HTTPS (Render), `forward-headers-strategy: framework` faz o
  app enxergar `https://`. Sem isso, redirects e o login OIDC saem errados.
- CORS só fora de produção: com o Spring servindo o Angular, tudo é mesma
  origem, e liberar origens em prod só aumenta a superfície de ataque.

## Fase 2: fuso horário e relógio injetado (2026-12-09)
- O servidor do Render roda em UTC. Entre 21h e 0h de Brasília, o UTC já
  está no dia seguinte: com `LocalDate.now()`, a parcela de amanhã daria
  baixa hoje à noite. "Hoje" passa a vir de um `Clock` fixo em
  `America/Sao_Paulo`, e os `@Scheduled` declaram `zone` explicitamente.
- `Clock` injetado deixa testar 23h59 e 00h01 sem mexer no relógio da máquina
  (e acabou com um teste que dependia do dia em que rodava).
- `LocalDate` → coluna `date` não sofre conversão de fuso no driver do
  Postgres: um teste grava com a JVM em +14h e -11h e confere a data.
  Por isso não foi preciso `hibernate.jdbc.time_zone`.
- Fixar o fuso da JVM e do container (`-Duser.timezone`, `TZ`) fica para o
  PR da imagem; com o `Clock`, isso só afeta logs e datas de auditoria.

## Fase 2: idempotência no banco (2026-12-09)
- "Confere antes de inserir" no código não basta: duas execuções ao mesmo
  tempo (subida + cron) passam juntas pela checagem. Quem vê as duas é o
  banco, então a regra vira `UNIQUE (recurring_id, date)`.
- Constraint nova em tabela com dados exige tratar o que já existe na mesma
  migration. Regra: nunca apagar dinheiro registrado. Previsão repetida sai;
  pagamento duplicado só é desvinculado da recorrência.
- Migration testada de verdade: banco parado na versão anterior, duplicatas
  de cada tipo inseridas, migra e confere. É o mesmo ensaio que o branch do
  Neon fará com os dados reais antes da release (ADR 0018).

## Fase 2: imagem única e JVM para 512 MB / 0,1 CPU (2026-12-09)
- Um processo serve API (`/api`) e Angular (`/`): mesma origem, sem CORS,
  sem nginx e um serviço só no Render (as 750 h são do workspace).
- SPA atrás do Spring: rota do Angular devolve `index.html`; `/api/...` e
  arquivo inexistente devolvem 404, senão um endpoint errado vira página
  HTML e o erro some. `index.html` sem cache; bundles com hash, 1 ano.
- `.dockerignore` por lista de permissão: tudo fica de fora, menos o que o
  build precisa. Lista de exclusão esquece pasta nova (`imports/` com dados
  reais, worktrees, `.env`).
- Medir antes de ajustar, com o limite real (`--cpus=0.1 --memory=512m`):
  subida 151 s → 55 s e memória 273 MB → 204 MB com Serial GC, heap em %
  do container, pilha menor, só C1 e cache CDS. O CDS sozinho é o que mais
  encurta a subida: a JVM deixa de carregar e verificar milhares de classes.
- Treino do CDS no build sem banco: subir só até o refresh do contexto
  (`spring.context.exit=onRefresh`) com Flyway desligado e o Hibernate sem
  consultar metadados do JDBC.
- Com 0,1 CPU, paralelismo atrapalha: o E2E com 7 navegadores estoura
  timeout; com 1 passa em 18 s. Mesmo raciocínio para 20 threads no Tomcat.
- Para o SaaS: o plano gratuito define a arquitetura (um serviço, sem
  staging, JVM enxuta). Com orçamento, o primeiro dinheiro vai para CPU.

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

## Fase 3: login Google no padrão BFF (2026-12-09)
- BFF = o navegador nunca vê token. O Spring faz o fluxo OIDC e devolve só um
  cookie `HttpOnly`; o Angular pergunta `/api/me` e, com 401, mostra a tela de
  login. API responde 401 (nunca redirect): quem decide a tela é o frontend.
- Tudo do backend sob `/api`, inclusive os endpoints do OAuth
  (`/api/oauth2/authorization/google`, `/api/login/oauth2/code/google`): um
  único proxy no `ng serve` e mesma origem em dev e em produção, sem CORS.
- Armadilha: o CSRF "modo SPA" do Spring Security 7 (`csrf.spa()`) não grava o
  cookie `XSRF-TOKEN` sozinho, porque o token é carregado sob demanda. Sem um
  filtro que leia o token, o primeiro POST do Angular leva 403.
- Armadilha de teste: o `csrf()` do spring-security-test troca o repositório
  de tokens do MockMvc e mascara a falta do cookie; o teste do cookie roda
  contra o servidor real.
- Sessão no Postgres (Spring Session JDBC, tabelas pelo Flyway) com a limpeza
  de cada minuto desligada (`cleanup-cron: "-"`), para não acordar o Neon
  (ADR 0018). Sessão expirada já é recusada na leitura; apagar as linhas é só
  arrumação, e vai para uma rotina diária.
- A rotina diária (`SessionCleanupJob`, 00:20 de Brasília e na subida) é um
  `DELETE ... WHERE expiry_time < ?` próprio com o `Clock` injetado, e não o
  `cleanUpExpiredSessions()` do Spring Session, que lê o relógio do sistema e
  não deixa o teste fixar o instante. O schema é nosso (V10), então o SQL não
  fica preso a detalhe interno; os atributos saem pelo `ON DELETE CASCADE`.
- CSRF ligado em todas as cadeias do Spring Security, inclusive a dos arquivos
  estáticos: ela só aceita GET/HEAD, então o CSRF não age ali (token carregado
  sob demanda, nada gravado) e um POST para um `.js` cai na cadeia principal e
  leva 403. `csrf.disable()` "porque é só leitura" é o que o CodeQL aponta
  (`java/spring-disabled-csrf-protection`), e com razão: a cadeia aceitaria
  escrita sem token se alguém mudasse o matcher.
- Armadilha: o `/` vira um forward interno para o `index.html`, e o Spring
  Security roda de novo no forward. Com a cadeia dos estáticos (sem sessão)
  pegando o forward, o usuário logado parecia um login novo e o id da sessão
  era trocado a cada `/`. O `curl` recebia o cookie novo e seguia logado; o
  Chromium não recebia, ficava com o id antigo e caía deslogado logo após o
  login. Só o E2E no navegador pegou. A cadeia dos estáticos agora
  só vale para pedidos diretos (`DispatcherType.REQUEST`).
- Teste de CSRF que vale: além do `csrf()` do spring-security-test, um teste
  contra o servidor real que lê o cookie `XSRF-TOKEN` e devolve o valor cru em
  `X-XSRF-TOKEN`, como o Angular faz; e o E2E grava e apaga pela tela. Feito
  no MockMvc, esse teste quebrou conforme a ordem: o `csrf()` altera o
  `CsrfFilter`, que é o mesmo para todos os testes do contexto.
  Sem login, o CSRF vem antes da autorização: 401 = passou pelo CSRF, 403 =
  barrado.
- Script que decide pela URL (ex.: "é o Google?"): comparar a origem com
  `new URL()`, nunca `hostname.endsWith('google.com')`, que aceita
  `evilgoogle.com` (CodeQL `js/incomplete-url-substring-sanitization`).
- Allowlist falha fechada: sem `APP_OWNER_EMAIL`, ninguém entra; e-mail só
  conta se o Google disser que é verificado.
- E2E sem Google: um provedor OIDC de mentira no compose do sandbox testa o
  fluxo inteiro (redirect, code, token, validação do `id_token`) sem conta
  real e sem backdoor na imagem.
- Para o SaaS: o BFF continua; a allowlist vira cadastro de usuários e
  tenants.
