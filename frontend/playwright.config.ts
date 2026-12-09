import { defineConfig, devices } from '@playwright/test';

// Smoke test ponta a ponta. Roda contra um ambiente já no ar:
// por padrão o sandbox (`npm run sandbox` na raiz); em outro ambiente,
// defina E2E_BASE_URL (ex.: a URL de staging, na Fase 6).
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  // No CI o alvo é a imagem de produção limitada a 0,1 CPU (ADR 0019): vários
  // navegadores em paralelo só disputam a mesma fração de CPU e estouram o
  // timeout. Localmente, paralelo.
  workers: process.env['CI'] ? 1 : undefined,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env['E2E_BASE_URL'] ?? 'http://localhost:14200',
    trace: 'retain-on-failure',
  },
  projects: [
    // Faz o login uma vez e salva o cookie de sessão para os outros testes.
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], storageState: 'e2e/.auth/owner.json' },
      dependencies: ['setup'],
    },
  ],
});
