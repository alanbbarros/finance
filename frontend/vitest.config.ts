import { defineConfig } from 'vitest/config';

// Testes da camada de calculo (src/app/data): funcoes puras, sem Angular,
// que produzem os numeros exibidos no dashboard, orcamento e acerto.
export default defineConfig({
  test: {
    include: ['src/**/*.spec.ts'],
    environment: 'node',
  },
});
