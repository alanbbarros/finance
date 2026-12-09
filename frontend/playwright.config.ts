import { defineConfig, devices } from '@playwright/test';

// Smoke test ponta a ponta. Roda contra um ambiente já no ar:
// por padrão o sandbox (`npm run sandbox` na raiz); em outro ambiente,
// defina E2E_BASE_URL (ex.: a URL de staging, na Fase 6).
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env['E2E_BASE_URL'] ?? 'http://localhost:14200',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
