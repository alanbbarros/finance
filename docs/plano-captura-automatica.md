# Plano: captura automática de lançamentos (Apple Pay e WhatsApp)

- **Status:** planejamento. O go-live (Fase 7 do [roadmap](roadmap.md))
  terminou em 2026-12-10; os pré-requisitos da data da compra parcelada (#77)
  e da projeção no backend (#78) estão em PR. O resto começa quando as
  perguntas do §11 forem respondidas.
- **Data:** 2026-12-10
- **Decisões:** ADRs [0028](adr/0028-captura-com-caixa-de-entrada.md) a
  [0032](adr/0032-bot-nucleo-independente-do-canal.md), todos "Proposto".

## 1. Objetivo

Hoje todo lançamento é digitado à mão. Na prática, ~95% das compras são
Apple Pay por aproximação (crédito ou débito) e o resto é Pix.

1. **Apple Pay:** a compra entra sozinha, normalmente segundos depois do
   toque, sem abrir o Finance.
2. **Pix e o que escapar:** entra por uma mensagem de WhatsApp para o número
   do Finance (`pix 45,90 almoço`).
3. **WhatsApp como interface:** com o tempo, o bot vira o jeito principal de
   falar com o Finance: registrar, corrigir, consultar e, mais tarde, com IA.

Fora de escopo agora: multiusuário, Open Finance, notificações proativas
pagas, IA (fica para a Fase E, com ADR de custo).

## 2. Visão geral

```text
 iPhone: toque Apple Pay
   └─ Atalhos, automação "Transação" ── POST /api/capture/apple-pay ──┐
                                        (Bearer: token pessoal)       │
 WhatsApp: você manda "pix 45,90 almoço"                              │
   └─ Meta Cloud API ── POST /api/webhooks/whatsapp ── núcleo do bot ─┤
                        (assinatura HMAC + allowlist)                 │
                                                                      ▼
                     CaptureService: grava o evento bruto (idempotência)
                       → resolve cartão/conta → casa com o que já existe
                       → aplica regra de comerciante → cria o lançamento
                                                                      │
 Resposta: notificação do Atalho · mensagem no WhatsApp · "A revisar" no app
```

Os dois canais terminam no **mesmo serviço de captura** (ADR 0028). O bot
tem um núcleo que não sabe que é WhatsApp (ADR 0032): o canal só traduz
mensagem de entrada e resposta de saída.

## 3. Canal 1: Apple Pay pelo app Atalhos (ADR 0030)

### Como funciona

- O app Atalhos tem uma automação pessoal com gatilho **Transação** (aba
  Automação → Carteira), desde o iOS 17. Você escolhe os cartões e marca
  **Executar Imediatamente**.
- A cada toque, o atalho recebe **valor, estabelecimento e cartão**. A data
  não vem no gatilho: o atalho usa a hora em que roda.
- O atalho monta um JSON e chama o Finance com a ação de requisição HTTP
  (*Get Contents of URL*; o nome em português muda conforme a versão do
  iOS):

  ```json
  {
    "id": "UUID gerado no atalho",
    "amount": "R$ 32,50",
    "merchant": "PADARIA SAO JOSE",
    "card": "Nubank",
    "occurredAt": "2026-12-10T12:31:05-03:00"
  }
  ```

- O Finance responde com um resumo e o atalho mostra uma notificação:
  `✓ R$ 32,50 · Padaria São José · Alimentação`.
- Se a chamada falhar, a notificação diz `Não registrado: mande pelo
  WhatsApp`.

### Limitações conhecidas

Vêm de relatos de desenvolvedores e de apps que usam o gatilho, não de
documentação da Apple. Conferir na prática na Fase B.

- Só dispara em **pagamento por aproximação no iPhone, em loja**. Não
  dispara em compra online ou dentro de apps, nem pelo Apple Watch ou Mac.
- Às vezes falha ou atrasa (o gatilho espera a notificação da Carteira, que
  depende do emissor). Se atrasar e passar da meia-noite, a data sai errada.
- Dispara no toque: um pagamento recusado depois também chega.
- Testar o atalho dentro do app Atalhos manda os campos vazios; o teste real
  é uma compra.
- Depende do Finance estar acordado. Se o keep-alive falhar (ADR 0023), a
  subida do Render leva cerca de 1 minuto e o atalho pode desistir antes.

Por isso: o lançamento entra **marcado "a revisar"**, a deduplicação não
confia só no `id` (ver abaixo), e a Fase F (conciliação com a fatura) pega o
que escapou.

### Duplicatas

O `id` é gerado a cada execução do atalho. Ele protege contra o mesmo envio
repetido, mas não contra o gatilho rodar duas vezes para o mesmo toque (cada
execução gera um UUID novo). Por isso o servidor também calcula uma
**impressão digital** (cartão + valor + estabelecimento + minuto) e, se ela
já existir, marca o novo lançamento como **possível duplicata** "a revisar".
Não descarta: duas compras iguais no mesmo minuto existem (dois cafés).

O mesmo vale entre canais: o atalho pode estourar o tempo depois de o
servidor já ter gravado, e você manda a mesma compra pelo WhatsApp. A
captura procura um lançamento igual de outro canal nos últimos minutos.

### Fila no iPhone (melhoria opcional da Fase B)

Sem internet na hora do toque (metrô, subsolo), a compra se perde. O atalho
pode, em caso de erro, anexar o JSON num arquivo do iCloud Drive, e uma
segunda automação (ex.: todo dia às 22 h) reenvia o que estiver pendente.
O servidor já trata reenvio, então não há risco de duplicar.

### Crédito, débito e parcelas

- **Mapeamento de cartões:** o nome que aparece na Carteira (`Nubank`,
  `Nubank Débito`...) aponta para um cartão do Finance (crédito: vai para a
  fatura) ou para a conta (débito: mexe no saldo). Configurado numa tela de
  Integrações. Nome desconhecido entra na conta, "a revisar".
- **Parcelas:** o toque não informa parcelamento, então entra à vista. No
  Finance, compra parcelada **não é uma transaction**: é uma `CardInstallment`
  criada por `POST /cards/{id}/purchases`, que hoje sempre usa a data de
  hoje. Converter ("parcelar em 6x") é apagar o lançamento à vista e criar a
  compra parcelada **com a data original**, o que exige esse endpoint aceitar
  data (pré-requisito da Fase A).
- **Data:** `occurredAt` vem com fuso; o servidor converte para
  America/Sao_Paulo (ADR 0009). Normalmente sai a data certa (o CSV do
  Nubank vem com +1 dia) e, de quebra, a hora.
- **Valor:** o iOS formata moeda com espaço não separável (`R$ 32,50`
  com U+00A0); o parser aceita os dois espaços.

### Autenticação

O atalho não tem navegador nem cookie: usa um **token pessoal de API**
(ADR 0029), gerado na tela de Integrações, exibido uma vez, guardado só como
hash no banco e com escopo "só criar lançamento".

## 4. Canal 2: WhatsApp (ADR 0031)

### Por que a API oficial

A **WhatsApp Cloud API** da Meta é o caminho que um SaaS usa: webhook
assinado, número verificado, sem risco de banimento. As bibliotecas não
oficiais (que imitam o WhatsApp Web) violam os termos, derrubam o número e
exigem um processo sempre ligado, o que não cabe no Render Free.

### Fluxo de uma mensagem

1. Você manda mensagem para o número do Finance.
2. A Meta chama `POST /api/webhooks/whatsapp`.
3. O Finance confere a assinatura `X-Hub-Signature-256` (HMAC-SHA256 dos
   **bytes crus** do corpo com o app secret, antes de desserializar). Sem
   assinatura válida: 401.
4. Só aceita mensagens **suas** (ver "Quem é você para o bot"). Outro
   remetente: ignorado, sem resposta (não gasta franquia nem revela o bot).
5. Grava o evento bruto e responde **200 na hora**. Processa logo em seguida
   (a Meta reenvia se não receber 200; o id da mensagem evita duplicar).
6. Responde pela API de mensagens, com texto e botões, sempre para o
   identificador que veio no webhook.

Eventos de status (entregue, lido) chegam no mesmo webhook: 200 **sem tocar
no banco**, para não acordar o Neon à toa (ADR 0018).

### Quem é você para o bot

Comparar o telefone com uma variável de ambiente não basta:

- **Nono dígito:** números brasileiros antigos costumam ter o `wa_id` **sem
  o 9** (`55 11 8765-4321` em vez de `55 11 98765-4321`). Montar o número a
  partir da configuração e mandar para ele pode não entregar.
- **Usernames e BSUID:** a Meta passou a pôr em todo webhook de mensagem um
  `user_id` (BSUID), identificador seu **por portfólio**. Quem adota username
  no WhatsApp pode deixar de mandar o telefone no webhook.

Então: `APP_OWNER_WHATSAPP` (seu número, com ou sem o 9) serve só para o
**primeiro vínculo**. Na primeira mensagem que bater, o Finance grava o
`user_id` e o `wa_id` que chegaram (`whatsapp_contact`), passa a reconhecer
você pelo `user_id` e responde para o `wa_id` gravado. A tela de Integrações
mostra o vínculo e permite refazer.

### Custo: o que a Meta cobra

Conferido na página oficial de preços da Meta em 2026-12-10:

- **Desde 1º/10/2026**, cada número tem **1.000 mensagens de atendimento
  grátis por mês** (respostas dentro da janela de 24 h aberta pela mensagem
  do cliente). Da 1.001ª em diante, cobra.
- **Sem forma de pagamento cadastrada**, a Meta entrega até a franquia e
  **para de entregar** depois. Ou seja: sem cartão (ADR 0016), o pior caso é
  o bot ficar mudo até o mês virar, nunca uma cobrança.
- Mensagens iniciadas pela empresa fora da janela (templates) são pagas e
  exigem forma de pagamento.

Regras que saem disso:

- O bot **só responde**; nunca puxa conversa fora da janela.
- **Uma resposta por mensagem recebida** (não quebrar em várias).
- Contador mensal no banco: aviso ao passar de 800, silêncio em 1.000.
- Uso pessoal fica muito abaixo disso (10 mensagens por dia = 300 por mês).

### Número do Finance

O número do bot não pode ser o seu (você é quem manda as mensagens). Opções:

| Opção | Custo | Prós | Contras |
| --- | --- | --- | --- |
| **Chip pré-pago novo** (recomendado) | compra única + recarga periódica | número brasileiro e estável | a linha precisa ficar ativa; se a operadora cancelar e repassar o número, outra pessoa pode tentar registrá-lo no WhatsApp (o PIN de duas etapas, exigido no registro da Cloud API, dificulta) |
| Número de teste da Meta | 0 | pronto em minutos | número dos EUA, só para até 5 destinatários cadastrados |

- A recarga é um **custo recorrente pequeno, sem cartão**. Pelo ADR 0016,
  qualquer gasto precisa de decisão registrada: entra no ADR 0031.
- **Nome de exibição:** "Finance" sozinho tende a ser recusado pela Meta por
  ser genérico. Para uso pessoal não importa: a recusa não impede o envio
  (aparece o número) e você salva o contato com o nome que quiser.
- **Dev e produção:** número de teste no ambiente de dev e número próprio em
  produção, como os dois OAuth clients do Google (ADR 0008/0019). A Meta
  permite trocar a URL do webhook por número (override), mas **dois apps**
  (`Finance Dev` e `Finance`) separam também o app secret e o token, como
  fazemos com o Google.

### Linguagem do bot v1 (sem IA)

| Você manda | O Finance entende |
| --- | --- |
| `pix 45,90 almoço` | saída da conta, hoje, "Almoço" |
| `45,90 padaria` · `padaria 45,90` | saída da conta (padrão sem cartão); o valor pode vir em qualquer posição |
| `nubank 120 mercado` ou `crédito 120 mercado` | compra no cartão |
| `nubank 1.200 tv 6x` | compra parcelada em 6x |
| `ontem 30 uber` · `08/12 30 uber` | data relativa ou explícita; data futura vira lançamento agendado |
| `recebi 200 freela` | entrada na conta |
| `pai 80 farmácia` | compra para o seu pai (`third_party`), entra no acerto |
| `paguei fatura nubank` | baixa da fatura pelo fluxo existente (nunca um Pix comum) |
| `desfazer` | apaga o último lançamento que o bot criou nos últimos 10 min, se ainda editável |
| `revisar` | lista os "a revisar" (lista interativa, até 10) |
| `ajuda` | os comandos acima |
| `saldo` · `fatura` · `livre` | consultas (Fase D) |

**Valores:** `45`, `45,9`, `45,90`, `45.90`, `1.234,56`, `R$ 45`. Regra:
ponto seguido de exatamente 3 dígitos é milhar (`1.200` = 1200); senão, é
decimal (`45.90`).

**Resposta padrão**, com botões (até 3, título de até 20 caracteres):

```text
✓ Pix R$ 45,90 · Almoço · Alimentação · hoje
[Mudar categoria] [Desfazer]
```

O id de cada botão leva a ação e o id do lançamento (`undo:<uuid>`), então
apertar "Desfazer" numa mensagem antiga desfaz **aquele** lançamento, sem
ambiguidade.

**Categoria:** vem da regra do comerciante ou da palavra (`uber` →
Transporte). Sem regra, entra em **A classificar** (categoria criada pela
migration; hoje não existe "Outros") e o bot oferece as categorias mais
usadas numa lista. Quando você corrige, o Finance pergunta uma vez se deve
lembrar ("Sempre usar Transporte para Uber?"), e a regra passa a valer
também para o Apple Pay.

### Não duplicar o que já existe

Boa parte dos Pix paga algo que o Finance já conhece: conta recorrente
agendada (internet, aluguel), parcela de dívida, fatura, acerto com o pai.
Criar um lançamento novo nesses casos **conta duas vezes** (o agendado
continua na projeção). Antes de criar, a captura procura:

- **lançamento agendado** (`scheduled`) ou parcela de dívida com o mesmo
  valor (tolerância de R$ 1) e data a até 5 dias. Se achar, pergunta:
  `É "Internet" de 15/12? [Sim, marcar pago] [Não, é outro]`;
- **palavras reservadas:** `fatura` leva à baixa da fatura (cria o
  `invoice_payment` e atualiza parcelas); `acerto` aponta para a tela de
  acerto (`/acerto`) em vez de lançar.

### Apple Pay e WhatsApp juntos (Fase D)

Se a janela de 24 h estiver aberta (você falou com o bot no último dia), uma
compra do Apple Pay pode ecoar no WhatsApp com botões para confirmar ou
trocar a categoria: grátis, dentro da franquia. Fora da janela, nada é
enviado; no próximo contato o bot avisa "3 lançamentos a revisar".

### Confirmar recebimentos e pagamentos (Fase D)

Regra decidida em 2026-12-10. **Atrasado** é o lançamento com data passada e
ainda não marcado como pago ou recebido. O saldo do app só soma o que está
marcado.

- **Conta atrasada:** continua entrando no desconto do "Livre até" e da
  projeção. Como ela não saiu do saldo do app, a conta fecha mesmo que você
  já tenha pago e só esquecido de marcar.
- **Entrada atrasada** (ex.: o salário de 15/12 não marcado em 16/12): o
  "Livre até" **não** conta com ela (só dinheiro que já está no saldo), mas a
  **projeção** de 30/60/90 dias soma como "a receber". Sem isso, um salário
  que caiu e não foi marcado sumia de tudo, e um salário que atrasou de
  verdade sumia da projeção.
- **"A confirmar" na Visão:** cada atrasado aparece com um botão ("Recebi",
  "Paguei"), que marca o lançamento como feito. A lista vem do backend
  (`pendingConfirmations` em `GET /api/projection`), para o bot usar a mesma.

No WhatsApp, o bot só responde dentro da janela de 24 h (ADR 0031), então ele
**não puxa conversa**: pendura a pergunta na resposta da sua próxima
mensagem, com botões, sem custo.

```text
✓ Pix R$ 45,90 · Almoço · Alimentação · hoje
Aliás: o salário de 15/12 (R$ 3.000,00) caiu?   [Recebi] [Ainda não]
```

Também por comando: `pendências` (lista os atrasados), `recebi salário`,
`paguei aluguel`. Pergunta proativa, fora da janela, exige template pago da
Meta: só com ADR de custo.

## 5. Modelo de dados (proposta)

Migrations aditivas, com default, compatíveis com a versão anterior
(ADR 0026). Nomes provisórios. Convenções que valem: valor negativo é saída;
`status` é `done` (até hoje) ou `scheduled` (data futura).

**`transactions`** (colunas novas)

| Coluna | Tipo | Para quê |
| --- | --- | --- |
| `source` | `varchar(20) not null default 'manual'` | `manual`, `apple_pay`, `whatsapp`, `import` |
| `needs_review` | `boolean not null default false` | entra na lista "A revisar" |
| `created_at` | `timestamptz not null default now()` | "desfazer", auditoria |

**`categories`**: nova linha `a-classificar` (despesa), destino de tudo o
que chega sem regra.

**`inbound_events`**: tudo o que chega de fora, antes de virar lançamento.

| Coluna | Para quê |
| --- | --- |
| `id`, `channel`, `external_id` | `unique (channel, external_id)`: o mesmo envio nunca vira dois lançamentos |
| `fingerprint` | cartão + valor + estabelecimento + minuto, para suspeita de duplicata |
| `received_at`, `occurred_at` | quando chegou e quando aconteceu |
| `payload jsonb` | o bruto, para depurar e reprocessar; apagado após 30 dias |
| `status`, `error` | `received`, `processed`, `ignored`, `failed` |
| `transaction_id` | o lançamento criado, se houver |

**`merchant_rules`**: `pattern` normalizado (sem acento, maiúsculas),
`match_type` (`exact` ou `contains`), `category`, `label` bonito
("PADARIA SAO JOSE LTDA" → "Padaria São José"), `hits`, `updated_at`.

**`payment_sources`**: `wallet_name` (como aparece na Carteira) →
`card_id` (null = conta/débito).

**`api_tokens`**: `name`, `token_hash` (SHA-256), `prefix` (para
identificar na tela), `scopes`, `created_at`, `last_used_at`, `revoked_at`.

**`whatsapp_contact`**: `user_id` (BSUID), `wa_id`, `linked_at`.
**`bot_state`**: pergunta pendente (ex.: esperando a categoria) com
`expires_at`. **`whatsapp_usage`**: mensagens enviadas por mês.

## 6. Backend (componentes)

- **Pré-requisitos (Fase A):**
  - tirar a regra de criação de lançamento do `TransactionController`
    (trava do cartão, fatura fechada) para um `TransactionService`; a
    captura e o bot chamam o serviço, não o controller;
  - `POST /cards/{id}/purchases` aceitar a data da compra (hoje usa sempre
    a de hoje).
- **`capture`:** `CaptureService` (normaliza, deduplica, casa com agendado,
  resolve cartão, categoriza, cria), `MerchantRuleService`,
  `PaymentSourceResolver`.
- **Erros de domínio viram resposta, não silêncio.** Data numa fatura já
  paga ou lançamento travado por acerto: o evento fica `failed` com o motivo
  e a resposta explica ("Essa data cai na fatura de 15/11, já paga. Lançar
  hoje? [Sim] [Não]").
- **Cadeias do Spring Security sem sessão.** Duas cadeias novas, antes da
  principal: `/api/capture/**` (só `Bearer`) e `/api/webhooks/whatsapp`
  (pública, protegida pela assinatura). As duas com `STATELESS` e sem CSRF
  (não há cookie). Cuidado: se algo tocar na sessão, o Spring Session grava
  uma linha no Postgres **a cada requisição** e acorda o Neon. Um teste deve
  provar que nenhuma linha é criada.
- **Apple Pay:** `POST /api/capture/apple-pay`, com limite de tamanho do
  corpo e valor máximo plausível.
- **WhatsApp:** `GET` (handshake com verify token) e `POST` (mensagens) em
  `/api/webhooks/whatsapp`; cliente HTTP para a Graph API.
- **`bot`:** `parser` → `Intent` (`RegisterExpense`, `RegisterIncome`,
  `Undo`, `SetCategory`, `ConfirmScheduled`, `PayInvoice`, `ListPending`,
  `Query`...) → handler → `Reply` (texto + botões) → o adaptador do canal
  desenha.
- **Assíncrono simples:** grava o evento, responde 200, processa num executor
  do Spring; na subida, reprocessa eventos `received` (padrão do ADR 0022).
- **Observabilidade:** eventos `failed` aparecem na tela de Integrações e vão
  ao Sentry só com canal e motivo, sem valor nem texto.

## 7. Frontend

- **Integrações** (tela nova): gerar e revogar token (mostrado uma vez),
  mapear cartões da Carteira, vínculo e uso do WhatsApp (x/1.000), eventos
  com falha.
- **Lançamentos:** filtro e contador "A revisar (n)", ícone de origem,
  confirmar em lote, e ao trocar a categoria de um capturado oferecer
  "sempre usar para este comerciante".
- Reaproveitar modal central, `<app-help-tip>` e `ConfirmService`.
- Enquanto não forem revisados, lançamentos em "A classificar" entram no
  saldo, mas distorcem o Orçamento por categoria: o contador fica visível
  na Visão.

## 8. Segurança e privacidade

- **Token:** 32 bytes aleatórios com prefixo `fin_cap_`, só o hash no
  banco, escopo "só criar" (não lê nada), revogável, `last_used_at`, limite
  de 60 por hora. O repositório não tem `.gitleaks.toml`: as regras padrão do
  gitleaks e o secret scanning do GitHub **não conhecem** esse formato, então
  a Fase B cria uma regra própria para o prefixo. O token vive no atalho
  (sincronizado pelo iCloud): risco aceito porque, se vazar, só cria
  lançamentos "a revisar", e basta revogar.
- **Webhook:** assinatura obrigatória sobre os bytes crus, comparação em
  tempo constante; verify token só no handshake.
- **Segredos novos** (Render e `.env`, ADR 0021): `WHATSAPP_APP_SECRET`,
  `WHATSAPP_ACCESS_TOKEN` (token permanente de System User, só
  `whatsapp_business_messaging`), `WHATSAPP_PHONE_NUMBER_ID`,
  `WHATSAPP_VERIFY_TOKEN`, `APP_OWNER_WHATSAPP`.
- **Logs e Sentry:** nunca texto de mensagem, valor, telefone, `user_id` ou
  estabelecimento; estender o `SentryScrubber`.
- **Bruto:** `payload` apagado após 30 dias pela rotina diária.
- **Repositório público** (ADR 0014): payloads de teste fictícios.
- **Teste local:** testes de integração com payloads assinados por um segredo
  de teste, sem túnel. Para um teste de ponta a ponta com o número de teste,
  túnel temporário só para o **sandbox** (sem dados reais), nunca para o
  ambiente local (ADR 0027).

## 9. Fases

Ordem pelo ganho: o Apple Pay resolve ~95% e vem primeiro.

| Fase | Entrega | Pronto quando |
| --- | --- | --- |
| **0. Validar a Meta** (opcional, pode ser antes do go-live) | você cria o portfólio e o app `Finance Dev` com o número de teste; sem código | confirmado que nada pede cartão; se pedir, o plano do WhatsApp volta para a mesa antes de investir |
| **A. Base da captura** | `TransactionService`, data na compra parcelada, migrations, `CaptureService` (deduplicação e casamento com agendado), "A revisar" no app | teste de integração cria pelo serviço, o lançamento aparece "a revisar" e sai ao confirmar; Pix de conta agendada confirma o agendado em vez de duplicar |
| **B. Apple Pay** | token + cadeia sem sessão, endpoint, tela de Integrações, regra do gitleaks, atalho documentado (`docs/atalho-apple-pay.md`), fila no iPhone opcional | uma semana de compras reais capturadas e conferidas com a fatura |
| **C. WhatsApp v1** | apps e número na Meta (você), webhook, assinatura, vínculo por BSUID, parser v1, botões, desfazer/categoria, contador da franquia | Pix registrado por mensagem em produção; outro número ignorado; assinatura inválida dá 401; nenhuma linha de sessão criada |
| **D. Bot como interface** | consultas (`saldo`, `fatura`, `livre`), revisar pelo WhatsApp, confirmar recebimentos e pagamentos atrasados, eco do Apple Pay dentro da janela | as respostas batem com a Visão do app; "Recebi" no WhatsApp some do "A confirmar" do site |
| **E. IA** | texto livre quando o parser não entende, sugestão de categoria, leitura de comprovante de Pix, perguntas livres | ADR de custo aceito; teste com mensagens reais antes de ligar |
| **F. Conciliação** (opcional) | importar o CSV da fatura e casar com o capturado (valor, data ±1, nome) | faltantes e sobras listados para você decidir |

**Fase D:** o "Livre até" e a projeção já moram no backend
(`GET /api/projection`, #78), então o bot responde com o mesmo número da
Visão. A linha do tempo ainda é calculada no Angular.

## 10. Custos (ADR 0016)

| Item | Custo | Observação |
| --- | --- | --- |
| Atalhos e Apple Pay | 0 | |
| WhatsApp Cloud API | 0 até 1.000 respostas por mês | sem cartão na Meta; depois disso a Meta para de entregar |
| Número do Finance | chip + recarga periódica | sem cartão; custo recorrente registrado no ADR 0031 |
| Render e Neon | 0 | cada mensagem acorda o Neon por ~5 min; 300 por mês ≈ 6 das 100 CU-h |
| IA (Fase E) | por uso | ver abaixo |

**IA e o ADR 0016.** A API da Anthropic cobra por uso e precisa de forma de
pagamento, o que conflita com "nenhum serviço com cartão". Quando chegar a
Fase E, a decisão é sua, num ADR novo dentro do teto de R$ 20/mês e com
limite de gasto configurado no Console. Ordem de grandeza por chamada (preços
de nov/2026; ~1.500 tokens de entrada e ~400 de saída, contando o
raciocínio do modelo, que é cobrado como saída):

| Modelo | Preço por milhão de tokens | Por chamada | 300 chamadas/mês |
| --- | --- | --- | --- |
| Claude Opus 5.5 (`claude-opus-5-5`) | US$ 4 / US$ 20 | ~US$ 0,015 | ~US$ 4,50, pode passar do teto (depende do câmbio) |
| Claude Haiku 5.5 (`claude-haiku-5-5`) | US$ 0,10 / US$ 0,50 | ~US$ 0,0004 | centavos |

O volume real é bem menor: a IA só é chamada quando a gramática não entende
(ADR 0032). Comprovante em imagem custa mais entrada. A escolha do modelo sai
de um teste com mensagens reais. A extração usa saída estruturada
(`output_config.format`) com o esquema `{valor, descrição, data, cartão,
categoria}`. As mensagens passam a sair do Finance para o provedor:
conferir a política de retenção de dados da API antes de ligar.

## 11. Perguntas em aberto

1. **Número do Finance:** chip pré-pago novo (recomendado) ou começar com o
   número de teste da Meta?
2. **Apple Pay:** a compra entra direto (no saldo ou na fatura) marcada "a
   revisar" (recomendado), ou fica numa caixa de entrada até você confirmar?
3. **Carteira:** quais cartões estão no iPhone e com que nome aparecem
   (crédito e débito separados?). Você paga às vezes pelo Apple Watch? O
   gatilho não dispara nele.
4. **IA:** topa, lá na Fase E, abrir uma exceção ao ADR 0016 para a API de
   IA, com limite de gasto?

## 12. O que é seu quando chegar a hora

- **Fase 0 ou C:** criar o portfólio empresarial na Meta
  (business.facebook.com), os apps `Finance Dev` e `Finance` em
  developers.facebook.com, adicionar o produto WhatsApp, aceitar os termos,
  cadastrar o número (código por SMS ou ligação, e um PIN de 6 dígitos de
  duas etapas), criar o System User com token permanente e pôr os segredos
  no Render e no `.env`. **Se a Meta pedir cartão em qualquer passo, parar**
  (ADR 0016).
- **Fase B:** montar o atalho no iPhone seguindo o passo a passo e colar o
  token gerado na tela (no iPhone, nunca no chat).

## 13. Como replicar no SaaS

Vale igual: serviço de captura único, eventos brutos com idempotência,
casamento com o que já existe, núcleo do bot separado do canal, regras antes
de IA, webhook assinado, cadeias sem sessão, token com escopo. Muda: um
número para todos os clientes e vínculo `BSUID → usuário` por código enviado
pelo app; verificação do negócio na Meta e nome de exibição aprovado;
templates pagos para avisos proativos (custo entra no preço); tokens por
usuário; fila de verdade no lugar do executor em memória; LGPD
(consentimento, retenção, exportar e apagar dados).

## Fontes

- Meta, [preços da WhatsApp Business Platform](https://developers.facebook.com/docs/whatsapp/pricing)
  (franquia de 1.000 mensagens de atendimento e entrega sem forma de
  pagamento; lida em 2026-12-10).
- Meta, [Business-scoped user IDs](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids)
  e [webhook overrides](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/override/).
- Nono dígito no `wa_id` brasileiro: [Gupshup](https://support.gupshup.io/hc/en-us/articles/4407840924953-A-brief-note-on-the-inconsistencies-for-mobile-numbers-and-their-WhatsApp-IDs-in-Brazil-digit-9-Mexico-digit-1).
- Nome de exibição genérico recusado: [Meta, display names](https://developers.facebook.com/documentation/business-messaging/whatsapp/display-names)
  e [360dialog](https://docs.360dialog.com/docs/waba-management/display-name-guidelines).
- Relatos sobre o gatilho Transação: [BudgetBakers](https://support.budgetbakers.com/hc/en-us/articles/29100343309586-Apple-Pay-Integration),
  [CashJot](https://www.cashjot.com/blog/apple-pay-expense-tracking),
  [fórum de desenvolvedores da Apple](https://developer.apple.com/forums/thread/765516).
- Número de teste e limite de 5 destinatários: [respond.io](https://respond.io/help/whatsapp/whatsapp-cloud-api).
