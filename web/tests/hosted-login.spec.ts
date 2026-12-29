import { expect, test } from '@playwright/test';
import { login } from './login';
const origin = 'http://127.0.0.1:3124';
test.use({ baseURL: origin });
test('hosted identity confirms sign-in but cannot access API workspaces', async ({
  page,
}) => {
  await login(page, 'ops', origin);
  await expect(page).toHaveURL(origin + '/onboarding?service=calls');
  await expect(page.locator('h1')).toHaveText('You’re signed in');
  await expect(page.locator('.account-grid')).toHaveCount(0);
  const cookies = await page.context().cookies();
  expect(cookies.find((c) => c.name === 'target_identity')).toMatchObject({
    httpOnly: true,
    sameSite: 'Lax',
  });
  expect(cookies.some((c) => c.name === 'target_session')).toBe(false);
  for (const path of [
    '/account/profile',
    '/portal',
    '/work',
    '/support/queue',
    '/admin',
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL(origin + '/sign-in');
  }
  await page.goto('/onboarding');
  await page.setViewportSize({ width: 320, height: 840 });
  await page.locator('.locale').click();
  await expect(page.locator('h1')).toHaveText('أنت مسجّل الدخول');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  await page.locator('.logout').click();
  await expect(page).toHaveURL(origin + '/');
  await page.goto('/onboarding');
  await expect(page).toHaveURL(origin + '/sign-in');
});
test('hosted identity rejects a mismatched nonce', async ({ page }) => {
  await login(page, 'nonce', origin);
  await expect(page).toHaveURL(origin + '/recovery?reason=login');
  expect(
    (await page.context().cookies()).some((c) => c.name === 'target_identity'),
  ).toBe(false);
});
