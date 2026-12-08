# 0014. Repositório público, começando de uma foto limpa

- **Status:** Aceito
- **Data:** 2026-12-08

## Contexto
O repositório `finance` era **privado** numa conta GitHub **Free**. Conferido
na documentação oficial e na API em 2026-12-08:

| Recurso | Privado (Free) | Público (Free) |
|---------|----------------|----------------|
| Proteção de branch (PR + checks obrigatórios) | Não (a API responde 403) | Sim |
| Environments, secrets de environment, aprovação manual | Não | Sim |
| CodeQL (code scanning) | Não (licença paga) | Sim |
| Minutos do GitHub Actions | Cota mensal (~2.000 min Linux) | Ilimitados em runners padrão |

Isso quebrava decisões já aceitas: `main` protegida (0013), aprovação manual
de produção (0013), secrets de environment (0007) e o CodeQL da Fase 4.

A varredura do histórico também encontrou **dados pessoais** em commits
antigos: extratos bancários exportados e valores reais de contracheque usados
como fixtures de teste. Parte deles estava também na ref de um PR, que o
GitHub mantém para sempre e o dono do repositório não consegue apagar.

## Decisão
- Tornar o código público num **repositório novo**.
- O repositório novo começa de uma **foto (snapshot) do código atual**, já sem
  os extratos e com fixtures fictícios, e não do histórico reescrito.
- O repositório antigo é renomeado para `finance-legacy`, fica privado e
  arquivado, e guarda o histórico de desenvolvimento anterior.
- Commits usam o e-mail `noreply` do GitHub.

## Consequências
- Tudo de graça: proteção da `main`, Environments, CodeQL, Actions ilimitado.
- O código fica visível. Por isso a regra "nada de dado pessoal no repo" vira
  inegociável: seed e fixtures fictícios, sem e-mail pessoal, sem valores
  reais. A allowlist da autenticação (claim `sub`) entra por variável de
  ambiente, nunca no código.
- Segurança não pode depender do código ser secreto (e não depende: os
  segredos estão nos cofres).
- O `git log` público começa em dez/2026; para a história anterior, consultar
  o repositório arquivado.

## Alternativas consideradas
- **Reescrever o histórico (git filter-repo) removendo o que foi achado:**
  preserva a história, mas só remove o que a varredura encontrou. Com dados
  pessoais em vários arquivos e commits, não há como garantir que nada
  sobrou. A foto limpa publica apenas o que foi revisado.
- **Manter privado e assinar o GitHub Pro (~US$ 4/mês):** resolve as
  proteções, mas fura a meta de custo R$ 0.
- **Manter privado sem proteções:** disciplina manual em vez de checks
  obrigatórios; sem CodeQL. Não é a prática de SaaS que queremos aprender.

## Como replicar no SaaS
O código de um SaaS normalmente é privado: orçar o **GitHub Team ou Pro**
desde o primeiro dia, porque proteção de branch e Environments são
requisitos, não luxo. E nunca usar dados reais em fixtures de teste.
