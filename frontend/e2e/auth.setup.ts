import { expect, test as setup } from '@playwright/test';

export const STORAGE_STATE = 'e2e/.auth/owner.json';

// Login uma vez, pelo botão de verdade: o sandbox aponta o "Google" para um
// provedor OIDC de mentira (docker-compose.sandbox.yml) que aprova direto.
// Os outros testes reaproveitam o cookie de sessão salvo aqui.
setup('login do dono', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Entrar com Google' }).click();
  await expect(page.locator('app-topbar')).toBeVisible();
  await page.context().storageState({ path: STORAGE_STATE });
});
