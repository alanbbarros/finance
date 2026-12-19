# 0030. Apple Pay capturado pelo gatilho "Transação" do app Atalhos

- **Status:** Proposto
- **Data:** 2026-12-10
- **Plano:** [plano-captura-automatica.md](../plano-captura-automatica.md)

## Contexto
Cerca de 95% das compras do dono são Apple Pay por aproximação no iPhone,
no crédito ou no débito. Cadastrar cada uma à mão é o maior atrito do
Finance. Desde o iOS 17, o app Atalhos tem uma automação pessoal com gatilho
**Transação** (Carteira) que roda a cada toque e entrega valor,
estabelecimento e cartão.

## Decisão
- Uma automação "Transação" no iPhone, para os cartões escolhidos, com
  **Executar Imediatamente**, chama `POST /api/capture/apple-pay` com o
  token pessoal (ADR 0029) e um JSON com `id` (UUID gerado no atalho),
  `amount`, `merchant`, `card` e `occurredAt` (ISO 8601 com fuso; é a hora
  em que o atalho roda, porque o gatilho não entrega a data da compra).
- O `id` só evita o mesmo envio repetido: cada execução gera um novo. A
  deduplicação de verdade é a impressão digital do ADR 0028 (cartão + valor
  + estabelecimento + minuto), que marca possível duplicata sem descartar.
- O servidor normaliza o valor no formato brasileiro, converte a data para
  America/Sao_Paulo (ADR 0009), resolve o cartão pelo nome da Carteira
  (`payment_sources`: crédito vai para a fatura, débito para a conta) e
  entrega ao `CaptureService` (ADR 0028).
- A resposta traz um resumo curto que o atalho mostra como notificação. Em
  erro, a notificação manda registrar pelo WhatsApp. Melhoria opcional: o
  atalho guarda o JSON que falhou num arquivo do iCloud Drive e uma segunda
  automação diária reenvia (o servidor já trata reenvio).
- O passo a passo de montagem vira `docs/atalho-apple-pay.md` na Fase B.

## Consequências
- Custo zero, sem banco no meio e sem senha de banco em terceiro.
- Limitações relatadas (não documentadas pela Apple): não dispara em compra
  online, dentro de apps, no Apple Watch nem no Mac; às vezes falha ou
  atrasa; dispara no toque, mesmo que o pagamento seja recusado depois.
  Por isso o lançamento entra "a revisar" e a conciliação com a fatura
  (Fase F do plano) cobre o que escapar.
- Se o gatilho atrasar e passar da meia-noite, a data sai errada; a revisão
  e a conciliação corrigem.
- Depende do keep-alive (ADR 0023): com o Render dormindo, a subida leva
  cerca de 1 minuto e o atalho pode desistir antes.
- Parcelamento não vem no toque: a compra entra à vista e pode ser
  convertida depois (apagar o lançamento e criar a compra parcelada com a
  data original, ADR 0028).
- Depende da Apple manter o gatilho; se ele mudar, o resto do desenho
  (endpoint, token, captura) continua servindo a outro canal.

## Alternativas consideradas
- **Open Finance por um agregador:** pegaria tudo, inclusive Pix, sem
  depender do iPhone. Envolve terceiro com consentimento sobre a conta,
  planos pagos ou instáveis e mais regulação. Reavaliar depois.
- **Ler e-mails ou notificações do banco:** o iOS não deixa automações
  lerem notificações de outros apps, e o e-mail do Nubank não cobre tudo.
- **Importar o CSV da fatura:** já é feito à mão; continua como
  conciliação, não como captura do dia a dia.

## Como replicar no SaaS
Funciona para qualquer cliente com iPhone: o app gera o token e oferece um
link do atalho com "pergunta de importação" para o token, sem embuti-lo no
arquivo compartilhado. Android precisa de outro canal (app próprio lendo
notificações ou Open Finance).
