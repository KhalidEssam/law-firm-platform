import { expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { calls, counters, site, simulation } from './session-edge.mjs';

export async function accountJourney({ page, open, login, action, step }) {
  const blocked = async (url, method = 'GET') =>
    assert.equal(
      await page.evaluate(
        async ({ url, method }) =>
          (
            await fetch(url, {
              method,
              redirect: 'manual',
              headers: { 'x-feature-consultations': 'true' },
            })
          ).status,
        { url, method },
      ),
      404,
      url,
    );
  step('PROD account login and hidden routes');
  await open(page, '/');
  await expect(page.locator('a[href="/portal"]')).toHaveCount(0);
  if (process.env.FEATURE_ACCOUNT_LOGIN !== 'true') {
    await expect(page.locator('a[href="/session"]')).toHaveCount(0);
    await page.context().addCookies([
      {
        name: '__Host-tf-app',
        url: site,
        value: 'tf1_' + 'a'.repeat(43),
        secure: true,
        httpOnly: true,
      },
    ]);
    await open(page, '/');
    await action(page, 'current').click();
    await expect(page).toHaveURL(site + '/');
    await expect(action(page, 'current')).toHaveCount(0);
    assert.equal(counters['DELETE /sessions/current'], 1);
    assert.ok(!counters['GET /sessions/current']);
    await blocked('/session');
    return;
  }
  await open(page, '/consultations');
  await expect(page.locator('main a[href^="/sign-in"]')).toHaveCount(0);
  await open(page);
  const registration = process.env.FEATURE_ACCOUNT_REGISTRATION === 'true';
  await expect(page.locator('a[href="/session/register"]')).toHaveCount(
    registration ? 1 : 0,
  );
  if (registration) {
    simulation.person = 'newcomer';
    await open(page, '/session/register');
    await action(page, 'enroll').click();
    await expect(page).toHaveURL(site + '/session/onboarding');
    await action(page, 'onboarding-action/register').click();
    await expect(page).toHaveURL(site + '/session/onboarding/profile');
    await action(page, 'onboarding-action/cancel').click();
    await expect(page).toHaveURL(site + '/session');
    calls.clear();
  }
  await login(page);
  for (const path of [
    ...(registration ? [] : ['register']),
    'tickets',
    'services',
    'membership',
    'calls',
    'consultations/new',
    'opinions/new',
    'notifications',
    'billing',
    'documents',
    'cases',
    'quotas',
  ])
    await blocked('/session/' + path);
  for (const path of [
    ...(registration
      ? []
      : ['/session/enroll', '/session/onboarding-action/register']),
    '/session/change',
    '/session/dashboard',
    '/admin',
  ])
    await blocked(path, 'POST');
  await expect(page.locator('main a[href="/session/tickets"]')).toHaveCount(0);
  await open(page, '/session/dashboard');
  await expect(page.locator('main')).toContainText('Pilot Reader');
  const links = await page
    .locator('main a')
    .evaluateAll((rows) => rows.map((a) => a.pathname));
  assert.deepEqual(links.sort(), ['/session', '/session/profile']);
  await open(page, '/session/profile');
  await expect(page.locator('main')).toContainText('Alexandria');
  await expect(page.locator('main form')).toHaveCount(0);
  await page.context().addCookies([{ name: 'locale', value: 'ar', url: site }]);
  await open(page, '/session/profile');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await open(page);
  await action(page, 'current').click();
  await expect(action(page, 'current')).toHaveCount(0);
  assert.deepEqual(
    calls,
    new Set([
      'POST /sessions/start',
      'POST /sessions/callback',
      'GET /sessions/current',
      'GET /sessions',
      'GET /customer/dashboard',
      'GET /customer/profile',
      'DELETE /sessions/current',
    ]),
  );
  console.log('7F account only navigation and access passed');
}
