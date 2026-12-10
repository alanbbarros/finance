import { expect, test } from '@playwright/test';

// Smoke: cada tela abre, sem erro de JavaScript e sem chamada à API falhando.
// Não testa regra de negócio (isso é papel dos testes do backend).

// Respostas de erro que fazem parte do fluxo normal da tela.
const expectedErrors = [
  /\/api\/budget-plans\/\d{4}-\d{2}$/, // 404 = mês ainda sem orçamento salvo
];
const pages = [
  { path: '/', name: 'Visão' },
  { path: '/lancamentos', name: 'Lançamentos' },
  { path: '/orcamento', name: 'Orçamento' },
  { path: '/cartoes', name: 'Cartões' },
  { path: '/dividas', name: 'Dívidas' },
  { path: '/acerto', name: 'Acerto' },
];

for (const { path, name } of pages) {
  test(`${name} (${path}) abre sem erros`, async ({ page }) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(`JS: ${error.message}`));
    // Falha sem resposta HTTP (API fora do ar, DNS, CORS): o evento 'response' não dispara.
    page.on('requestfailed', (request) => {
      if (request.url().includes('/api/')) {
        problems.push(`API sem resposta (${request.failure()?.errorText}): ${request.method()} ${request.url()}`);
      }
    });
    page.on('response', (response) => {
      const url = response.url();
      const expected = response.status() === 404 && expectedErrors.some((pattern) => pattern.test(url));
      if (url.includes('/api/') && response.status() >= 400 && !expected) {
        problems.push(`API ${response.status()}: ${response.request().method()} ${url}`);
      }
    });

    await page.goto(path);
    await page.waitForLoadState('networkidle');

    await expect(page.locator('app-topbar')).toBeVisible();
    expect(problems).toEqual([]);
  });
}

test('rota desconhecida volta para a Visão (fallback do SPA)', async ({ page }) => {
  await page.goto('/rota-que-nao-existe');
  await expect(page).toHaveURL(/\/$/);
});

test.describe('celular', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('a Visão abre com o resumo e a barra de navegação, sem rolagem lateral', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('app-mobile-home')).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Navegação principal' });
    await expect(nav).toBeVisible();
    await page.waitForLoadState('networkidle');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    await nav.getByRole('link', { name: 'Lançamentos' }).click();
    await expect(page).toHaveURL(/\/lancamentos$/);
  });
});
