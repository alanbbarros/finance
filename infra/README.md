# infra/

Scripts que criam e configuram a infraestrutura. Regras:

- **Idempotentes:** rodar de novo não duplica nem quebra nada.
- **Versionados:** a configuração real é a que está aqui, não a que alguém
  clicou no console.
- **Sem segredos:** valores sensíveis vão direto para os cofres (Secret
  Manager, GitHub Environments), nunca para este diretório.

| Script | O que faz |
| --- | --- |
| `github/setup-repo.sh <dono/repo>` | Merge só por squash, permissões do Actions, Dependabot, secret scanning, o ruleset que protege a `main` (com os checks obrigatórios do CI) e o rótulo `e2e` |
