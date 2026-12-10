import { expect, test } from '@playwright/test';

// Sessão própria (sem o estado salvo no setup): sair aqui não derruba a
// sessão que os outros testes usam.
test.use({ storageState: { cookies: [], origins: [] } });

test('sem login mostra só a tela de entrar; Sair volta para ela', async ({ page }) => {
  await page.goto('/cartoes');
  await expect(page.getByRole('button', { name: 'Entrar com Google' })).toBeVisible();
  await expect(page.locator('app-topbar')).toHaveCount(0);

  await page.getByRole('button', { name: 'Entrar com Google' }).click();
  await expect(page.locator('app-topbar')).toBeVisible();

  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page.getByRole('button', { name: 'Entrar com Google' })).toBeVisible();

  // A sessão acabou no servidor também, não só na tela.
  const me = await page.request.get('/api/me');
  expect(me.status()).toBe(401);
});
