import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { app, login } from './login';
test.use({ baseURL: app });
test('signed callback, account, private fields, profile, hosted settings and logout', async ({
  page,
}) => {
  await login(page);
  await expect(page).toHaveURL(app + '/onboarding?service=calls');
  await expect(page.getByText('fixture@example.invalid')).toBeVisible();
  await expect(page.locator('.intent')).toContainText('Scheduled calls');
  expect(
    (await page.context().cookies()).find((c) => c.name === 'target_session'),
  ).toMatchObject({ httpOnly: true, sameSite: 'Lax' });
  const response = await page.request.get('/account/profile');
  expect(response.headers()['cache-control']).toContain('no-store');
  expect(await response.text()).not.toMatch(
    /auth0\|fixture|hidden-internal-id|Bearer |eyJhbGci/,
  );
  await page
    .getByRole('link', { name: 'Review your profile', exact: false })
    .click();
  await page.getByLabel('City').fill('X');
  await expect(page.getByText('Enter at least two characters.')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Save changes' }),
  ).toBeDisabled();
  await page.getByLabel('City').fill('Test City');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Changes saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('City')).toHaveValue('Test City');
  // The fixture rejects catalog requests carrying credentials, even after login.
  await page.goto('/memberships');
  await expect(page.getByText('Fixture tier')).toBeVisible();
  await page.getByRole('link', { name: 'Account', exact: true }).click();
  await page.locator('aside').getByText('Security').click();
  const settings = page.getByRole('link', { name: 'Manage sign-in methods' });
  await expect(settings).toHaveAttribute(
    'href',
    'http://localhost:3121/account/login-methods',
  );
  await expect(settings).toHaveAttribute('referrerpolicy', 'no-referrer');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(app + '/');
  await page.goto('/account/profile');
  await expect(page).toHaveURL(app + '/sign-in');
});
test('a stale profile form cannot write into the next session', async ({
  page,
}) => {
  await login(page, 'first');
  await page.locator('aside').getByText('Profile').click();
  await page.getByLabel('City').fill('Test City');
  const other = await page.context().newPage();
  await other.goto('/onboarding');
  await other.route('https://issuer.invalid/v2/logout*', (route) =>
    route.fulfill({ status: 302, headers: { location: app + '/' } }),
  );
  await other.getByRole('button', { name: 'Sign out' }).click();
  await expect(other).toHaveURL(app + '/');
  await login(other, 'next');
  await expect(other.locator('.account-grid')).toBeVisible();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(app + '/session-expired');
  await other.goto('/account/profile');
  await expect(other.getByLabel('City')).toHaveValue('');
});
test('mobile verification uses the original number and accepts no false success', async ({
  page,
}) => {
  await login(page, 'phone');
  await page.locator('aside').getByText('Mobile').click();
  await page.getByLabel('Mobile number').fill('+1 202 555 0110');
  await page.getByText('Send code', { exact: true }).click();
  await expect(page.getByLabel('Verification code')).toBeVisible();
  await page.reload();
  await expect(page.getByText(/ending in/)).toContainText('0110');
  await expect(page.locator('main')).not.toContainText('+12025550110');
  await expect(page.getByText('Resend code', { exact: false })).toBeDisabled();
  await page.getByLabel('Verification code').fill('111111');
  await page.getByText('Verify code', { exact: true }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText(
    'Check the code',
  );
  await page.getByLabel('Verification code').fill('123456');
  await page.getByText('Verify code', { exact: true }).click();
  await expect(
    page.getByText('Your account shows a verified mobile.'),
  ).toBeVisible();
});
test('partner profile stays read only and exposes no hosted link', async ({
  page,
}) => {
  await login(page, 'reader');
  await expect(page.locator('.account-grid')).toBeVisible();
  await page.goto('/account/profile');
  await expect(page.getByLabel('Full name')).toBeDisabled();
  await expect(page.getByText('Save changes')).toHaveCount(0);
  await page.goto('/account/security');
  await expect(page.getByText('Manage sign-in methods')).toHaveCount(0);
});
for (const [scenario, path] of [
  ['denied', '/access-denied'],
  ['expired', '/session-expired'],
  ['conflict', '/recovery?reason=conflict'],
  ['nonce', '/recovery?reason=login'],
  ['audience', '/recovery?reason=login'],
]) {
  test(
    'handles ' + scenario + ' without disclosing private details',
    async ({ page }) => {
      await login(page, scenario);
      await expect(page).toHaveURL(app + path);
      await expect(page.locator('body')).not.toContainText(
        'fixture@example.invalid',
      );
      if (['nonce', 'audience'].includes(scenario))
        expect(
          (await page.context().cookies()).some(
            (c) => c.name === 'target_session',
          ),
        ).toBeFalsy();
    },
  );
}
test('rejects invalid state, untrusted logout and exposes no SDK token endpoints', async ({
  page,
}) => {
  await page.goto('/auth/callback?state=invalid&code=invalid');
  await expect(page).toHaveURL(app + '/recovery?reason=login');
  expect(
    (
      await page.request.post('/sign-out', {
        headers: { Origin: 'https://wrong.invalid' },
      })
    ).status(),
  ).toBe(403);
  for (const path of ['/auth/access-token', '/auth/profile', '/auth/logout'])
    expect((await page.request.get(path)).status()).toBe(404);
});
test('account layouts and accessibility in both directions', async ({
  page,
}) => {
  test.setTimeout(60000);
  await login(page, 'layout');
  await expect(page.locator('.account-grid')).toBeVisible();
  for (const lang of ['en', 'ar']) {
    if (lang === 'ar') await page.locator('.locale').click();
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    for (const path of [
      '/onboarding',
      '/account/profile',
      '/account/mobile',
      '/account/security',
      '/recovery',
    ]) {
      await page.goto(path);
      for (const width of [1280, 1024, 768, 360, 320]) {
        await page.setViewportSize({ width, height: 860 });
        await page.evaluate(() => document.fonts.ready);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        if (
          [1280, 360].includes(width) &&
          ['/onboarding', '/account/profile', '/account/mobile'].includes(path)
        )
          await page.screenshot({
            path:
              'test-results/' +
              lang +
              width +
              path.replaceAll('/', '-') +
              '.png',
            fullPage: true,
          });
      }
      const audit = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(
        audit.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
      ).toEqual([]);
    }
  }
});
