// Conventional Commits: tipo(escopo opcional): descrição
// Escopos usados: backend, frontend, infra, ci, deps, docs.
//
// PRs do Dependabot: o título dos PRs agrupados ("bump the minor-patch group
// across 1 directory with 3 updates") passa fácil dos 100 caracteres e não dá
// para encurtar pela configuração. O tipo e o escopo vêm do dependabot.yml,
// então só o tamanho do cabeçalho vira aviso, não erro. O workflow informa o
// autor do PR em PR_AUTHOR; localmente a variável não existe e a regra vale.
const isDependabot = process.env.PR_AUTHOR === 'dependabot[bot]';

export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    // Mensagens em português ou inglês, sem forçar caixa da descrição.
    'subject-case': [0],
    'body-max-line-length': [1, 'always', 100],
    'header-max-length': [isDependabot ? 1 : 2, 'always', 100],
  },
};
