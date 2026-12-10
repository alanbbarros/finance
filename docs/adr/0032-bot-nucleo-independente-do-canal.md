# 0032. Bot com núcleo independente do canal: regras primeiro, IA depois

- **Status:** Proposto
- **Data:** 2026-12-10
- **Plano:** [plano-captura-automatica.md](../plano-captura-automatica.md)

## Contexto
O WhatsApp deve virar a interface principal com o Finance: registrar,
corrigir, consultar e, mais tarde, categorizar e responder com IA. Se a
lógica nascer presa ao formato de mensagem da Meta, trocar de canal (chat no
app, Telegram) ou ligar IA vira reescrita. IA também custa dinheiro e
conflita com o ADR 0016.

## Decisão
- **Núcleo sem canal:** `parser` → `Intent` (`RegisterExpense`,
  `RegisterIncome`, `Undo`, `SetCategory`, `ListPending`, `Query`...) →
  handler → `Reply` (texto + até 3 botões ou uma lista). O adaptador do
  WhatsApp só traduz a mensagem de entrada e desenha a resposta.
- **v1 por regras:** gramática curta em português (`pix 45,90 almoço`,
  `nubank 1.200 tv 6x`, `ontem 30 uber`, `desfazer`), valores no formato
  brasileiro, categoria pelas regras de comerciante (ADR 0028). O que não
  for entendido recebe a ajuda, nunca um palpite.
- **Intenções que usam os fluxos existentes:** `pai 80 farmácia` marca
  compra de terceiro (`third_party`, entra no acerto); `paguei fatura
  nubank` faz a baixa da fatura; `acerto` aponta para `/acerto`. Um Pix que
  bate com lançamento agendado ou parcela de dívida vira a pergunta "É a
  Internet de 15/12?" (ADR 0028), nunca um lançamento duplicado.
- **Botões carregam o alvo:** o id de cada botão leva a ação e o id do
  lançamento (`undo:<uuid>`), então apertar um botão de uma mensagem antiga
  age sobre aquele lançamento. O `desfazer` digitado só vale para o último
  criado pelo bot nos últimos 10 minutos.
- **Estado de conversa curto:** uma pergunta pendente por vez (ex.:
  esperando a categoria), com validade, em `bot_state`.
- **IA depois, como mais um parser:** quando entrar (Fase E do plano), ela
  só é chamada quando a gramática falha ou para sugerir categoria, e devolve
  o mesmo `Intent` por saída estruturada. Os handlers não mudam. Exige ADR
  de custo antes.

## Consequências
- Cada intenção é testável sem WhatsApp, com testes de unidade de frases.
- A v1 é previsível e grátis, mas exige que o dono aprenda poucos comandos.
- As consultas (`saldo`, `livre`, `fatura`) dependem de o cálculo de
  projeção, hoje no Angular, existir no backend.

## Alternativas consideradas
- **IA desde o início:** mais natural, mas paga, menos previsível e difícil
  de testar; a gramática cobre o caso comum de graça.
- **Lógica direto no controller do webhook:** mais rápido de escrever, mas
  acopla tudo ao formato da Meta.

## Como replicar no SaaS
O mesmo núcleo atende vários canais e vários usuários (o `Intent` carrega o
usuário). A IA entra com limite de gasto por cliente e com o modelo escolhido
por teste com mensagens reais.
