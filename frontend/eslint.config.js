// @ts-check
const eslint = require('@eslint/js');
const { defineConfig } = require('eslint/config');
const tseslint = require('typescript-eslint');
const angular = require('angular-eslint');
const prettier = require('eslint-config-prettier/flat');

module.exports = defineConfig([
  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      tseslint.configs.recommended,
      tseslint.configs.stylistic,
      angular.configs.tsRecommended,
      prettier, // desliga regras de estilo que brigam com o Prettier
    ],
    processor: angular.processInlineTemplates,
    rules: {
      // Chamadas HTTP com `error: () => {}` silenciam falhas de propósito; o
      // tratamento global de 401/403 entra na Fase 3 (interceptor).
      '@typescript-eslint/no-empty-function': ['error', { allow: ['arrowFunctions'] }],
      '@angular-eslint/directive-selector': [
        'error',
        {
          type: 'attribute',
          // "gf" é o prefixo histórico das diretivas compartilhadas (gfTip...).
          prefix: ['app', 'gf'],
          style: 'camelCase',
        },
      ],
      // Angular 22 trocou o padrão para OnPush. O `ng update` marcou os 15
      // componentes que dependiam do comportamento antigo com
      // `ChangeDetectionStrategy.Eager`, para nada mudar na tela. Migrar cada um
      // para OnPush é uma mudança de UI à parte; até lá, o opt-out é permitido.
      '@angular-eslint/prefer-on-push-component-change-detection': 'off',
      '@angular-eslint/component-selector': [
        'error',
        {
          type: 'element',
          prefix: 'app',
          style: 'kebab-case',
        },
      ],
    },
  },
  {
    files: ['**/*.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
    // Dívida técnica conhecida (64 ocorrências em dez/2026): ficam como aviso
    // para não bloquear o CI, e não podem aumentar. Corrigir é mudança de UI
    // (labels associados, foco e teclado em elementos clicáveis).
    rules: {
      '@angular-eslint/template/click-events-have-key-events': 'warn',
      '@angular-eslint/template/interactive-supports-focus': 'warn',
      '@angular-eslint/template/label-has-associated-control': 'warn',
    },
  },
]);
