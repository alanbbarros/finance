# Finance

Aplicacao pessoal para acompanhamento financeiro: lancamentos do mes, cartoes,
dividas, recorrencias, acerto mensal com o pai e planejamento de orcamento.

O frontend (Angular) desenha a visao mensal; o backend (Spring Boot +
PostgreSQL) guarda os dados e executa o motor financeiro: ciclo de fatura do
cartao, materializacao de recorrencias, baixa de consignado e o acerto mensal.
`transactions` e o livro-caixa central — cartoes, dividas e acerto geram
lancamentos nele.

Caminho até produção: [docs/roadmap.md](docs/roadmap.md).

## Stack

- **Frontend:** Angular 21, standalone components, signals; testes com Vitest
- **Backend:** Java 21, Spring Boot 4, Spring Data JPA; testes com JUnit 5, Mockito e Testcontainers
- **Banco:** PostgreSQL 17 no Docker Compose, schema versionado com Flyway
- **Infra local:** Docker Compose para Postgres, API e Web

## Como rodar

**Em 1 comando, com dados fictícios** (precisa de Docker e Node 22+):

```bash
npm install        # uma vez: ferramentas da raiz e hooks do Git
npm run sandbox    # sobe Postgres + app (imagem de produção) isolados e roda o seed
```

| Serviço | URL |
| --- | --- |
| Frontend | <http://localhost:14200> |
| API | <http://localhost:14200/api> |
| Liveness (não consulta o banco; alvo do keep-alive) | <http://localhost:14200/api/actuator/health/liveness> |
| Readiness (inclui o banco) | <http://localhost:14200/api/actuator/health/readiness> |

**Login:** o app exige login com Google (ADR 0008). No sandbox, o "Google" é
um provedor OIDC de mentira (`docker-compose.sandbox.yml`): clique em *Entrar
com Google* e ele entra direto como o dono fictício `dono@sandbox.test`.

O sandbox roda a mesma imagem que vai para produção (`Dockerfile` na raiz):
um processo Spring Boot serve o Angular em `/` e a API em `/api`.

`npm run sandbox:down` derruba e apaga o banco do sandbox. O sandbox é um
projeto Docker separado (`finance-sandbox`), com volume e portas próprios e as
variáveis do `.env.example`: ele nunca toca no seu ambiente de desenvolvimento.

**Ambiente de desenvolvimento** (seu banco local, hot reload):

Antes, uma vez: crie o OAuth client de dev no Google Cloud (tipo *Web
application*, redirect URIs `http://localhost:4200/api/login/oauth2/code/google`
e `http://localhost:8080/api/login/oauth2/code/google`) e preencha
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` e `APP_OWNER_EMAIL` no `.env`. O
`start-dev.ps1` passa essas três variáveis para a API; rodando o `mvn` à mão,
exporte-as antes. O Angular (`npm start`) repassa `/api` para a porta 8080
(`frontend/proxy.conf.json`), então app e API ficam na mesma origem, como em
produção.

```bash
cp .env.example .env
./start-dev.ps1                      # Postgres no Docker + API + Angular
# ou, em partes:
docker compose up postgres           # banco em localhost:5432
cd backend && mvn spring-boot:run    # API em localhost:8080/api
cd frontend && npm install && npm start   # Web em localhost:4200
```

O compose publica as portas só em `127.0.0.1` (ADR 0027): o banco local tem
dados reais e ainda não há login. Para abrir na rede local (ex.: pelo
celular), defina `BIND_ADDRESS=0.0.0.0` no `.env`, de propósito e por pouco
tempo.

### Dados de exemplo (seed)

O sandbox já roda o seed. Para popular outro ambiente com a API no ar:

```bash
API_BASE=http://localhost:8080/api API_SESSION=<cookie SESSION> node scripts/seed-dev.mjs
```

A API exige login: entre no app pelo navegador e copie o valor do cookie
`SESSION` (DevTools > Application > Cookies). No sandbox o seed faz o login
sozinho.

O script é aditivo e idempotente: cria um cartão de exemplo se não houver
nenhum e só semeia dívidas, lançamentos e recorrências se as tabelas
correspondentes estiverem vazias.

## Qualidade: formatação, lint e hooks

| Onde | Ferramenta | Corrigir | Checar |
| --- | --- | --- | --- |
| Backend | Spotless (palantir-java-format) | `mvn spotless:apply` | `mvn verify` |
| Frontend | Prettier | `npm run format` | `npm run format:check` |
| Frontend | ESLint (angular-eslint) | — | `npm run lint` |
| Commits | commitlint (Conventional Commits) | — | hook `commit-msg` |
| Segredos | gitleaks | — | hook `pre-commit` |

Os hooks (lefthook) são instalados pelo `npm install` na raiz e rodam só
sobre os arquivos em stage. O de segredos usa o gitleaks local ou, sem ele,
o Docker: com o Docker Desktop parado e sem gitleaks, o commit é bloqueado
(ADR 0027). Pular só ele, de propósito:
`LEFTHOOK_EXCLUDE=gitleaks git commit ...`. Para `git blame` ignorar os
commits de formatação: `git config blame.ignoreRevsFile .git-blame-ignore-revs`.

## CI

Todo PR roda no GitHub Actions o mesmo que os hooks e mais um pouco:
`backend` (`mvn verify`, com integração em Postgres real), `frontend`
(formato, lint, testes e build), `gitleaks` (histórico inteiro) e
`commitlint` (título do PR). O smoke E2E é opcional (rótulo `e2e` no PR).
Detalhes e o porquê de cada job: [docs/ci.md](docs/ci.md).

## Testes

Os testes existem para garantir uma coisa: **os numeros que aparecem na tela
estao certos**. Eles cobrem o motor financeiro do backend e a camada de
calculo do frontend (as funcoes puras que produzem os valores do dashboard,
orcamento e acerto).

```bash
npm run verify                # raiz: tudo o que o CI vai checar (lint, formato, testes, build)
npm test                      # raiz: frontend (vitest) + backend (mvn test)
cd backend && mvn test        # backend: so unitarios (rapidos)
cd backend && mvn verify      # backend: unitarios + integracao (Postgres real) + Spotless
cd frontend && npm test       # so frontend
cd frontend && npm run test:watch
npm run e2e                   # smoke test Playwright (com o sandbox no ar)
```

Os testes de integracao (`*IT.java`) usam Testcontainers: sobem um Postgres 17
de verdade com as migrations do Flyway, entao precisam do Docker rodando.

| Suite | O que protege |
| --- | --- |
| `CardBillingServiceTest` | Ciclo da fatura: fechamento, vencimento, clamp de fim de mes, soma da fatura |
| `CardPaymentServiceTest` | Pagar fatura: lancamento de caixa, idempotencia, consumo de parcelas |
| `CardControllerTest` | Arredondamento de compra parcelada e parcela presente nas duas faturas |
| `DebtControllerTest` | Pagar/adiantar parcela: evento de caixa, consignado, dividas do acerto, agenda de parcelas |
| `DebtAggregatesTest` | `paidInstallments` e `nextDueDate` derivados das parcelas |
| `PayrollDebtServiceTest` | Consignado: baixa automatica sem evento de caixa |
| `RecurringMaterializationServiceTest` | Materializacao: janela de 90 dias, dia util, parcelas k/n, sem duplicatas |
| `SettlementServiceTest` | Acerto: parcelas - compras + ajuste = Pix unico; desfazer reverte tudo |
| `finance.data.spec.ts` | Somas do dia, saldo acumulado, serie de saldo, resumo do mes, formatacao BRL |
| `projections.spec.ts` | Vencimentos de faturas em aberto |
| `cash-timeline.spec.ts` | Saldo-base e movimentos de caixa da Visao |
| `budget-plan.spec.ts` | Base do mes (renda x compromissos), envelopes por categoria, progresso do mes |
| `debt-insights.spec.ts` | Saldo devedor, economia, custo projetado e selecao das ultimas parcelas |
| `CardInvoiceCashIT` | Fatura x caixa no Postgres real: um unico evento de caixa por fatura paga |
| `RecurringMaterializationIT` | Recorrencias no Postgres real: idempotencia, fim de mes, parcelas |
| `RecurringOccurrenceIT` | Excluir, mover, ajustar ou pagar antes uma ocorrencia nao gera outra no lugar |
| `PayrollDebtIT` | Consignado no Postgres real: baixa sem evento de caixa |
| `SettlementIT` | Acerto no Postgres real: Pix liquido, sem confirmar duas vezes, desfazer |
| `e2e/smoke.spec.ts` | Todas as telas abrem sem erro de JS nem chamada de API falhando |

## Regras financeiras: como a aplicacao trata os numeros

Esta secao e a referencia do que os valores em tela significam. Se um numero
parecer estranho, confira a regra aqui antes de assumir bug.

### Convencoes basicas

- **Sinal:** valor negativo e saida, positivo e entrada. Sempre.
- **Status de lancamento:** `done` (realizado), `scheduled` (agendado),
  `projected` (projecao).
- **Tipo de lancamento:** `regular` (dia a dia), `invoice_payment` (pagamento
  de fatura) e `settlement` (Pix do acerto). Os dois ultimos sao repasses:
  ficam fora de estatisticas de consumo e dos envelopes.
- **Dinheiro do pai:** lancamentos com `thirdParty = true` saem das
  estatisticas pessoais e entram no acerto mensal.
- O backend usa `BigDecimal` para valores; o frontend formata com `fmtBRL`
  (pt-BR, 2 casas).

### Caixa x fatura (a regra mais importante)

Compra no cartao (`cardId` preenchido) **nao e evento de caixa**: o dinheiro
nao sai da conta na data da compra. O caixa so e afetado quando a fatura
fechada e paga — o pagamento gera um lancamento `invoice_payment` negativo,
sem `card_id` (para nao entrar no proprio ciclo).

Consequencias:

- O grafico de saldo e o saldo da conta consideram apenas eventos de caixa
  reais + projecoes.
- Os envelopes do orcamento fazem o contrario: compra no cartao conta na
  **data da compra** (competencia), porque e ali que a decisao de gastar
  aconteceu.

### Ciclo do cartao

- A fatura fecha no `closeDay`. Compra feita **no dia do fechamento entra na
  fatura que fecha** nesse dia; o ciclo seguinte comeca no dia seguinte.
- Fechamento dia 31 em mes curto e ajustado para o ultimo dia do mes.
- Vencimento: se `invoiceDue <= closeDay`, a fatura vence no **mes seguinte**
  ao fechamento; senao, no mesmo mes.
- Valor da fatura = compras negativas do ciclo (em valor absoluto) +
  parcelas previstas para aquele ciclo. Estornos
  (valores positivos no cartao) nao abatem a fatura.
- `bill` e a fatura do ultimo ciclo fechado, `nextBill` e a do ciclo em
  acumulacao e `unpaidInvoices` lista todas as faturas fechadas com saldo a pagar.
- A Visao e a projecao de 30/60/90 dias contam uma compra parcelada em todas as
  faturas ate a ultima parcela, e nao so na fatura aberta.
- A baixa registra o valor pago e as parcelas do ciclo selecionado. Repetir a
  baixa do mesmo ciclo nao gera outro lancamento. Fatura zero marca como paga
  sem criar lancamento.
- Cartoes com historico financeiro preservam o dia de fechamento e vencimento.
  Cartoes vinculados a lancamentos, parcelas, dividas ou recorrencias sao mantidos.
- Na migracao, parcelas antigas sem data passam a compor os ciclos seguintes a
  partir do primeiro em aberto. Para o historico antigo, a data da ultima baixa
  confirma aquele ciclo. Ciclos anteriores a essa baixa ficam sinalizados para
  conferencia com o extrato.

### Compra parcelada e arredondamento

A mensalidade e `total / parcelas` com arredondamento **HALF_UP em 2 casas**.
O residuo de centavos e aceito: R$ 1.000 em 3x vira 3 parcelas de R$ 333,33
(soma R$ 999,99 — um centavo "evapora" por design, nao ha parcela de ajuste).

### Recorrencias

- Regras ativas sao materializadas como lancamentos `scheduled` ate **90 dias
  a frente**, no startup da API e diariamente.
- Dia de vencimento >= 28 que cai em fim de semana **antecipa para sexta**;
  dia maior que o mes e ajustado para o ultimo dia.
- Recorrencias com contador geram rotulos "Parcela k/n" e param na ultima.
- Cada regra gera no maximo um lancamento por mes (ADR 0025). Mover a data de
  uma ocorrencia nao cria outra, e excluir uma ocorrencia pula aquele mes.
- Editar uma regra refaz os agendados futuros, menos os que foram ajustados a
  mao. Pausar ou remover a regra apaga todos os agendados futuros.
- Confirmar uma conta (fora do cartao) antes do vencimento traz a data para
  hoje: e quando o dinheiro se move. Um lancamento da conta nao pode ser
  `done` com data futura.

### Dividas

- O valor recebido (`originalAmount`) fica separado do total contratado das
  parcelas. A aplicacao nao calcula juros: o custo contratado vem da
  quantidade de parcelas multiplicada pelo valor de cada uma.
  A migracao preenche o valor recebido das dividas antigas com o total contratado,
  pois o valor recebido ainda nao era registrado.
- O cadastro gera a agenda completa de parcelas. Se a divida ja comecou
  (`paidInstallments > 0`), as datas sao reconstruidas para tras e para
  frente a partir do proximo vencimento.
- `paidInstallments` e `nextDueDate` sao **derivados das parcelas** (nunca
  editados a mao): `paid` e `advanced` contam como concluidas; o proximo
  vencimento e a primeira parcela pendente.
- Pagar uma parcela gera lancamento de caixa `done` no valor planejado.
- **Adiantamento:** N parcelas viram `advanced`, sempre comecando pela ultima
  parcela pendente e seguindo de tras para frente. O usuario informa o valor
  real cobrado pelo banco; a aplicacao apenas registra um unico lancamento e
  calcula a economia confirmada. O valor fica registrado na primeira parcela
  do grupo e zero nas demais — somar `paidAmount` nunca duplica.
- Saldo devedor = soma das parcelas pendentes. Custo final projetado = valor
  ja pago + saldo devedor. Economia = valor planejado das parcelas antecipadas
  menos o valor real pago nesses adiantamentos.
- Divida **consignada** (`payrollDeducted`): a parcela da baixa sozinha no
  vencimento, **sem evento de caixa** — o valor nunca passa pela conta porque
  o salario registrado ja e liquido. Uma divida nao pode ser consignada e do
  acerto ao mesmo tempo.
- Divida **do acerto** (`settlement`): nao pode ser paga avulsa; so e quitada
  pela confirmacao do acerto mensal.

### Acerto com o pai (`/acerto`)

Um Pix unico por mes que junta tudo:

```text
total = parcelas pendentes do lado dele (vencidas ate o fim do mes)
      - compras dele nos meus cartoes ainda nao acertadas
      + ajuste manual (opcional)
```

- Parcelas vencidas de meses anteriores **acumulam** no proximo acerto.
- A confirmacao cria um unico lancamento `settlement` negativo na categoria
  `familia`, marca as parcelas como pagas e vincula as compras ao acerto.
- So existe **um acerto por mes**; desfazer reverte as parcelas e apaga o Pix.
- Se as compras dele superam as parcelas, nao ha Pix projetado (nada a
  transferir).

### Linha do tempo e calendario

- A Visao usa o saldo consolidado no inicio da data de referencia. Os
  movimentos dessa data ja entram no calculo do saldo.
- O saldo realizado usa os lancamentos de caixa confirmados. Os agendamentos
  e previsoes cadastradas de hoje em diante entram na trajetoria futura. Os atrasados ficam visiveis
  na data original com seu status.
- Faturas em aberto aparecem com o valor das compras registradas e a data de
  vencimento. O pagamento confirmado passa a aparecer na data em que foi feito.
- O Pix de acerto aparece na Visao apos a confirmacao do acerto.

### Orçamento mensal

- O saldo inicial vem do saldo de referência e dos movimentos da conta anteriores ao mês.
- O saldo final projetado soma as entradas, desconta as saídas conhecidas e reserva o valor que ainda cabe nos limites. Gastos registrados que já consumiram o limite reduzem essa reserva.
- Cada limite mostra o gasto livre realizado, o previsto e o valor restante. Recorrências, parcelas de dívida, repasses e saldos importados de faturas ficam fora dos limites.
- A compra no cartão usa o limite na data da compra. A saída da conta segue a data da fatura ou do pagamento registrado.

## Estrutura da Codebase

```text
finance/
  backend/
    src/main/java/com/finance/api/
      budget/       plano de orcamento mensal (envelopes com prioridade)
      card/         cartoes, ciclo de fatura, pagamento, compras parceladas
      category/     categorias gerenciaveis
      debt/         dividas, parcelas, adiantamento, consignado
      recurring/    recorrencias e materializacao de lancamentos
      settlement/   acerto mensal com o pai
      transaction/  lancamentos (livro-caixa)
      common/       erros e excecoes da API
      config/       CORS e configuracoes web
    src/main/resources/db/migration/   V1..V6 (Flyway)
    src/test/java/com/finance/api/     testes do motor financeiro

  frontend/
    src/app/
      pages/        dashboard, orcamento, lancamentos, cartoes, dividas, acerto
      services/     finance-store (signals), calendar, api/ (clients HTTP)
      data/         camada de calculo pura (finance.data, projections, budget-plan)
                    + testes (*.spec.ts)
      shared/       topbar, category manager, diretivas
    vitest.config.ts
```

## API

Todas as rotas usam o prefixo `/api`.

| Recurso | Rotas |
| --- | --- |
| Lancamentos | CRUD em `/transactions`, `POST /transactions/{id}/mark-done` (`{"amount": 2875.40}` opcional, com o sinal do lancamento, troca o previsto pelo valor real) |
| Cartoes | CRUD em `/cards`, `POST /cards/{id}/mark-paid?closeDate=` (paga a fatura selecionada, ou a ultima fechada se a data for omitida), `GET /cards/{id}/invoice?ref=` (fatura por ciclo), `POST /cards/{id}/purchases` (compra parcelada; `date` opcional (`yyyy-MM-dd`) escolhe a fatura da 1ª parcela, sem ela vale hoje) |
| Dividas | CRUD em `/debts`, `GET /debts/{id}/installments`, `POST /debts/{id}/pay-next`, `POST /debts/{id}/installments/{seq}/pay`, `POST /debts/{id}/advance` (adiantamento) |
| Recorrencias | CRUD em `/recurring-transactions` (editar regenera os agendados futuros) |
| Acerto | `GET /settlements`, `GET /settlements/{monthKey}` (preview ou confirmado), `POST /settlements/{monthKey}/confirm`, `DELETE /settlements/{monthKey}` (desfazer) |
| Categorias | CRUD em `/categories` (delete arquiva) |
| Orcamento | `GET /budget-plans`, `GET/PUT/DELETE /budget-plans/{monthKey}` (PUT e upsert) |
| Projecao | `GET /projection?days=` (1 a 366, padrao 30): saldo de hoje, livre ate o proximo salario, projecao da janela (`horizon.overdueIncomes`/`overdueIncomeCount`: entradas atrasadas nao marcadas, dos ultimos 120 dias e nao anteriores ao saldo-base, que a projecao soma como a receber) e `pendingConfirmations` (atrasados nao marcados como feitos: `id`, `kind` = `income`/`payment`, `date`, `label`, `amount` com sinal; marque com `POST /transactions/{id}/mark-done`) |

## O que ainda nao existe

- Autenticacao / multiusuario.
- Juros e amortizacao em dividas (adiantamento registra o valor pago, mas nao
  calcula desconto sozinho).
- Conciliacao bancaria automatica (importacao de CSV e manual, via `imports/`).
- FK de categorias nas demais tabelas (`transactions`, `debts` e `budget_*`
  guardam o slug como texto).
- OpenAPI/Swagger.
