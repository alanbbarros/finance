# 0027. Ambiente local fechado: portas só no loopback e hook de segredos que bloqueia

- **Status:** Proposto (passa a Aceito no PR que implementa)
- **Data:** 2026-12-09
- **Altera:** [0019](0019-ambientes-local-e-producao.md) (ambiente local) e
  [0015](0015-qualidade-local-e-hooks.md) (hook de segredos)

## Contexto
- **Portas.** O ambiente local (ADR 0019) usa o banco com os dados reais do
  dono. O `docker-compose.yml` publica o Postgres (senha padrão `finance`) e
  a API sem endereço de host, e o Docker escuta em todas as interfaces.
  Enquanto a autenticação não existe (Fase 3), qualquer aparelho da rede que
  passe pelo firewall consegue listar os lançamentos ou abrir o banco.
- **Hook.** O hook do gitleaks (ADR 0015) usa o binário local ou a imagem
  Docker. Sem nenhum dos dois, inclusive com o Docker Desktop instalado mas
  parado, ele avisa e **libera o commit**. Em um `git worktree`, a imagem
  Docker não enxerga o `.git` (ele aponta para um caminho do Windows fora do
  volume): o gitleaks registra o erro, varre 0 commits e o hook **passa**.
  Até a Fase 4 entrar, o CI também não roda gitleaks, e o repositório é
  público (ADR 0014).

## Decisão
- **Portas no loopback.** Todo serviço do compose (dev e sandbox) publica em
  `127.0.0.1`. Acesso pela rede local só por escolha explícita no `.env`
  (uma variável de endereço de bind), nunca por padrão.
- **Hook que bloqueia.** Sem gitleaks e sem Docker rodando, o hook falha e
  diz como resolver (abrir o Docker Desktop ou instalar o gitleaks). Erro do
  próprio gitleaks (como o do worktree) também falha o hook; no worktree, a
  imagem recebe o diretório git comum montado, ou o hook varre só os
  arquivos em stage. Pular é
  um ato deliberado: `LEFTHOOK_EXCLUDE=gitleaks git commit ...` só para esse
  job, ou `LEFTHOOK=0` para todos.
- O CI da Fase 4 continua sendo a garantia final; o hook é a primeira linha.

## Consequências
- Abrir o app pelo celular na mesma rede deixa de funcionar sem mudar o
  `.env`.
- Commit com o Docker parado passa a falhar: um atrito pequeno, e é o caso
  em que hoje nada é varrido.
- O push protection do GitHub continua como segunda linha para padrões de
  segredo conhecidos.

## Alternativas consideradas
- **Confiar no firewall do Windows:** depende da máquina e da rede; o compose
  é que deve expressar a intenção.
- **Manter o hook liberando com aviso:** o aviso some no meio da saída e o
  commit passa sem nenhuma varredura.

## Como replicar no SaaS
Igual desde o primeiro dia: ambiente de dev com dados reais nunca exposto
por padrão, e varredura de segredos que falha fechada no hook e no CI.
