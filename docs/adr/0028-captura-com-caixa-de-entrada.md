# 0028. Captura automática por um serviço único, com eventos brutos e lançamentos "a revisar"

- **Status:** Proposto
- **Data:** 2026-12-10
- **Plano:** [plano-captura-automatica.md](../plano-captura-automatica.md)

## Contexto
Lançamentos vão passar a chegar de fora do app: do iPhone, a cada toque do
Apple Pay (ADR 0030), e do WhatsApp (ADR 0031). Esses canais reenviam (a Meta
repete o webhook se não recebe 200; o atalho pode repetir), mandam dados
incompletos (estabelecimento sem categoria, cartão pelo nome da Carteira) e
às vezes errados (pagamento recusado depois do toque). Hoje a regra de
criação de lançamento mora no `TransactionController`.

## Decisão
- **Um serviço de captura** (`CaptureService`) para todos os canais. Ele
  recebe um comando já normalizado (valor, descrição, data, origem do
  pagamento, canal, id externo) e decide o resto. Nenhum canal cria
  `transactions` direto.
- **Evento bruto primeiro:** tudo o que chega é gravado em `inbound_events`
  com `unique (channel, external_id)`. O mesmo toque ou mensagem nunca vira
  dois lançamentos. O `payload` é apagado após 30 dias.
- **Lançamento criado na hora, marcado "a revisar":** a captura cria a
  `transaction` (com `source` e `needs_review = true`) em vez de esperar
  confirmação. O saldo e a fatura já refletem a compra; a revisão corrige.
- **Duplicata suspeita não é descartada:** além do id externo, uma
  impressão digital (cartão + valor + estabelecimento + minuto) e a busca de
  um lançamento igual vindo de outro canal marcam o novo como possível
  duplicata "a revisar". Duas compras iguais no mesmo minuto existem.
- **Casar antes de criar:** se houver um lançamento agendado ou parcela de
  dívida com o mesmo valor (tolerância de R$ 1) e data a até 5 dias, a
  captura propõe marcar aquele como pago em vez de criar outro. Fatura e
  acerto usam os fluxos próprios (baixa de fatura, `/acerto`), nunca um
  lançamento comum. Sem isso, o Pix de uma conta recorrente conta duas
  vezes na projeção.
- **Regras de comerciante:** `merchant_rules` dá categoria e nome bonito ao
  estabelecimento. Aprendidas quando você corrige uma categoria e confirma
  "sempre usar". Sem regra, a categoria é `a-classificar`, criada pela
  migration (`transactions.category` é obrigatório e hoje não existe
  "Outros").
- **Erro de domínio vira resposta:** data numa fatura já paga ou lançamento
  travado por acerto deixa o evento `failed` com o motivo, e o canal explica
  e oferece alternativa.
- **Pré-requisitos:** extrair a regra de criação para um `TransactionService`
  usado pelo controller, pela captura e pelo bot; e fazer
  `POST /cards/{id}/purchases` aceitar a data da compra (hoje usa sempre a
  de hoje), para converter uma compra à vista em parcelada sem mudar de
  fatura.

## Consequências
- O app ganha a lista "A revisar" e o ícone de origem nos lançamentos.
- Um lançamento errado pode aparecer no saldo até ser revisado; aceito,
  porque o custo de esquecer de confirmar é maior que o de corrigir.
- Eventos brutos permitem depurar e reprocessar sem pedir de novo ao canal.
- Migrations aditivas, com default (ADR 0026).

## Alternativas consideradas
- **Caixa de entrada com confirmação obrigatória:** nada entra no saldo antes
  de você confirmar. Mais correto, mas volta a ser trabalho manual, que é o
  problema a resolver.
- **Cada canal cria o lançamento do seu jeito:** duplica regra (fatura
  fechada, trava do cartão, categoria) e dificulta somar canais.

## Como replicar no SaaS
Igual, com `user_id` no evento e nas regras. As regras de comerciante podem
ganhar uma camada global (padrões comuns a todos) além das do usuário.
