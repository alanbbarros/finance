// Conventional Commits: tipo(escopo opcional): descrição
// Escopos usados: backend, frontend, infra, ci, deps, docs.
export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    // Mensagens em português ou inglês, sem forçar caixa da descrição.
    'subject-case': [0],
    'body-max-line-length': [1, 'always', 100],
  },
};
