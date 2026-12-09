# 0017. Hospedagem no Render Free, um container sempre acordado

- **Status:** Aceito
- **Data:** 2026-12-08
- **Substitui:** [0002](0002-hospedagem-cloud-run.md)

## Contexto
Sem cartão cadastrado (ADR 0016), o Cloud Run sai. O Render Free roda um
container Docker sem cartão, com HTTPS e domínio próprio, mas com limites
que afetam um app Spring Boot:

- **512 MB de RAM e 0,1 CPU.** A JVM sobe devagar nessa máquina.
- **Hiberna após 15 min sem tráfego**; acordar leva cerca de um minuto, mais
  o tempo de subida da JVM.
- **750 horas grátis por mês, por workspace** (não por serviço). Quando
  acabam, todos os serviços grátis do workspace ficam suspensos até o mês
  virar.
- Pode reiniciar o serviço a qualquer momento; disco efêmero.
- Regiões: Oregon, Ohio, Virgínia, Frankfurt e Singapura. **Não há Brasil.**

## Decisão
- Um web service **Free** no Render, região **Virgínia (US East)**, rodando a
  imagem do container pronta (ADR 0020). O Spring Boot serve o build do
  Angular: mesma origem, sem CORS (como no ADR 0002).
- **Sempre acordado**: o UptimeRobot chama o endpoint de liveness a cada
  5 min (ADR 0023). Um mês tem no máximo 744 h, dentro das 750 h.
- **Um único serviço Free no workspace.** Um segundo serviço dividiria as
  750 h e poderia suspender a produção no fim do mês. Por isso não há staging
  no Render (ADR 0019).
- O endpoint do keep-alive **não toca no banco** (ADR 0018).
- Ajustes da JVM para 512 MB / 0,1 CPU, feitos na Fase 2 e medidos com
  `docker run --cpus=0.1 --memory=512m`:
  - heap por porcentagem da memória do container (`MaxRAMPercentage`), GC
    serial, pilha de thread menor;
  - menos threads no Tomcat e pool de conexões pequeno;
  - CDS (cache de classes do Spring Boot) para encurtar a subida.
- **Critérios de aceite** na Fase 2: subida em até 3 min e sem
  `OutOfMemoryError` sob o uso normal das telas, com o limite acima.

## Consequências
- No dia a dia o app responde sem cold start. A subida lenta só aparece após
  deploy ou reinício do Render, e o usuário pode esperar 1 a 3 min nesses
  casos.
- Dados financeiros ficam hospedados nos EUA (app e banco). Aceitável para
  uso pessoal; no SaaS com clientes brasileiros, a LGPD pede avaliação de
  transferência internacional.
- Latência do Brasil até a Virgínia (~120 ms por ida e volta): o front deve
  evitar cascatas de requisições em sequência.
- 0,1 CPU também deixa cada requisição mais lenta que no local.
- **Gatilho de revisão:** se os critérios de aceite falharem, se o Render
  passar a exigir cartão ou se o plano Free mudar, reabrir a decisão
  (candidatos: Azure com orçamento, ADR 0016).

## Alternativas consideradas
- **Deixar hibernar e aceitar o cold start:** a cada uso depois de 15 min
  parado, 1 a 3 min de espera. Experiência ruim para um app de consulta
  rápida.
- **Build do Dockerfile pelo próprio Render:** consome minutos de build do
  plano e faz o build fora do CI que roda os testes. Preferimos promover a
  imagem testada.
- Demais provedores: ver ADR 0016.

## Como replicar no SaaS
O modelo "um container, mesma origem" continua. Com receita: instância paga
sem hibernação (não precisa de keep-alive), região mais perto dos clientes se
o provedor oferecer, e mais de uma instância quando houver tráfego.
