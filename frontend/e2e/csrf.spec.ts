import { expect, test } from '@playwright/test';

// Escrita pela tela, com o CSRF de verdade: o Angular lê o cookie XSRF-TOKEN e
// devolve o valor no cabeçalho X-XSRF-TOKEN. Se o cookie ou o cabeçalho
// faltarem, o Spring responde 403 e o teste falha no POST ou no DELETE.
test('cadastrar e excluir um cartão passa pelo CSRF', async ({ page }) => {
  const name = `E2E CSRF ${Date.now()}`;
  await page.goto('/cartoes');
  await expect(page.locator('app-topbar')).toBeVisible();

  await page.getByRole('button', { name: '+ Novo cartão' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder('Ex: Nubank, Inter, Itaú...').fill(name);
  await dialog.getByPlaceholder('1234').fill('9876');

  const created = page.waitForResponse(
    (response) => response.request().method() === 'POST' && /\/api\/cards$/.test(response.url()),
  );
  await dialog.getByRole('button', { name: 'Cadastrar cartão' }).click();
  const post = await created;
  expect(post.status()).toBe(201);
  expect(await post.request().headerValue('x-xsrf-token')).toBeTruthy();

  const card = page.locator('.ct-card').filter({ hasText: name });
  await expect(card).toBeVisible();

  const deleted = page.waitForResponse(
    (response) => response.request().method() === 'DELETE' && /\/api\/cards\/[^/]+$/.test(response.url()),
  );
  await card.getByRole('button', { name: 'Excluir' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Excluir' }).click();
  expect((await deleted).status()).toBeLessThan(300);
  await expect(card).toHaveCount(0);
});
