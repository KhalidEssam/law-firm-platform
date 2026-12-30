import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { expect } from '@playwright/test';
import { change, simulation, site, calls } from './session-edge.mjs';

const token = '__Host-tf-enroll',
  binding = '__Host-tf-enroll-browser';
const base = '/session/onboarding';
export async function onboardingJourney({
  create,
  login,
  cookie,
  action,
  open,
}) {
  const page = await create();
  const go = async (path) => {
    const actual = new URL(page.url());
    if (actual.pathname + actual.search !== path)
      console.log(
        '7G landed ' +
          actual.pathname +
          ' ' +
          (actual.searchParams.get('error') ?? ''),
      );
    await expect(page).toHaveURL(site + path);
    assert.ok(!(await cookie(page)));
  };
  const click = async (op) => action(page, 'onboarding-action/' + op).click();
  const enroll = async (person, path) => {
    console.log('7G enrolling ' + person);
    simulation.person = person;
    await open(page, '/session/register');
    await action(page, 'enroll').click();
    await go(path);
  };
  for (const person of [
    'pilot',
    'revoked',
    'suspended',
    'same-email',
    'staff',
    'unverified',
  ]) {
    await enroll(
      person,
      '/session?error=' +
        (['staff', 'unverified'].includes(person) ? 'retry' : 'denied'),
    );
    assert.ok(!(await cookie(page, token)));
  }
  await enroll('pending', base + '/profile');
  await click('cancel');
  await go('/session');
  assert.ok(!(await cookie(page, token)));
  for (const person of ['newcomer', 'declined']) {
    const approve = person === 'newcomer';
    const phone = approve ? '+201100000011' : '+201100000012';
    if (!approve)
      await page
        .context()
        .addCookies([{ name: 'locale', value: 'ar', url: site }]);
    await login(page, person, 'denied');
    await enroll(person, base);
    const first = await cookie(page, token),
      browser = await cookie(page, binding);
    for (const c of [first, browser])
      assert.ok(
        c?.httpOnly && c.secure && c.sameSite === 'Lax' && c.path === '/',
      );
    if (approve) {
      const other = await create();
      await other.context().addCookies([first]);
      await open(other, base);
      await expect(other).toHaveURL(site + base + '/recovery');
      await open(page, '/session/tickets');
      await go('/session');
      await open(page, base + '/complete');
      await go(base);
      // Browser fetch keeps DNS pinned to the loopback test edge.
      const post = (form) =>
        page.evaluate(async (data) => {
          const response = await fetch('/session/onboarding-action/register', {
            method: 'POST',
            body: new URLSearchParams(data),
          });
          return response.url;
        }, form);
      const bad = await post({ confirm: 'yes', role: 'admin' });
      assert.equal(bad, site + base + '?error=invalid');
      const race = await Promise.all([
        post({ confirm: 'yes' }),
        post({ confirm: 'yes' }),
      ]);
      assert.deepEqual(race.sort(), [
        site + base + '/profile',
        site + base + '/recovery',
      ]);
      await open(page, base + '/profile');
      await other.context().addCookies([first, browser]);
      await open(other, base);
      await expect(other).toHaveURL(site + base + '/recovery');
      await other.context().close();
    } else await click('register');
    await go(base + '/profile');
    assert.ok((await cookie(page, token)).value !== first.value);
    if (approve) {
      await click('cancel');
      await enroll(person, base + '/profile');
    }
    console.log('7G profile and consent');
    await page
      .locator('[name=fullName]')
      .fill(approve ? 'Local Test' : 'عميل تجريبي');
    await page.locator('[name=city]').fill(approve ? 'Cairo' : 'القاهرة');
    await page.locator('[name=terms]').check();
    await page.locator('[name=privacy]').check();
    await click('profile');
    await go(base + '/mobile');
    await page.locator('[name=phone]').fill(phone);
    await click('send');
    await go(base + '/mobile');
    const { code } = await change(approve ? 'otp' : 'otpReject');
    if (approve) {
      await page.locator('[name=phone]').fill(phone);
      await click('send');
      await go(base + '/mobile?error=limited');
      await page
        .locator('[name=code]')
        .fill(code === '000000' ? '111111' : '000000');
      await click('verify');
      await go(base + '/mobile?error=invalid');
    }
    await page.locator('[name=code]').fill(code);
    await click('verify');
    await go(base + '/approval');
    await click('submit');
    await go(base + '/complete');
    await login(page, person, 'denied');
    await enroll(person, base + '/complete');
    console.log('7G manual decision and fresh authentication');
    const reviewer = await create();
    await login(reviewer, 'staff-no-mfa', 'denied');
    await login(reviewer, 'staff');
    if (process.env.TARGET_CUSTOMER_MODE === 'read-only') {
      await open(reviewer, '/session/profile');
      await expect(reviewer.locator('main [role=alert]')).toBeVisible();
      await open(reviewer);
    }
    const credential = (await cookie(reviewer)).value;
    await change(
      approve ? 'approve' : 'reject',
      createHash('sha256').update(credential).digest('hex'),
    );
    await action(reviewer, 'current').click();
    await reviewer.context().close();
    await open(page, base);
    await go(base + '/recovery');
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await login(page, person, 'denied');
    if (approve) {
      await login(page, 'approved');
      if (process.env.TARGET_CUSTOMER_MODE === 'read-only') {
        await open(page, '/session/profile');
        await expect(page.locator('main')).toContainText('Local Test');
        await expect(page.locator('main')).toContainText('Cairo');
        await open(page);
      }
      assert.ok(!(await cookie(page, token)));
      await action(page, 'current').click();
      await go('/session');
    } else await enroll(person, '/session?error=denied');
  }
  await page.context().close();
  assert.deepEqual(
    [...calls].filter((p) => p.includes('/onboarding/')).sort(),
    [
      'GET /onboarding/current',
      'DELETE /onboarding/current',
      'POST /onboarding/register',
      'PATCH /onboarding/profile',
      'POST /onboarding/mobile/send',
      'POST /onboarding/mobile/verify',
      'POST /onboarding/submit',
    ].sort(),
  );
  console.log('7G all seven onboarding operations passed');
}
