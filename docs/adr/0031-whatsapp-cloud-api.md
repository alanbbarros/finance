# 0031. WhatsApp pela Cloud API oficial, só respondendo e dentro da franquia gratuita

- **Status:** Proposto
- **Data:** 2026-12-10
- **Plano:** [plano-captura-automatica.md](../plano-captura-automatica.md)

## Contexto
O resto das transações (Pix, e o que o Apple Pay não pega) precisa de um
jeito rápido de entrar. O dono quer um número de WhatsApp do Finance para
mandar lançamentos por mensagem e, com o tempo, conversar com o Finance por
ali. Também é treino para os próximos SaaS. Restrições: custo zero sem
cartão (ADR 0016) e um único container no Render Free (ADR 0017).

Preços da Meta, conferidos na página oficial em 2026-12-10: desde
1º/10/2026 cada número tem 1.000 mensagens de atendimento grátis por mês
(respostas dentro da janela de 24 h aberta pelo cliente); sem forma de
pagamento, a Meta entrega até a franquia e depois para. Mensagens iniciadas
pela empresa fora da janela (templates) são pagas.

## Decisão
- **WhatsApp Cloud API oficial da Meta**, chamada direto pelo backend (sem
  intermediário).
- **Dois apps na Meta**, como os OAuth clients: `Finance Dev` com o número de
  teste gratuito, `Finance` com o número próprio em produção. A Meta
  permite trocar a URL do webhook por número (override), mas dois apps
  também separam app secret e token.
- **Webhook** `/api/webhooks/whatsapp` numa cadeia pública só para esse
  caminho, `STATELESS` e sem CSRF, protegida pela assinatura
  `X-Hub-Signature-256` (HMAC-SHA256 dos bytes crus do corpo com o app
  secret). Sem assinatura válida: 401. Nada nessa cadeia toca na sessão
  (com Spring Session JDBC, isso gravaria uma linha por webhook).
- **Allowlist por vínculo, não por telefone:** `APP_OWNER_WHATSAPP` só faz o
  primeiro vínculo, aceitando o número com ou sem o nono dígito (números
  brasileiros antigos têm `wa_id` sem o 9). Na primeira mensagem que bater,
  o Finance grava o `user_id` (BSUID, que a Meta põe em todo webhook de
  mensagem) e o `wa_id`; daí em diante reconhece o dono pelo `user_id`
  (quem adota username pode deixar de mandar o telefone) e responde para o
  `wa_id` recebido. As demais mensagens são descartadas sem resposta.
- **Responder 200 na hora**, gravar o evento (ADR 0028) e processar em
  seguida. Eventos de status (entregue, lido) recebem 200 sem tocar no banco,
  para não acordar o Neon (ADR 0018).
- **Só responder, nunca iniciar:** nenhum template, nenhuma mensagem fora da
  janela. Uma resposta por mensagem recebida.
- **Nenhuma forma de pagamento na Meta.** Contador mensal no banco, com
  aviso em 800 e silêncio em 1.000.
- **Exceção de custo registrada (ADR 0016):** o número de produção é um chip
  pré-pago, com recarga periódica para a linha não ser cancelada. É o único
  gasto recorrente desta decisão, pequeno e sem cartão.

## Consequências
- Custo zero garantido pela própria Meta: passar da franquia deixa o bot
  mudo até o mês virar, sem cobrança.
- Sem avisos proativos (ex.: "fatura vence amanhã") enquanto não houver
  verba para templates.
- O dono cria portfólio, apps, System User e número na Meta, e guarda os
  segredos no Render e no `.env` (ADR 0021). Se algum passo pedir cartão,
  parar.
- O número de produção precisa de linha ativa: se a operadora cancelar o
  chip e repassar o número, outra pessoa pode tentar registrá-lo no
  WhatsApp. O PIN de duas etapas, exigido no registro da Cloud API,
  dificulta.
- O nome de exibição "Finance" tende a ser recusado por ser genérico. Para
  uso pessoal não importa: a recusa não impede o envio e o dono salva o
  contato com o nome que quiser.
- Antes de investir em código, vale um teste sem código (Fase 0 do plano):
  criar o portfólio e o app de dev com o número de teste e confirmar que
  nada pede cartão.

## Alternativas consideradas
- **Bibliotecas não oficiais (WhatsApp Web automatizado):** violam os termos,
  o número costuma ser banido, e exigem um processo com sessão sempre
  ligado, que não cabe no Render Free nem ensina o caminho de um SaaS.
- **Provedores intermediários (BSPs):** cobram mensalidade ou pedem cartão;
  escondem justamente o que queremos aprender.
- **Bot do Telegram:** grátis e mais simples, mas o pedido é WhatsApp, que é
  o que clientes brasileiros usam.

## Como replicar no SaaS
Um número para todos os clientes, vínculo `telefone → usuário` por código
enviado pelo app, verificação do negócio na Meta, templates pagos para
avisos (custo no preço do plano) e forma de pagamento com alerta de gasto.
